import PayrollMasterData from "@/components/admin/PayrollMasterData";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import {
  getHrAccessContext,
  hasPermission,
  hasSpecializationAccess,
} from "@/lib/hr-permissions";

export const dynamic = "force-dynamic";

export default async function HrPayrollMasterDataPage() {
  const ctx = await getHrAccessContext();
  const canView =
    hasPermission(ctx, "payroll.components", "view") ||
    hasPermission(ctx, "payroll.components", "configure") ||
    hasPermission(ctx, "payroll.statutory", "view") ||
    hasPermission(ctx, "payroll.reports", "view");

  if (!ctx || !hasSpecializationAccess(ctx, "payroll") || !canView) {
    return (
      <AccessDeniedCard
        title="Payroll Master Data Access Denied"
        message="You do not have active Payroll HR permissions to view master payroll data."
      />
    );
  }

  return <PayrollMasterData />;
}
