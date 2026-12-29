import ReportingManagerAssignments from "@/components/admin/ReportingManagerAssignments";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import {
  getHrPageDepartmentScopeForActions,
  hasHrPagePermission,
  withHrWorkspacePageData,
} from "@/lib/hr-workspace-page-access";

export const dynamic = "force-dynamic";

export default async function HrReportingManagersPage() {
  const data = await withHrWorkspacePageData(async (client, ctx) => {
    const canEditProfiles = hasHrPagePermission(ctx, "employees.profiles", "edit");
    const canEditLifecycle = hasHrPagePermission(ctx, "employees.lifecycle", "edit");
    if (!canEditProfiles && !canEditLifecycle) return null;

    const scope = getHrPageDepartmentScopeForActions(
      ctx,
      canEditProfiles ? "employees.profiles" : "employees.lifecycle",
      ["edit"]
    );

    const [employees, departments, projects, history, requests] = await Promise.all([
      client.query(
        `SELECT e.id, e.user_id, e.employee_id, e.first_name, e.last_name,
                e.email, e.designation, e.status, e.department_id, e.project_id,
                e.reporting_manager_id, e.reporting_manager, e.is_reporting_manager,
                e.profile_photo_url
           FROM public.employees e
          WHERE ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
          ORDER BY e.first_name, e.last_name`,
        [scope]
      ),
      client.query(
        `SELECT id, name FROM public.departments
          WHERE ($1::uuid[] IS NULL OR id = ANY($1::uuid[]))
          ORDER BY name`,
        [scope]
      ),
      client.query("SELECT id, name FROM public.projects ORDER BY name"),
      client.query(
        `SELECT h.id, h.employee_id, h.previous_manager_id, h.new_manager_id,
                h.action, h.changed_by, h.note, h.created_at
           FROM public.reporting_manager_history h
           JOIN public.employees e ON e.id = h.employee_id
          WHERE ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
          ORDER BY h.created_at DESC LIMIT 500`,
        [scope]
      ),
      client.query(
        `SELECT r.id, r.employee_id, r.from_manager_id, r.to_manager_id,
                r.requested_by, r.reason, r.status, r.review_note,
                r.created_at, r.reviewed_at
           FROM public.reporting_manager_transfer_requests r
           JOIN public.employees e ON e.id = r.employee_id
          WHERE ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
          ORDER BY r.created_at DESC LIMIT 500`,
        [scope]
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

  if (!data) {
    return (
      <AccessDeniedCard
        title="Reporting Manager Assignment Denied"
        message="You need active Employee Management edit permissions to access this page."
      />
    );
  }

  return (
    <div className="flex-1 p-2 sm:p-4">
      <ReportingManagerAssignments
        initialEmployees={data.employees}
        departments={data.departments}
        projects={data.projects}
        initialHistory={data.history}
        initialTransferRequests={data.requests}
        employeesBasePath="/hr-workspace/employees"
      />
    </div>
  );
}
