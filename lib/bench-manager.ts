import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";

export type BenchManagerContext = {
  admin: Awaited<ReturnType<typeof createAdminClient>>;
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  manager: {
    id: string;
    user_id: string;
    first_name: string | null;
    last_name: string | null;
    is_bench_manager: boolean | null;
  };
};

export function jsonError(message: string, status = 400) {
  return NextResponse.json(
    { success: false, message },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

/**
 * Verifies that the caller is authenticated, has profiles.role === "employee",
 * and has employees.is_bench_manager === true.
 */
export async function getBenchManagerContext(): Promise<
  BenchManagerContext | { response: NextResponse }
> {
  const supabase = await createClient();
  const admin = await createAdminClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { response: jsonError("Unauthorized. Please log in again.", 401) };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return { response: jsonError("Unable to verify user profile.", 403) };
  }

  if (String(profile.role || "").toLowerCase() !== "employee") {
    return {
      response: jsonError(
        "Forbidden. Bench Manager access requires employee role.",
        403
      ),
    };
  }

  const { data: manager, error: managerError } = await admin
    .from("employees")
    .select("id, user_id, first_name, last_name, is_bench_manager")
    .eq("user_id", user.id)
    .maybeSingle();

  if (managerError) {
    console.error("Bench Manager lookup error:", managerError.message);
    return { response: jsonError("Unable to verify Bench Manager account.", 500) };
  }

  if (!manager || manager.is_bench_manager !== true) {
    return {
      response: jsonError(
        "Forbidden. Only Bench Managers can access this resource.",
        403
      ),
    };
  }

  return { admin, supabase, userId: user.id, manager };
}

/**
 * Fetches all employees eligible for the Bench Manager's authorized scope:
 * reporting_manager_id IS NULL, is_reporting_manager false/null,
 * is_manager false/null, is_bench_manager false/null.
 */
export async function getAuthorizedBenchEmployees(
  admin: Awaited<ReturnType<typeof createAdminClient>>
) {
  const { data, error } = await admin
    .from("employees")
    .select("*")
    .is("reporting_manager_id", null)
    .or("is_reporting_manager.is.null,is_reporting_manager.eq.false")
    .or("is_manager.is.null,is_manager.eq.false")
    .or("is_bench_manager.is.null,is_bench_manager.eq.false")
    .order("first_name");

  if (error) {
    throw new Error(`Unable to load bench employees: ${error.message}`);
  }

  return data || [];
}

/**
 * Verifies that a target employeeId is within the Bench Manager's authorized scope.
 */
export async function isEmployeeInBenchScope(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  employeeId: string
): Promise<boolean> {
  const { data, error } = await admin
    .from("employees")
    .select("id")
    .eq("id", employeeId)
    .is("reporting_manager_id", null)
    .or("is_reporting_manager.is.null,is_reporting_manager.eq.false")
    .or("is_manager.is.null,is_manager.eq.false")
    .or("is_bench_manager.is.null,is_bench_manager.eq.false")
    .maybeSingle();

  return !error && Boolean(data);
}

/**
 * Records an immutable audit log entry in bench_audit_logs.
 */
export async function recordBenchAudit(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  params: {
    actorUserId: string;
    actorEmployeeId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    relatedEmployeeId?: string | null;
    previousValue?: unknown;
    newValue?: unknown;
    reason?: string | null;
  }
) {
  const { error } = await admin.from("bench_audit_logs").insert({
    actor_user_id: params.actorUserId,
    actor_employee_id: params.actorEmployeeId ?? null,
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId ?? null,
    related_employee_id: params.relatedEmployeeId ?? null,
    previous_value: params.previousValue ?? null,
    new_value: params.newValue ?? null,
    reason: params.reason ?? null,
  });

  if (error) {
    console.error("Bench audit log error:", error.message);
  }
}

/**
 * Sends a notification using the existing notifications table.
 */
export async function sendBenchNotification(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  params: {
    userId: string;
    title: string;
    message: string;
    type?: string;
    link?: string;
  }
) {
  const { error } = await admin.from("notifications").insert({
    recipient_user_id: params.userId,
    title: params.title,
    message: params.message,
    type: params.type ?? "bench_manager",
    is_read: false,
  });

  if (error) {
    console.error("Bench notification error:", error.message);
  }
}

/**
 * Resolves the effective bench start date (YYYY-MM-DD in IST) for a list of
 * bench employee IDs using their current `bench_assignments.start_date`.
 * Falls back safely to `null` if no assignment record exists (never assumes
 * historical attendance belongs to the Bench Manager).
 */
export async function getBenchEffectiveDates(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  employeeIds: string[]
): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  if (employeeIds.length === 0) return map;

  const { data } = await admin
    .from("bench_assignments")
    .select("employee_id, start_date")
    .in("employee_id", employeeIds)
    .eq("is_current", true);

  for (const row of data || []) {
    if (row.employee_id && row.start_date) {
      map.set(row.employee_id, String(row.start_date).slice(0, 10));
    }
  }

  return map;
}
