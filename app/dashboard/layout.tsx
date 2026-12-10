import { createClient, createAdminClient } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import DashboardShell from "@/components/dashboard/DashboardShell";
import { Profile, UserRole } from "@/lib/types";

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

  if (profile.role === "employee") {
    redirect("/portal");
  }

  const adminClient = await createAdminClient();
  const { data: employeeByUserId, error: employeeLookupError } =
    await adminClient
      .from("employees")
      .select("designation")
      .eq("user_id", user.id)
      .limit(1)
      .maybeSingle();

  if (employeeLookupError) {
    throw new Error(
      `Unable to load employee designation: ${employeeLookupError.message}`
    );
  }

  let employeeDesignation = employeeByUserId?.designation ?? null;

  if (!employeeDesignation && profile.email) {
    const { data: employeeByEmail, error: employeeEmailLookupError } =
      await adminClient
        .from("employees")
        .select("designation")
        .eq("email", profile.email)
        .limit(1)
        .maybeSingle();

    if (employeeEmailLookupError) {
      throw new Error(
        `Unable to load employee designation: ${employeeEmailLookupError.message}`
      );
    }

    employeeDesignation = employeeByEmail?.designation ?? null;
  }

  return (
    <DashboardShell
      profile={profile}
      employeeDesignation={employeeDesignation}
    >
      {children}
    </DashboardShell>
  );
}
