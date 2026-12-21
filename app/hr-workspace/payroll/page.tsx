import { DataStore } from "@/lib/data-store";
import PayrollManager from "@/components/admin/PayrollManager";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import {
  getAllowedDepartmentIds,
  getGrantedPermissionKeys,
  getHrAccessContext,
  hasPermission,
  hasSpecializationAccess,
} from "@/lib/hr-permissions";

export const dynamic = "force-dynamic";

export default async function HrPayrollPage() {
  const ctx = await getHrAccessContext();
  const canView =
    hasPermission(ctx, "payroll.runs", "view") ||
    hasPermission(ctx, "payroll.assignments", "view") ||
    hasPermission(ctx, "payroll.payslips", "view");

  if (!ctx || !hasSpecializationAccess(ctx, "payroll") || !canView) {
    return (
      <AccessDeniedCard
        title="Payroll Access Denied"
        message="You do not have active Payroll HR permissions."
      />
    );
  }

  const primaryModule = hasPermission(ctx, "payroll.runs", "view")
    ? "payroll.runs"
    : hasPermission(ctx, "payroll.assignments", "view")
      ? "payroll.assignments"
      : "payroll.payslips";

  const allowedDepartmentIds = getAllowedDepartmentIds(
    ctx,
    primaryModule,
    "view"
  );

  const [components, allPayslips, allEmployees] = await Promise.all([
    DataStore.getSalaryComponents(),
    DataStore.getPayslips(),
    DataStore.getEmployees(),
  ]);

  const scopedEmployees =
    allowedDepartmentIds === null
      ? allEmployees
      : allEmployees.filter(
          (emp) =>
            emp.department_id && allowedDepartmentIds.includes(emp.department_id)
        );
  const scopedEmployeeIds = new Set(scopedEmployees.map((e) => e.id));

  const payslips = allPayslips.filter((p) =>
    scopedEmployeeIds.has(p.employee_id)
  );

  return (
    <PayrollManager
      initialComponents={components}
      initialPayslips={payslips}
      employees={scopedEmployees}
      role={ctx.role}
      grantedPermissions={getGrantedPermissionKeys(ctx)}
    />
  );
}
