import { createClient, createAdminClient } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import DashboardShell from "@/components/dashboard/DashboardShell";
import { getHrAccessContext } from "@/lib/hr-permissions";
import type { Profile, UserRole } from "@/lib/types";

export interface HRModuleAccess {
  isPayrollHR: boolean;
  isOnboardingHR: boolean;
  isRecruitmentHR: boolean;
  isAttendanceHR: boolean;
}

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: dbProfile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  const profile: Profile = dbProfile || {
    id: user.id,
    email: user.email || "",
    full_name:
      user.user_metadata?.full_name ||
      user.email?.split("@")[0] ||
      "User",
    role: (user.user_metadata?.role as UserRole) || "hr",
    avatar_url: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  // Promoted HR employees must use the dedicated /hr-workspace layout,
  // never the Main HR / CEO /dashboard layout.
  if (profile.role === "employee") {
    const hrCtx = await getHrAccessContext();
    if (hrCtx?.isPromotedHR) {
      redirect("/hr-workspace");
    }
    redirect("/portal");
  }

  if (profile.role !== "hr" && profile.role !== "ceo") {
    redirect("/portal");
  }

  const adminClient = await createAdminClient();

  let { data: employee } = await adminClient
    .from("employees")
    .select("designation")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();

  if (!employee && profile.email) {
    const { data: employeeByEmail } = await adminClient
      .from("employees")
      .select("designation")
      .eq("email", profile.email)
      .limit(1)
      .maybeSingle();

    employee = employeeByEmail;
  }

  return (
    <DashboardShell
      profile={profile}
      employeeDesignation={employee?.designation ?? null}
    >
      {children}
    </DashboardShell>
  );
}
