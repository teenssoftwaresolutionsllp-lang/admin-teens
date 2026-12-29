import ApprovalsHub from "@/components/admin/ApprovalsHub";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import { withHrWorkspacePageData, hasHrPagePermission, getHrPageDepartmentScopeForActions } from "../../../lib/hr-workspace-page-access";

export const dynamic = "force-dynamic";

export default async function HrApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{ leaveId?: string; status?: string }>;
}) {
  const params = await searchParams;
  const data = await withHrWorkspacePageData(async (client, ctx) => {
    const canApproveLeave =
      hasHrPagePermission(ctx, "leave.requests", "approve") ||
      hasHrPagePermission(ctx, "leave.requests", "reject");
    const canApproveReg =
      hasHrPagePermission(ctx, "attendance.regularization", "approve") ||
      hasHrPagePermission(ctx, "attendance.regularization", "reject");
    if (!canApproveLeave && !canApproveReg) return null;

    const leaveScope = getHrPageDepartmentScopeForActions(
      ctx, "leave.requests", ["approve", "reject"]
    );
    const regScope = getHrPageDepartmentScopeForActions(
      ctx, "attendance.regularization", ["approve", "reject"]
    );

    const [leaves, regs] = await Promise.all([
      canApproveLeave
        ? client.query(
            `SELECT lr.*, to_jsonb(e) AS employee, to_jsonb(lt) AS leave_type
               FROM public.leave_requests lr
               JOIN public.employees e ON e.id = lr.employee_id
               LEFT JOIN public.leave_types lt ON lt.id = lr.leave_type_id
              WHERE ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
              ORDER BY lr.created_at DESC`,
            [leaveScope]
          )
        : Promise.resolve({ rows: [] }),
      canApproveReg
        ? client.query(
            `SELECT ar.*, to_jsonb(e) AS employee
               FROM public.attendance_regularizations ar
               JOIN public.employees e ON e.id = ar.employee_id
              WHERE ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
              ORDER BY ar.created_at DESC`,
            [regScope]
          )
        : Promise.resolve({ rows: [] }),
    ]);
    return { leaves: leaves.rows, regs: regs.rows };
  });

  if (!data) return <AccessDeniedCard title="Approval Hub Access Denied" message="You do not have explicit approval permissions." />;

  return (
    <ApprovalsHub
      initialProfileRequests={[]}
      initialLeaveRequests={data.leaves as never[]}
      initialRegularizations={data.regs as never[]}
      initialResignationRequests={[]}
      initialWfhRequests={[]}
      selectedLeaveId={params.leaveId ?? null}
      initialLeaveStatus={params.status ?? "pending"}
    />
  );
}
