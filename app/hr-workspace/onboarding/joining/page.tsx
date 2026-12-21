import JoiningEmployeesView from "@/components/admin/JoiningEmployeesView";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import {
  getHrAccessContext,
  hasPermission,
  hasSpecializationAccess,
} from "@/lib/hr-permissions";

export const dynamic = "force-dynamic";

export default async function HrOnboardingJoiningPage() {
  const ctx = await getHrAccessContext();
  const canView =
    hasPermission(ctx, "onboarding.joining", "view") ||
    hasPermission(ctx, "onboarding.joining", "edit") ||
    hasPermission(ctx, "onboarding.joining", "execute") ||
    hasPermission(ctx, "onboarding.candidates", "view");

  if (!ctx || !hasSpecializationAccess(ctx, "onboarding") || !canView) {
    return (
      <AccessDeniedCard
        title="Joining Pipeline Access Denied"
        message="You do not have active Onboarding HR permissions to view joining candidates."
      />
    );
  }

  return (
    <div className="flex-1 space-y-6 p-2 sm:p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Joining
        </h1>
      </div>

      <JoiningEmployeesView joiningHref="/hr-workspace/onboarding" />
    </div>
  );
}
