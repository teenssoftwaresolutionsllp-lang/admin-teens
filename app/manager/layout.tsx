
import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { createClient, createAdminClient } from "@/lib/supabase-server";
import type { Profile } from "@/lib/types";

import PortalShell from "@/components/PortalShell";

export const dynamic = "force-dynamic";

export default async function ManagerLayout({
  children,
}: {
  children: ReactNode;
}) {
  // Authenticate user
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

  // Fetch profile
  const { data: profileData, error: profileError } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    throw new Error(
      `Unable to load reporting manager profile: ${profileError.message}`
    );
  }

  if (profileData?.role && profileData.role !== "employee") {
    redirect("/dashboard");
  }

  const profile: Profile = {
    id: user.id,
    email: user.email || "",
    full_name:
      profileData?.full_name ||
      user.user_metadata?.full_name ||
      "Reporting Manager",
    role: "employee",
    avatar_url: profileData?.avatar_url ?? null,
    created_at: profileData?.created_at ?? user.created_at,
    updated_at: profileData?.updated_at ?? user.created_at,
  };

  // Fetch employee details
  const adminClient = await createAdminClient();

  const { data: employeeByUserId, error: employeeError } =
    await adminClient
      .from("employees")
      .select(`
        profile_photo_url,
        designation,
        is_reporting_manager
      `)
      .eq("user_id", user.id)
      .maybeSingle();

  if (employeeError) {
    throw new Error(
      `Unable to load reporting manager details: ${employeeError.message}`
    );
  }

  let employee = employeeByUserId;

  // Fallback to email lookup
  if (!employee && user.email) {
    const { data: employeeByEmail, error: emailError } =
      await adminClient
        .from("employees")
        .select(`
          profile_photo_url,
          designation,
          is_reporting_manager
        `)
        .eq("email", user.email)
        .maybeSingle();

    if (emailError) {
      throw new Error(
        `Unable to load reporting manager details: ${emailError.message}`
      );
    }

    employee = employeeByEmail;
  }

  // Allow only reporting managers
  if (!employee?.is_reporting_manager) {
    redirect("/portal");
  }

  const employeePhotoUrl = employee.profile_photo_url ?? null;
  const employeeDesignation = employee.designation ?? null;

  return (
    <PortalShell
      profile={profile}
      employeePhotoUrl={employeePhotoUrl}
      employeeDesignation={employeeDesignation}
      restrictedResignedAccess={false}
      isReportingManager={true}
    >
      {children}
    </PortalShell>
  );
}
