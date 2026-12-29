import { createAdminClient } from "@/lib/supabase-server";
import ReportingManagerAssignments, {
  type AssignmentEmployee,
  type AssignmentOption,
} from "@/components/admin/ReportingManagerAssignments";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import {
  getAllowedDepartmentIds,
  getHrAccessContext,
  hasPermission,
  hasSpecializationAccess,
} from "@/lib/hr-permissions";

export const dynamic = "force-dynamic";

export default async function HrReportingManagersPage() {
  const ctx = await getHrAccessContext();
  const canEdit =
    hasPermission(ctx, "employees.profiles", "edit") ||
    hasPermission(ctx, "employees.lifecycle", "edit");

  if (!ctx || !hasSpecializationAccess(ctx, "employee_management") || !canEdit) {
    return (
      <AccessDeniedCard
        title="Reporting Manager Assignment Denied"
        message="You do not have active Employee Management HR edit permissions."
      />
    );
  }

  const allowedDepartmentIds = getAllowedDepartmentIds(
    ctx,
    hasPermission(ctx, "employees.profiles", "edit")
      ? "employees.profiles"
      : "employees.lifecycle",
    "edit"
  );

  const adminClient = await createAdminClient();
  const [employeesRes, departmentsRes, projectsRes] = await Promise.all([
    adminClient
      .from("employees")
      .select(
        "id, user_id, employee_id, first_name, last_name, email, designation, status, department_id, project_id, reporting_manager_id, reporting_manager, is_reporting_manager, is_bench_manager, is_manager, profile_photo_url"
      )
      .order("first_name", { ascending: true }),
    adminClient
      .from("departments")
      .select("id, name")
      .order("name", { ascending: true }),
    adminClient
      .from("projects")
      .select("id, name")
      .order("name", { ascending: true }),
  ]);

  const allEmployees = (employeesRes.data ?? []) as AssignmentEmployee[];
  const scopedEmployees =
    allowedDepartmentIds === null
      ? allEmployees
      : allEmployees.filter(
          (emp) =>
            emp.department_id && allowedDepartmentIds.includes(emp.department_id)
        );

  const allDepartments = (departmentsRes.data ?? []) as AssignmentOption[];
  const scopedDepartments =
    allowedDepartmentIds === null
      ? allDepartments
      : allDepartments.filter((d) => allowedDepartmentIds.includes(d.id));

  return (
    <div className="flex-1 p-2 sm:p-4">
      <ReportingManagerAssignments
        initialEmployees={scopedEmployees}
        departments={scopedDepartments}
        projects={(projectsRes.data ?? []) as AssignmentOption[]}
        employeesBasePath="/hr-workspace/employees"
      />
    </div>
  );
}
