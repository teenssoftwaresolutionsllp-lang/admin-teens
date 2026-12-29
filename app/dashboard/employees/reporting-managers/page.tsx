import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import ReportingManagerAssignments from "@/components/admin/ReportingManagerAssignments";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";

export default async function ReportingManagersPage() {
  const token = (await cookies()).get("hrms_access_token")?.value;
  if (!token || !(await verifyCognitoAccessToken(token))) redirect("/login");

  const data = await withCognitoTransaction(token, async (client, actorId) => {
    const profile = await client.query(
      "SELECT role FROM public.profiles WHERE id = $1 LIMIT 1", [actorId]
    );
    const role = String(profile.rows[0]?.role ?? "").toLowerCase();
    if (!["hr", "ceo"].includes(role)) return null;

    const [employees, departments, projects, history, requests] = await Promise.all([
      client.query(
        `SELECT e.id, e.user_id, e.employee_id, e.first_name, e.last_name,
                e.email, e.designation, e.status, e.department_id, e.project_id,
                e.reporting_manager_id, e.reporting_manager, e.is_reporting_manager,
                e.profile_photo_url
           FROM public.employees e
          ORDER BY e.first_name, e.last_name`
      ),
      client.query("SELECT id, name FROM public.departments ORDER BY name"),
      client.query("SELECT id, name FROM public.projects ORDER BY name"),
      client.query(
        `SELECT id, employee_id, previous_manager_id, new_manager_id,
                action, changed_by, note, created_at
           FROM public.reporting_manager_history
          ORDER BY created_at DESC LIMIT 500`
      ),
      client.query(
        `SELECT id, employee_id, from_manager_id, to_manager_id, requested_by,
                reason, status, review_note, created_at, reviewed_at
           FROM public.reporting_manager_transfer_requests
          ORDER BY created_at DESC LIMIT 500`
      ),
    ]);
    return {
      employees: employees.rows,
      departments: departments.rows,
      projects: projects.rows,
      history: history.rows,
      requests: requests.rows,
    };
  });

  if (!data) redirect("/dashboard");

  return (
    <div className="flex-1 p-2 sm:p-4">
      <ReportingManagerAssignments
        initialEmployees={data.employees}
        departments={data.departments}
        projects={data.projects}
        initialHistory={data.history}
        initialTransferRequests={data.requests}
      />
    </div>
  );
}
