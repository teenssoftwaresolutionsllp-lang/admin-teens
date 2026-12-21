import { DataStore } from "@/lib/data-store";
import ApprovalsHub from "@/components/admin/ApprovalsHub";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import {
  getAllowedDepartmentIds,
  getHrAccessContext,
  hasPermission,
} from "@/lib/hr-permissions";

export const dynamic = "force-dynamic";

export default async function HrApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{ leaveId?: string; status?: string }>;
}) {
  const ctx = await getHrAccessContext();
  const canApproveLeave =
    hasPermission(ctx, "leave.requests", "approve") ||
    hasPermission(ctx, "leave.requests", "reject");
  const canApproveReg =
    hasPermission(ctx, "attendance.regularization", "approve") ||
    hasPermission(ctx, "attendance.regularization", "reject");

  if (!ctx || (!canApproveLeave && !canApproveReg)) {
    return (
      <AccessDeniedCard
        title="Approval Hub Access Denied"
        message="You do not have explicit approval permissions."
      />
    );
  }

  const { leaveId, status } = await searchParams;
  const allEmployees = await DataStore.getEmployees();
  const empDeptMap = new Map(
    allEmployees.map((e) => [e.id, e.department_id ?? null])
  );

  const leaveDeptScope = canApproveLeave
    ? getAllowedDepartmentIds(
        ctx,
        "leave.requests",
        hasPermission(ctx, "leave.requests", "approve") ? "approve" : "reject"
      )
    : [];

  const regDeptScope = canApproveReg
    ? getAllowedDepartmentIds(
        ctx,
        "attendance.regularization",
        hasPermission(ctx, "attendance.regularization", "approve")
          ? "approve"
          : "reject"
      )
    : [];

  const [allLeaves, allRegs] = await Promise.all([
    canApproveLeave ? DataStore.getLeaveRequests() : Promise.resolve([]),
    canApproveReg
      ? DataStore.getAttendanceRegularizations()
      : Promise.resolve([]),
  ]);

  const leaveRequests = allLeaves.filter((req) => {
    if (leaveDeptScope === null) return true;
    const deptId = empDeptMap.get(req.employee_id);
    return Boolean(deptId && leaveDeptScope.includes(deptId));
  });

  const regularizations = allRegs.filter((reg) => {
    if (regDeptScope === null) return true;
    const deptId = empDeptMap.get(reg.employee_id);
    return Boolean(deptId && regDeptScope.includes(deptId));
  });

  return (
    <ApprovalsHub
      initialProfileRequests={[]}
      initialLeaveRequests={leaveRequests}
      initialRegularizations={regularizations}
      initialAttendanceTickets={[]}
      initialResignationRequests={[]}
      initialWfhRequests={[]}
      selectedLeaveId={leaveId ?? null}
      initialLeaveStatus={status ?? "pending"}
    />
  );
}
