import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import EmployeeProfileView from "@/components/portal/EmployeeProfileView";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import type {
  Department,
  Employee,
  ProfileChangeRequest,
  Project,
} from "@/lib/types";

export default async function EmployeeProfilePage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken) {
    redirect("/login");
  }

  const claims = await verifyCognitoAccessToken(accessToken);

  if (!claims) {
    redirect("/login");
  }

  const result = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const employeeResult = await client.query(
        `
          SELECT
            e.*,
            d.name AS department_name,
            CASE
              WHEN p.id IS NULL THEN NULL
              ELSE jsonb_build_object(
                'id', p.id,
                'name', p.name,
                'client_country', p.client_country,
                'timezone', p.timezone,
                'calendar_id', p.calendar_id,
                'shift_start_time', p.shift_start_time,
                'shift_end_time', p.shift_end_time,
                'grace_period_minutes', p.grace_period_minutes,
                'half_day_cutoff_minutes', p.half_day_cutoff_minutes
              )
            END AS project
          FROM public.employees e
          LEFT JOIN public.departments d
            ON d.id = e.department_id
          LEFT JOIN public.projects p
            ON p.id = e.project_id
          WHERE e.user_id = $1
          LIMIT 1
        `,
        [actorId]
      );

      const employee = employeeResult.rows[0] as
        | (Employee & {
            department_name?: string | null;
            project?: Project | null;
          })
        | undefined;

      if (!employee) {
        return { employee: null };
      }

      const departmentsResult = await client.query(
        `
          SELECT id, name, description, created_at
          FROM public.departments
          ORDER BY name ASC
        `
      );

      const educationResult = await client.query(
        `
          SELECT *
          FROM public.employee_education
          WHERE employee_id = $1
          ORDER BY year_of_passing ASC
        `,
        [employee.id]
      );

      const pendingRequestResult = await client.query(
        `
          SELECT
            id,
            employee_id,
            requested_changes,
            previous_values,
            status,
            rejection_reason,
            reviewed_by,
            reviewed_at,
            created_at
          FROM public.profile_change_requests
          WHERE employee_id = $1
            AND status = 'pending'
          ORDER BY created_at DESC
          LIMIT 1
        `,
        [employee.id]
      );

      return {
        employee,
        departments: departmentsResult.rows,
        educationRecords: educationResult.rows,
        pendingRequest: pendingRequestResult.rows[0] ?? null,
      };
    }
  );

  if (!result.employee) {
    return (
      <div className="p-8 text-center text-slate-500">
        Employee record not found.
      </div>
    );
  }

  return (
    <EmployeeProfileView
      employee={result.employee}
      pendingRequest={
        (result.pendingRequest as ProfileChangeRequest | null) ?? null
      }
      departments={(result.departments ?? []) as Department[]}
      educationRecords={result.educationRecords ?? []}
    />
  );
}
