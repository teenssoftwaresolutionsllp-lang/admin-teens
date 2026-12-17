
import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { createClient, createAdminClient } from "@/lib/supabase-server";
import type { Profile } from "@/lib/types";

import PortalShell from "@/components/PortalShell";

export const dynamic = "force-dynamic";

export default async function BenchWorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  // =========================================
  // 1. AUTHENTICATION
  // =========================================

  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

  // =========================================
  // 2. PROFILE VALIDATION
  // =========================================

  const { data: profileData, error: profileError } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profileData) {
    redirect("/portal");
  }

  const role = String(profileData.role || "").toLowerCase();

  if (role !== "employee") {
    redirect(
      role === "hr" || role === "ceo" ? "/dashboard" : "/portal"
    );
  }

  const profile: Profile = {
    id: user.id,
    email: user.email || "",
    full_name:
      profileData.full_name ||
      user.user_metadata?.full_name ||
      "Bench Manager",
    role: "employee",
    avatar_url: profileData.avatar_url ?? null,
    created_at: profileData.created_at ?? user.created_at,
    updated_at: profileData.updated_at ?? user.created_at,
  };

  // =========================================
  // 3. BENCH MANAGER VALIDATION
  // =========================================

  const adminClient = await createAdminClient();

  const { data: employee, error: employeeError } =
    await adminClient
      .from("employees")
      .select(
        "id, user_id, profile_photo_url, designation, is_bench_manager"
      )
      .eq("user_id", user.id)
      .maybeSingle();

  if (employeeError) {
    console.error(
      "Bench Manager workspace employee lookup failed:",
      employeeError.message
    );

    throw new Error(
      `Unable to load Bench Manager workspace details: ${employeeError.message}`
    );
  }

  if (!employee || employee.is_bench_manager !== true) {
    redirect("/workspace");
  }

  // =========================================
  // 4. RENDER BENCH MANAGER WORKSPACE
  // =========================================

  return (
    <PortalShell
      profile={profile}
      employeePhotoUrl={employee.profile_photo_url ?? null}
      employeeDesignation={employee.designation ?? null}
      restrictedResignedAccess={false}
      isBenchManager={true}
    >
      {children}
    </PortalShell>
  );
}
