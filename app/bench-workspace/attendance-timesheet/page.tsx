
import { createClient, createAdminClient } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import AttendanceTimesheet from "@/components/manager/AttendanceTimesheet";

export const dynamic = "force-dynamic";

export default async function BenchAttendanceTimesheetPage() {
  // =========================================
  // 1. AUTHENTICATION
  // =========================================

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // =========================================
  // 2. PROFILE VALIDATION
  // =========================================

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    redirect("/portal");
  }

  const role = String(profile.role || "").toLowerCase();

  if (role !== "employee") {
    redirect(
      role === "hr" || role === "ceo" ? "/dashboard" : "/portal"
    );
  }

  // =========================================
  // 3. BENCH MANAGER VALIDATION
  // =========================================

  const admin = await createAdminClient();

  const { data: benchManager, error: benchManagerError } = await admin
    .from("employees")
    .select("id, user_id, is_bench_manager")
    .eq("user_id", user.id)
    .maybeSingle();

  if (
    benchManagerError ||
    !benchManager ||
    benchManager.is_bench_manager !== true
  ) {
    console.error(
      "Bench Manager attendance page authorization failed:",
      benchManagerError?.message
    );

    redirect("/portal");
  }

  // =========================================
  // 4. ATTENDANCE & TIMESHEETS
  // =========================================

  return <AttendanceTimesheet apiBase="/api/bench-manager" />;
}
