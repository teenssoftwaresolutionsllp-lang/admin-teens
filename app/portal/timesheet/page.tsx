import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import TimesheetView from "@/components/portal/TimesheetView";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import type { Employee, Project } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function EmployeeTimesheetPage() {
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
          SELECT *
          FROM public.employees
          WHERE user_id = $1
          LIMIT 1
        `,
        [actorId]
      );

      const employee = employeeResult.rows[0] as Employee | undefined;

      if (!employee) {
        return { employee: null, projects: [] as Project[] };
      }

      const projectIds = [
        employee.project_id,
        employee.retained_project_id,
      ].filter((id): id is string => Boolean(id));

      if (projectIds.length === 0) {
        return { employee, projects: [] as Project[] };
      }

      const projectsResult = await client.query(
        `
          SELECT
            id,
            name,
            client_country,
            timezone,
            calendar_id,
            shift_start_time,
            shift_end_time,
            grace_period_minutes,
            half_day_cutoff_minutes
          FROM public.projects
          WHERE id = ANY($1::uuid[])
          ORDER BY name ASC
        `,
        [projectIds]
      );

      return {
        employee,
        projects: projectsResult.rows as Project[],
      };
    }
  );

  if (!result.employee) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
        Employee record not found. Please contact HR to link your account.
      </div>
    );
  }

  return (
    <TimesheetView
      employeeId={result.employee.id}
      projects={result.projects}
    />
  );
}
