import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import EmployeeLeavesView from "@/components/portal/EmployeeLeavesView";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import type {
  Employee,
  EmployeeLeaveBalance,
  LeaveRequest,
  LeaveType,
  Project,
} from "@/lib/types";

interface EmployeeLeavesPageProps {
  searchParams: Promise<{ view?: string | string[] }>;
}

type ApprovedLeaveRequest = {
  leave_type_id: string;
  start_date: string;
  end_date: string;
  total_days: number | string | null;
};

export default async function EmployeeLeavesPage({
  searchParams,
}: EmployeeLeavesPageProps) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken) {
    redirect("/login");
  }

  const claims = await verifyCognitoAccessToken(accessToken);

  if (!claims) {
    redirect("/login");
  }

  const pageData = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      // Resolve the existing HRMS employee using the mapped profile UUID.
      const employeeResult = await client.query(
        `SELECT
           e.*,
           e.joining_date::text AS joining_date,
           CASE
             WHEN d.id IS NULL THEN NULL
             ELSE jsonb_build_object('id', d.id, 'name', d.name)
           END AS department
         FROM public.employees e
         LEFT JOIN public.departments d
           ON d.id = e.department_id
         WHERE e.user_id = $1
         LIMIT 1`,
        [actorId]
      );

      let employee = employeeResult.rows[0] as Employee | undefined;

      // Preserve the previous profile-email fallback.
      if (!employee) {
        const profileResult = await client.query(
          `SELECT email
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const profileEmail = profileResult.rows[0]?.email;

        if (profileEmail) {
          const fallbackResult = await client.query(
            `SELECT
               e.*,
               e.joining_date::text AS joining_date,
               CASE
                 WHEN d.id IS NULL THEN NULL
                 ELSE jsonb_build_object('id', d.id, 'name', d.name)
               END AS department
             FROM public.employees e
             LEFT JOIN public.departments d
               ON d.id = e.department_id
             WHERE lower(trim(e.email)) = lower(trim($1))
             LIMIT 1`,
            [profileEmail]
          );

          employee = fallbackResult.rows[0] as Employee | undefined;
        }
      }

      if (!employee) {
        return { employee: null };
      }

      const [projectsResult, leaveTypesResult, leaveRequestsResult] =
        await Promise.all([
          client.query(
            `SELECT
               p.*,
               CASE
                 WHEN hc.id IS NULL THEN NULL
                 ELSE to_jsonb(hc)
               END AS calendar
             FROM public.projects p
             LEFT JOIN public.holiday_calendars hc
               ON hc.id = p.calendar_id
             ORDER BY p.name ASC`
          ),
          client.query(
            `SELECT *
             FROM public.leave_types
             WHERE is_active = TRUE
             ORDER BY name ASC`
          ),
          client.query(
            `SELECT
               lr.*,
               lr.start_date::text AS start_date,
               lr.end_date::text AS end_date,
               to_jsonb(lt) AS leave_type,
               jsonb_build_object(
                 'id', e.id,
                 'employee_id', e.employee_id,
                 'first_name', e.first_name,
                 'last_name', e.last_name,
                 'profile_photo_url', e.profile_photo_url,
                 'department_id', e.department_id,
                 'department',
                   CASE
                     WHEN d.id IS NULL THEN NULL
                     ELSE jsonb_build_object('id', d.id, 'name', d.name)
                   END
               ) AS employee
             FROM public.leave_requests lr
             LEFT JOIN public.leave_types lt
               ON lt.id = lr.leave_type_id
             LEFT JOIN public.employees e
               ON e.id = lr.employee_id
             LEFT JOIN public.departments d
               ON d.id = e.department_id
             WHERE lr.employee_id = $1
             ORDER BY lr.created_at DESC`,
            [employee.id]
          ),
        ]);

      const projects = projectsResult.rows as Project[];
      const leaveTypes = leaveTypesResult.rows as LeaveType[];
      const leaveRequests = leaveRequestsResult.rows as LeaveRequest[];

      const project =
        projects.find((item) => item.id === employee.project_id) ||
        projects[0];

      if (!project) {
        return {
          employee,
          project: null,
          leaveTypes,
          leaveRequests,
          leaveBalances: [],
        };
      }

      employee.project = project;

      // Preserve the existing active leave types used for balance calculations.
      const balanceLeaveTypes = leaveTypes.filter((type) => {
        const code = String(type.code ?? "").trim().toUpperCase();
        return ["CL", "SL", "EL", "ML", "PL"].includes(code);
      });

      const joiningDateString = employee.joining_date
        ? String(employee.joining_date).split("T")[0]
        : "";

      if (!/^\d{4}-\d{2}-\d{2}$/.test(joiningDateString)) {
        throw new Error("Employee joining date is missing or invalid.");
      }

      const joiningDate = new Date(`${joiningDateString}T00:00:00`);

      if (Number.isNaN(joiningDate.getTime())) {
        throw new Error("Employee joining date is missing or invalid.");
      }

      const joiningYear = joiningDate.getFullYear();
      const joiningMonth = joiningDate.getMonth();
      const joiningDay = joiningDate.getDate();
      const year = new Date().getFullYear();

      if (year < joiningYear) {
        return {
          employee,
          project,
          leaveTypes,
          leaveRequests,
          leaveBalances: [],
        };
      }

      const approvedResult = await client.query(
        `SELECT leave_type_id, start_date, end_date, total_days
         FROM public.leave_requests
         WHERE employee_id = $1
           AND status = 'approved'
           AND end_date >= $2::date
           AND start_date <= $3::date`,
        [
          employee.id,
          `${joiningYear}-01-01`,
          `${year}-12-31`,
        ]
      );

      const approvedRequests =
        approvedResult.rows as ApprovedLeaveRequest[];

      const getYearlyUsedDays = (
        leaveTypeId: string,
        selectedYear: number
      ): number => {
        const periodStart = new Date(
          selectedYear, 0, 1, 0, 0, 0, 0
        ).getTime();

        const periodEnd = new Date(
          selectedYear, 11, 31, 23, 59, 59, 999
        ).getTime();

        return approvedRequests
          .filter((request) => request.leave_type_id === leaveTypeId)
          .reduce((total, request) => {
            const start = new Date(
              `${request.start_date}T00:00:00`
            );
            const end = new Date(
              `${request.end_date}T00:00:00`
            );

            if (
              Number.isNaN(start.getTime()) ||
              Number.isNaN(end.getTime()) ||
              end < start
            ) {
              return total;
            }

            const overlapStart = Math.max(
              start.getTime(),
              periodStart
            );
            const overlapEnd = Math.min(
              end.getTime(),
              periodEnd
            );

            if (overlapEnd < overlapStart) {
              return total;
            }

            const totalCalendarDays =
              Math.floor(
                (end.getTime() - start.getTime()) / 86400000
              ) + 1;

            const overlappingDays =
              Math.floor(
                (overlapEnd - overlapStart) / 86400000
              ) + 1;

            const requestedDays = Number(
              request.total_days ?? 0
            );

            if (totalCalendarDays <= 0 || requestedDays <= 0) {
              return total;
            }

            return (
              total +
              (requestedDays * overlappingDays) / totalCalendarDays
            );
          }, 0);
      };

      const getAnnualCredits = (
        code: string,
        selectedYear: number
      ): number => {
        if (selectedYear < joiningYear) return 0;
        if (selectedYear > joiningYear) return 12;

        let joiningMonthCredits = 0;

        if (joiningDay <= 15) {
          joiningMonthCredits = 1;
        } else if (joiningDay <= 25) {
          joiningMonthCredits = code === "CL" ? 1 : 0;
        }

        const remainingMonths = 11 - joiningMonth;
        return joiningMonthCredits + remainingMonths;
      };

      const balancesToSave: Array<{
        employee_id: string;
        leave_type_id: string;
        year: number;
        allocated_days: number;
        used_days: number;
        balance_days: number;
      }> = [];

      for (const leaveType of balanceLeaveTypes) {
        const code = String(leaveType.code ?? "")
          .trim()
          .toUpperCase();

        const usedDays = getYearlyUsedDays(leaveType.id, year);
        let allocatedDays = 0;

        if (code === "CL") {
          let carryForward = 0;

          for (
            let selectedYear = joiningYear;
            selectedYear < year;
            selectedYear++
          ) {
            const previousAllocation =
              getAnnualCredits("CL", selectedYear) + carryForward;

            const previousUsed = getYearlyUsedDays(
              leaveType.id,
              selectedYear
            );

            const previousBalance = Math.max(
              0,
              previousAllocation - previousUsed
            );

            carryForward = Number(
              (previousBalance * 0.5).toFixed(2)
            );
          }

          allocatedDays =
            getAnnualCredits("CL", year) + carryForward;
        } else if (code === "SL") {
          allocatedDays = getAnnualCredits("SL", year);
        } else if (
          code === "EL" ||
          code === "ML" ||
          code === "PL"
        ) {
          allocatedDays = Math.max(
            0,
            Number(leaveType.annual_quota ?? 0)
          );
        }

        const balanceDays = Math.max(
          0,
          allocatedDays - usedDays
        );

        balancesToSave.push({
          employee_id: employee.id,
          leave_type_id: leaveType.id,
          year,
          allocated_days: Number(allocatedDays.toFixed(2)),
          used_days: Number(usedDays.toFixed(2)),
          balance_days: Number(balanceDays.toFixed(2)),
        });
      }

      let leaveBalances: EmployeeLeaveBalance[] = [];

      if (balancesToSave.length > 0) {
        const values: unknown[] = [];

        const placeholders = balancesToSave.map((balance, index) => {
          const offset = index * 6;

          values.push(
            balance.employee_id,
            balance.leave_type_id,
            balance.year,
            balance.allocated_days,
            balance.used_days,
            balance.balance_days
          );

          return `(
            $${offset + 1},
            $${offset + 2},
            $${offset + 3},
            $${offset + 4},
            $${offset + 5},
            $${offset + 6}
          )`;
        });

        const savedResult = await client.query(
          `INSERT INTO public.employee_leave_balances (
             employee_id,
             leave_type_id,
             year,
             allocated_days,
             used_days,
             balance_days
           )
           VALUES ${placeholders.join(",")}
           ON CONFLICT (employee_id, leave_type_id, year)
           DO UPDATE SET
             allocated_days = EXCLUDED.allocated_days,
             used_days = EXCLUDED.used_days,
             balance_days = EXCLUDED.balance_days
           RETURNING *`,
          values
        );

        leaveBalances = savedResult.rows.map((balance) => ({
          ...balance,
          leave_type: balanceLeaveTypes.find(
            (type) => type.id === balance.leave_type_id
          ),
        })) as EmployeeLeaveBalance[];
      }

      return {
        employee,
        project,
        leaveTypes,
        leaveRequests,
        leaveBalances,
      };
    }
  );

  if (!pageData.employee) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">
        Employee not found. Please contact HR to link your account.
      </div>
    );
  }

  if (!pageData.project) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">
        No project is configured for your account.
      </div>
    );
  }

  const { view } = await searchParams;

  return (
    <EmployeeLeavesView
      employee={pageData.employee}
      project={pageData.project}
      leaveBalances={pageData.leaveBalances}
      leaveRequests={pageData.leaveRequests}
      leaveTypes={pageData.leaveTypes}
      mode={view === "apply" ? "apply" : "my-leaves"}
    />
  );
}
