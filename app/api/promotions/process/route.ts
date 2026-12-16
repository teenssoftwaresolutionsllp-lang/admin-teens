import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

async function verifyAccess() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Unauthorized.", status: 401 };
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  const role = String(profile?.role ?? "").toLowerCase();

  if (error || !["hr", "ceo"].includes(role)) {
    return {
      error: "Only HR and CEO can process promotions.",
      status: 403,
    };
  }

  return { user, role };
}

// GET: Inspect due approved promotions without modifying records.
export async function GET() {
  try {
    const auth = await verifyAccess();

    if ("error" in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const admin = await createAdminClient();

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    const { data, error } = await admin
      .from("employee_promotions")
      .select(`
        id,
        employee_id,
        old_designation,
        new_designation_name,
        old_monthly_ctc,
        new_annual_ctc,
        effective_date,
        status,
        employee:employees(
          employee_id,
          first_name,
          last_name,
          designation,
          salary
        )
      `)
      .eq("status", "approved")
      .lte("effective_date", today)
      .order("effective_date", { ascending: true });

    if (error) throw error;

    return NextResponse.json({
      success: true,
      mode: "dry_run",
      date: today,
      eligible_count: data?.length ?? 0,
      promotions: data ?? [],
      message: "Dry run only. No employee or promotion records were changed.",
    });
  } catch (error) {
    console.error("Promotion dry-run error:", error);

    return NextResponse.json(
      { error: "Failed to inspect due promotions." },
      { status: 500 }
    );
  }
}