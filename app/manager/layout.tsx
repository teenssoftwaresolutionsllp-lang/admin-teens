import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

import type { Profile } from "@/lib/types";
import PortalShell from "@/components/PortalShell";

export const dynamic = "force-dynamic";

export default async function ManagerLayout({
  children,
}: {
  children: ReactNode;
}) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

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
      "Manager",
    role: "employee",
    avatar_url: profileData?.avatar_url ?? null,
    created_at: profileData?.created_at ?? user.created_at,
    updated_at: profileData?.updated_at ?? user.created_at,
  };

  const adminClient = await createAdminClient();

  const employeeSelect = `
    profile_photo_url,
    designation,
    is_reporting_manager,
    is_bench_manager
  `;

  const { data: employeeByUserId, error: employeeError } =
    await adminClient
      .from("employees")
      .select(employeeSelect)
      .eq("user_id", user.id)
      .maybeSingle();

  if (employeeError) {
    throw new Error(
      `Unable to load manager workspace details: ${employeeError.message}`
    );
  }

  let employee = employeeByUserId;

  if (!employee && user.email) {
    const { data: employeeByEmail, error: emailError } =
      await adminClient
        .from("employees")
        .select(employeeSelect)
        .eq("email", user.email)
        .maybeSingle();

    if (emailError) {
      throw new Error(
        `Unable to load manager workspace details: ${emailError.message}`
      );
    }

    employee = employeeByEmail;
  }

  const hasManagerAccess =
    employee?.is_reporting_manager === true ||
    employee?.is_bench_manager === true;

  if (!hasManagerAccess) {
    redirect("/portal");
  }

  const employeePhotoUrl = employee?.profile_photo_url ?? null;
  const employeeDesignation = employee?.designation ?? null;

  return (
    <PortalShell
      profile={profile}
      employeePhotoUrl={employeePhotoUrl}
      employeeDesignation={employeeDesignation}
      restrictedResignedAccess={false}
      isReportingManager={employee?.is_reporting_manager === true}
      isBenchManager={employee?.is_bench_manager === true}
    >
      {children}
    </PortalShell>
  );
}
