import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import JoiningEmployeesView from "@/components/admin/JoiningEmployeesView";
import { withHrWorkspacePageData } from "@/lib/hr-workspace-page-access";

export const dynamic = "force-dynamic";

export default async function HrOnboardingJoiningPage() {
  const allowed = await withHrWorkspacePageData(async (_client, ctx) =>
    ctx.permissions.some(
      (p) =>
        (p.module === "onboarding.joining" &&
          ["view", "edit", "execute"].includes(p.action)) ||
        (p.module === "onboarding.candidates" && p.action === "view")
    )
  );

  if (!allowed) {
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
