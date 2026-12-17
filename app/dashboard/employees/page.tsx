import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import type { Department, Employee, UserRole } from "@/lib/types";
// import Link from "next/link";
import EmployeeTable from "@/components/EmployeeTable";
import JoiningEmployeesView from "@/components/admin/JoiningEmployeesView";
// import { Users, UserCheck, Clock, Building2, UserPlus } from "lucide-react";

type EmployeesPageProps = {
  searchParams: Promise<{
    status?: string;
    notice?: string;
    department?: string;
  }>;
};

const statusOptions: Record<string, string> = {
  active: "Active Employees",
  joining: "Joining",
  terminated: "Terminated",
  laid_off: "Layoff",
  notice_period: "Notice Period",
  notice_completed: "Notice Completed",
  early_release: "Early Release",
  resigned: "Resigned",
};

const noticeTitles: Record<string, string> = {
  notice_period: "On Notice",
  notice_completed: "Notice Completed",
  early_release: "Early Released",
};

function normalizeStatus(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

export default async function EmployeesPage({
  searchParams,
}: EmployeesPageProps) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const params = await searchParams;

  const selectedStatus = normalizeStatus(params.status);
  const selectedNotice = normalizeStatus(params.notice);
  const selectedDepartment = String(params.department ?? "").trim();

  type EmployeeRow = Record<string, unknown>;
  type HistoryRow = Record<string, unknown>;

  const result = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query<{ role: string | null }>(
        `SELECT role
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId]
      );

      const role = String(profileResult.rows[0]?.role || "").toLowerCase();

      if (role !== "hr" && role !== "ceo") {
        return {
          authorized: false as const,
          role,
          employees: [] as Employee[],
          departments: [] as Department[],
          educationByEmployee: {} as Record<string, HistoryRow[]>,
          previousEmploymentByEmployee: {} as Record<string, HistoryRow[]>,
        };
      }

      // The Joining view has its own API workflow and does not need
      // the employee directory queries.
      if (selectedStatus === "joining") {
        return {
          authorized: true as const,
          role,
          employees: [] as Employee[],
          departments: [] as Department[],
          educationByEmployee: {} as Record<string, HistoryRow[]>,
          previousEmploymentByEmployee: {} as Record<string, HistoryRow[]>,
        };
      }

      const [employeesResult, departmentsResult] = await Promise.all([
        client.query<EmployeeRow>(
          `SELECT
             e.*,
             CASE
               WHEN d.id IS NULL THEN NULL
               ELSE jsonb_build_object('id', d.id, 'name', d.name)
             END AS department,
             CASE
               WHEN p.id IS NULL THEN NULL
               ELSE
                 to_jsonb(p) ||
                 jsonb_build_object(
                   'calendar',
                   CASE
                     WHEN hc.id IS NULL THEN NULL
                     ELSE to_jsonb(hc)
                   END
                 )
             END AS project
           FROM public.employees e
           LEFT JOIN public.departments d
             ON d.id = e.department_id
           LEFT JOIN public.projects p
             ON p.id = e.project_id
           LEFT JOIN public.holiday_calendars hc
             ON hc.id = p.calendar_id
           ORDER BY e.created_at DESC`
        ),
        client.query<Department>(
          `SELECT id, name, description, created_at
           FROM public.departments
           ORDER BY name ASC`
        ),
      ]);

      const employees = employeesResult.rows.map(
        ({ project, ...employee }) =>
          project ? { ...employee, project } : employee
      ) as unknown as Employee[];

      const departments = departmentsResult.rows;
      const employeeIds = employees.map((employee) => employee.id);

      const educationByEmployee: Record<string, HistoryRow[]> = {};
      const previousEmploymentByEmployee: Record<string, HistoryRow[]> = {};

      if (employeeIds.length > 0) {
        const [educationResult, previousEmploymentResult] = await Promise.all([
          client.query<HistoryRow>(
            `SELECT *
             FROM public.employee_education
             WHERE employee_id = ANY($1::uuid[])
             ORDER BY year_of_passing DESC`,
            [employeeIds]
          ),
          client.query<HistoryRow>(
            `SELECT *
             FROM public.employee_previous_employment
             WHERE employee_id = ANY($1::uuid[])
             ORDER BY employment_start_date DESC`,
            [employeeIds]
          ),
        ]);

        for (const record of educationResult.rows) {
          const employeeId = record.employee_id;
          if (typeof employeeId !== "string") continue;

          educationByEmployee[employeeId] ??= [];
          educationByEmployee[employeeId].push(record);
        }

        for (const record of previousEmploymentResult.rows) {
          const employeeId = record.employee_id;
          if (typeof employeeId !== "string") continue;

          previousEmploymentByEmployee[employeeId] ??= [];
          previousEmploymentByEmployee[employeeId].push(record);
        }
      }

      return {
        authorized: true as const,
        role,
        employees,
        departments,
        educationByEmployee,
        previousEmploymentByEmployee,
      };
    }
  );

  if (!result.authorized) {
    redirect("/portal");
  }

  const role = result.role as UserRole;

  // Keep the existing Joining page UI and behavior.
  if (selectedStatus === "joining") {
    return (
      <div className="flex-1 space-y-6 p-8">
        <div className="flex items-center justify-between">
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Joining
          </h1>
        </div>

        <JoiningEmployeesView />
      </div>
    );
  }

  const { employees, departments } = result;

  const employeeDateFields = [
  "joining_date",
  "planned_last_working_date",
  "exit_date",
  "appointment_date",
  "confirmation_date",
  "probation_end_date",
  "resignation_date",
  "date_of_birth",
] as const;

const enrichedEmployees = employees.map((employee) => {
  const normalizedEmployee = { ...employee } as typeof employee &
    Record<string, unknown>;

  for (const field of employeeDateFields) {
    const value: unknown = (normalizedEmployee as Record<string, unknown>)[field];

    if (value instanceof Date) {
      (normalizedEmployee as Record<string, unknown>)[field] =
  value.toISOString().slice(0, 10);

    } else if (value != null && typeof value !== "string") {
      (normalizedEmployee as Record<string, unknown>)[field] = String(value);
    }
  }

  return {
    ...normalizedEmployee,
    education_records: result.educationByEmployee[employee.id] || [],
    previous_employment_records:
      result.previousEmploymentByEmployee[employee.id] || [],
  };
});

  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  // ------------------------------------------
  // 1. Apply existing status and notice filters
  // ------------------------------------------

  const statusFilteredEmployees = selectedStatus
    ? enrichedEmployees.filter((employee) => {
        const employeeStatus = normalizeStatus(
          employee.status
        );

        const emp = employee as typeof employee & {
          notice_status?: string | null;
          planned_last_working_date?: string | null;
        };

        const noticeStatus = normalizeStatus(
          emp.notice_status
        );

        if (
          !Object.prototype.hasOwnProperty.call(
            statusOptions,
            selectedStatus
          )
        ) {
          return false;
        }

        // Active employees.
        if (selectedStatus === "active") {
          return employeeStatus === "active";
        }

        const isOnNotice =
          (
            employeeStatus === "on_notice" ||
            (
              employeeStatus === "resigned" &&
              noticeStatus === "notice_period"
            )
          ) &&
          (
            !emp.planned_last_working_date ||
            emp.planned_last_working_date >= today
          );

        const isNoticeCompleted =
          employeeStatus === "resigned" &&
          noticeStatus === "notice_completed";

        const isEarlyReleased =
          employeeStatus === "resigned" &&
          noticeStatus === "early_release";

        // Resigned parent and subcategories.
        if (selectedStatus === "resigned") {
          if (!selectedNotice) {
            return (
              isOnNotice ||
              isNoticeCompleted ||
              isEarlyReleased
            );
          }

          if (selectedNotice === "notice_period") {
            return isOnNotice;
          }

          if (selectedNotice === "notice_completed") {
            return isNoticeCompleted;
          }

          if (selectedNotice === "early_release") {
            return isEarlyReleased;
          }

          return false;
        }

        // Individual status filters.
        if (selectedStatus === "notice_period") {
          return isOnNotice;
        }

        if (selectedStatus === "notice_completed") {
          return isNoticeCompleted;
        }

        if (selectedStatus === "early_release") {
          return isEarlyReleased;
        }

        if (selectedStatus === "laid_off") {
          return employeeStatus === "laid_off";
        }

        if (selectedStatus === "terminated") {
          return employeeStatus === "terminated";
        }

        return employeeStatus === selectedStatus;
      })
    : enrichedEmployees;

  // ------------------------------------------
  // 2. Apply department filter
  // Supports department ID and department name
  // ------------------------------------------

  const filteredEmployees = selectedDepartment
    ? statusFilteredEmployees.filter((employee) => {
        const emp = employee as typeof employee & {
          department?:
            | string
            | {
                id?: string | null;
                name?: string | null;
              }
            | null;
          department_id?: string | null;
        };

        const employeeDepartmentId =
          emp.department_id ||
          (typeof emp.department === "object"
            ? emp.department?.id
            : null);

        const employeeDepartmentName =
          typeof emp.department === "string"
            ? emp.department
            : emp.department?.name ||
              departments.find(
                (department) =>
                  department.id === employeeDepartmentId
              )?.name ||
              "";

        return (
          employeeDepartmentId === selectedDepartment ||
          employeeDepartmentName.trim().toLowerCase() ===
            selectedDepartment.toLowerCase()
        );
      })
    : statusFilteredEmployees;

  // ------------------------------------------
  // 3. Page heading
  // ------------------------------------------

  const selectedDepartmentName =
    departments.find(
      (department) => department.id === selectedDepartment
    )?.name || selectedDepartment;

  const pageTitle = selectedStatus === "active"
    ? "Employee Directory"
    : selectedStatus
      ? selectedStatus === "resigned"
        ? selectedNotice
          ? noticeTitles[selectedNotice] || "Resigned"
          : "Resigned"
        : statusOptions[selectedStatus] || "Employee Directory"
      : selectedDepartment
        ? `${selectedDepartmentName} Employees`
        : "Employee Directory";

  // Summary counts for KPI overview
  // const totalEmployeesCount = employees.length;
  // const activeEmployeesCount = employees.filter(
  //   (emp) => normalizeStatus(emp.status) === "active"
  // ).length;
  // const onNoticeOrResignedCount = employees.filter((emp) => {
  //   const s = normalizeStatus(emp.status);
  //   const ns = normalizeStatus(
  //     (emp as { notice_status?: string | null }).notice_status
  //   );
  //   return s === "on_notice" || s === "resigned" || ns === "notice_period";
  // }).length;
  // const totalDepartmentsCount = departments.length;

  const isAllView = !selectedStatus || selectedStatus === "active";

  // ------------------------------------------
  // 4. Render Employees
  // ------------------------------------------

  return (
    <div className="flex-1 space-y-6 p-8">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              {pageTitle}
            </h1>

            <span className="inline-flex items-center rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700 ring-1 ring-inset ring-indigo-200">
              {filteredEmployees.length} {filteredEmployees.length === 1 ? "Employee" : "Employees"}
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-slate-500">
            {isAllView
              ? "Comprehensive directory of all staff members, educational qualifications, previous company experience, and team allocations."
              : `Viewing employees filtered by ${pageTitle.toLowerCase()}.`}
          </p>
        </div>

      </div>

      {/* KPI Overview Cards - Shown on All Employees view */}
      {/* {isAllView && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-sm transition hover:shadow-md">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">Total Workforce</span>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100">
                <Users className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
              {totalEmployeesCount}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Total registered profiles</p>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-sm transition hover:shadow-md">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">Active Staff</span>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100">
                <UserCheck className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold tracking-tight text-emerald-700">
              {activeEmployeesCount}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Currently active & working</p>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-sm transition hover:shadow-md">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">Notice & Resigned</span>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600 border border-amber-100">
                <Clock className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold tracking-tight text-amber-700">
              {onNoticeOrResignedCount}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Notice period or exits</p>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-sm transition hover:shadow-md">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">Departments</span>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 text-violet-600 border border-violet-100">
                <Building2 className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
              {totalDepartmentsCount}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Across the organization</p>
          </div>
        </div>
      )} */}

      <EmployeeTable
        employees={filteredEmployees}
        departments={departments}
        role={role}
      />
    </div>
  );
}
