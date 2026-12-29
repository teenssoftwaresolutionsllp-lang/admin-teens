import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import JoiningCandidates from "@/components/admin/JoiningCandidates";
import { withHrWorkspacePageData } from "@/lib/hr-workspace-page-access";

export const dynamic = "force-dynamic";

export default async function HrOnboardingPage() {
  const allowed = await withHrWorkspacePageData(async (_client, ctx) =>
    ctx.permissions.some((p) => p.module.startsWith("onboarding."))
  );

  if (!allowed) {
    return (
      <AccessDeniedCard
        title="Onboarding Access Denied"
        message="You do not have active Onboarding HR permissions."
      />
    );
  }

  return <JoiningCandidates />;
}
