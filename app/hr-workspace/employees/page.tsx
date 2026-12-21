import { createAdminClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";
import EmployeeTable from "@/components/EmployeeTable";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import {
  getAllowedDepartmentIds,
  getGrantedPermissionKeys,
  getHrAccessContext,
  hasPermission,
} from "@/lib/hr-permissions";
import type { Department } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HrEmployeesPage() {
  const ctx = await getHrAccessContext();
  const canView =
    hasPermission(ctx, "employees.directory", "view") ||
    hasPermission(ctx, "employees.profiles", "view");

  if (!ctx || !canView) {
    return (
      <AccessDeniedCard
        title="Employee Directory Access Denied"
        message="You do not have active Employee Management HR permissions."
      />
    );
  }

  const primaryModule = hasPermission(ctx, "employees.directory", "view")
    ? "employees.directory"
    : "employees.profiles";
  const allowedDepartmentIds = getAllowedDepartmentIds(
    ctx,
    primaryModule,
    "view"
  );

  const admin = await createAdminClient();
  const [allEmployees, deptRes] = await Promise.all([
    DataStore.getEmployees(),
    admin.from("departments").select("id, name, description, created_at").order("name"),
  ]);

  const allDepartments = (deptRes.data ?? []) as Department[];

  const scopedEmployees =
    allowedDepartmentIds === null
      ? allEmployees
      : allEmployees.filter(
          (emp) =>
            emp.department_id && allowedDepartmentIds.includes(emp.department_id)
        );

  const scopedDepartments =
    allowedDepartmentIds === null
      ? allDepartments
      : allDepartments.filter((dept) => allowedDepartmentIds.includes(dept.id));

  return (
    <EmployeeTable
      employees={scopedEmployees}
      departments={scopedDepartments}
      role={ctx.role}
      grantedPermissions={getGrantedPermissionKeys(ctx)}
      detailBasePath="/hr-workspace/employees"
    />
  );
}
