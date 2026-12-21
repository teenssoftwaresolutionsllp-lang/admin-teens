import { redirect } from "next/navigation";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import {
  HR_SPECIALIZATION_LABELS,
  getGrantedPermissionKeys,
  getHrAccessContext,
} from "@/lib/hr-permissions";
import HrWorkspaceShell from "@/components/hr-workspace/HrWorkspaceShell";
import type { Profile } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HrWorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await getHrAccessContext();

  if (!ctx) {
    redirect("/login");
  }

  if (ctx.isFullHrOrCeo) {
    redirect("/dashboard");
  }

  if (!ctx.isPromotedHR) {
    redirect("/portal");
  }

  const supabase = await createClient();
  const { data: dbProfile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", ctx.userId)
    .maybeSingle();

  const profile: Profile = dbProfile || {
    id: ctx.userId,
    email: ctx.email,
    full_name: ctx.fullName,
    role: ctx.role,
    avatar_url: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const hasCompanyWide = ctx.assignments.some(
    (a) => a.scopeType === "company_wide"
  );
  const allDeptIds = [
    ...new Set(ctx.assignments.flatMap((a) => a.departmentIds)),
  ];

  let scopeSummary = "Department-Scoped";
  if (hasCompanyWide && allDeptIds.length > 0) {
    scopeSummary = "Mixed Scope";
  } else if (hasCompanyWide) {
    scopeSummary = "Company-Wide";
  } else if (allDeptIds.length > 0) {
    const admin = await createAdminClient();
    const { data: depts } = await admin
      .from("departments")
      .select("name")
      .in("id", allDeptIds);
    const names = (depts ?? []).map((d) => d.name);
    scopeSummary =
      names.length > 2
        ? `${names.slice(0, 2).join(", ")} +${names.length - 2}`
        : names.join(", ") || "Department-Scoped";
  }

  const specLabels = ctx.specializations.map(
    (s) => HR_SPECIALIZATION_LABELS[s]?.label ?? s
  );
  const sidebarSubtitle =
    specLabels.length > 0 ? specLabels.join(" • ") : scopeSummary;

  return (
    <HrWorkspaceShell
      profile={profile}
      grantedPermissions={getGrantedPermissionKeys(ctx)}
      scopeSummary={sidebarSubtitle}
    >
      {children}
    </HrWorkspaceShell>
  );
}
