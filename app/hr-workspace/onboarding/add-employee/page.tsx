import {
  getAllowedDepartmentIds,
  getHrAccessContext,
  hasPermission,
  hasSpecializationAccess,
} from "@/lib/hr-permissions";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import AddEmployeePageServer from "@/components/admin/AddEmployeePageServer";

export const dynamic = "force-dynamic";

export default async function HrOnboardingAddEmployeePage({
  searchParams,
}: {
  searchParams: Promise<{ candidateId?: string }>;
}) {
  const ctx = await getHrAccessContext();
  const canAccess =
    hasPermission(ctx, "onboarding.candidates", "submit") ||
    hasPermission(ctx, "onboarding.documents", "view") ||
    hasPermission(ctx, "onboarding.joining", "view") ||
    hasPermission(ctx, "onboarding.joining", "execute");

  if (!ctx || !hasSpecializationAccess(ctx, "onboarding") || !canAccess) {
    return (
      <AccessDeniedCard
        title="Add Employee Queue Access Denied"
        message="You do not have active Onboarding HR permissions for the Add Candidate & Verification queue."
      />
    );
  }

  const primaryModule = hasPermission(ctx, "onboarding.documents", "view")
    ? "onboarding.documents"
    : hasPermission(ctx, "onboarding.joining", "execute")
      ? "onboarding.joining"
      : "onboarding.candidates";
  const primaryAction =
    primaryModule === "onboarding.joining"
      ? "execute"
      : primaryModule === "onboarding.candidates"
        ? "submit"
        : "view";

  const allowedDepartmentIds = getAllowedDepartmentIds(
    ctx,
    primaryModule,
    primaryAction
  );

  const { candidateId } = await searchParams;

  return (
    <AddEmployeePageServer
      requestedCandidateId={candidateId}
      allowedDepartmentIds={allowedDepartmentIds}
      canSendJoiningLetter={hasPermission(ctx, "onboarding.joining", "execute")}
      basePath="/hr-workspace/onboarding/add-employee"
      homeHref="/hr-workspace"
      homeLabel="HR Workspace"
      joiningHref="/hr-workspace/onboarding"
    />
  );
}
