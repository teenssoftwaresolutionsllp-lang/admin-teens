import { createClient, createAdminClient } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import type { UserRole } from "@/lib/types";
import AddEmployeePageServer from "@/components/admin/AddEmployeePageServer";

export default async function AddEmployeePage({
  searchParams,
}: {
  searchParams: Promise<{ candidateId?: string }>;
}) {
  const { candidateId } = await searchParams;

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

  const adminClient = await createAdminClient();
  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    redirect("/dashboard");
  }

  const role = String(profile.role || "").toLowerCase() as UserRole;
  if (!["hr", "ceo"].includes(role)) {
    redirect("/dashboard");
  }

  return (
    <AddEmployeePageServer
      requestedCandidateId={candidateId}
      allowedDepartmentIds={null}
      canSendJoiningLetter={role === "hr"}
      basePath="/dashboard/employees/add"
      homeHref="/dashboard"
      homeLabel="Dashboard"
      joiningHref="/dashboard/joining"
    />
  );
}
