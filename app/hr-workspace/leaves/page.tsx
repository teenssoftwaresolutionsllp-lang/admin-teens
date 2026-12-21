import { DataStore } from "@/lib/data-store";
import LeaveManager from "@/components/admin/LeaveManager";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import {
  getAllowedDepartmentIds,
  getGrantedPermissionKeys,
  getHrAccessContext,
  hasPermission,
} from "@/lib/hr-permissions";

export const dynamic = "force-dynamic";

export default async function HrLeavesPage() {
  const ctx = await getHrAccessContext();
  if (!ctx || !hasPermission(ctx, "leave.requests", "view")) {
    return (
      <AccessDeniedCard
        title="Leave Management Access Denied"
        message="You do not have active Leave Management HR permissions."
      />
    );
  }

  const allowedDepartmentIds = getAllowedDepartmentIds(
    ctx,
    "leave.requests",
    "view"
  );

  const currentYear = new Date().getFullYear();
  const historyStartDate = `${currentYear - 4}-01-01`;
  const historyEndDate = `${currentYear}-12-31`;

  const [leaveTypes, allLeaveRequests, allEmployees, allRestorations] =
    await Promise.all([
      DataStore.getLeaveTypes(),
      DataStore.getLeaveRequests(),
      DataStore.getEmployees(),
      DataStore.getLeaveAttendanceRestorations(
        historyStartDate,
        historyEndDate
      ),
    ]);

  const scopedEmployees =
    allowedDepartmentIds === null
      ? allEmployees
      : allEmployees.filter(
          (emp) =>
            emp.department_id && allowedDepartmentIds.includes(emp.department_id)
        );
  const scopedEmployeeIds = new Set(scopedEmployees.map((e) => e.id));

  const leaveRequests = allLeaveRequests.filter((req) =>
    scopedEmployeeIds.has(req.employee_id)
  );
  const leaveRestorations = allRestorations.filter((r) =>
    scopedEmployeeIds.has(r.employee_id)
  );

  const leaveBalances = (
    await Promise.all(
      scopedEmployees.map((employee) =>
        DataStore.getLeaveBalances(employee.id)
      )
    )
  ).flat();

  return (
    <LeaveManager
      leaveTypes={leaveTypes}
      leaveRequests={leaveRequests}
      employees={scopedEmployees}
      leaveBalances={leaveBalances}
      leaveRestorations={leaveRestorations}
      grantedPermissions={getGrantedPermissionKeys(ctx)}
    />
  );
}
