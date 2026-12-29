import type { PoolClient } from "pg";

export type BenchManagerContext = {
  manager: {
    id: string;
    user_id: string;
    first_name: string | null;
    last_name: string | null;
    is_bench_manager: boolean;
  };
};

export function jsonError(message: string, status = 400) {
  return Response.json(
    { success: false, message },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

export async function getBenchManagerContext(
  client: PoolClient,
  actorId: string
): Promise<BenchManagerContext | { response: Response }> {
  const profile = await client.query(
    `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
    [actorId]
  );

  if (!profile.rows[0]) {
    return { response: jsonError("Unable to verify user profile.", 403) };
  }

  if (String(profile.rows[0].role || "").toLowerCase() !== "employee") {
    return {
      response: jsonError(
        "Forbidden. Bench Manager access requires employee role.",
        403
      ),
    };
  }

  const result = await client.query(
    `SELECT id, user_id, first_name, last_name, is_bench_manager
     FROM public.employees
     WHERE user_id = $1
     LIMIT 1`,
    [actorId]
  );

  const manager = result.rows[0];

  if (!manager || manager.is_bench_manager !== true) {
    return {
      response: jsonError(
        "Forbidden. Only Bench Managers can access this resource.",
        403
      ),
    };
  }

  return { manager };
}

export async function getAuthorizedBenchEmployees(client: PoolClient) {
  const result = await client.query(
    `SELECT *
     FROM public.employees
     WHERE reporting_manager_id IS NULL
       AND COALESCE(is_reporting_manager, FALSE) = FALSE
       AND COALESCE(is_manager, FALSE) = FALSE
       AND COALESCE(is_bench_manager, FALSE) = FALSE
     ORDER BY first_name`
  );
  return result.rows;
}

export async function isEmployeeInBenchScope(
  client: PoolClient,
  employeeId: string
): Promise<boolean> {
  const result = await client.query(
    `SELECT id
     FROM public.employees
     WHERE id = $1
       AND reporting_manager_id IS NULL
       AND COALESCE(is_reporting_manager, FALSE) = FALSE
       AND COALESCE(is_manager, FALSE) = FALSE
       AND COALESCE(is_bench_manager, FALSE) = FALSE
     LIMIT 1`,
    [employeeId]
  );
  return result.rows.length > 0;
}

export async function recordBenchAudit(
  client: PoolClient,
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
  await client.query(
    `INSERT INTO public.bench_audit_logs
      (actor_user_id, actor_employee_id, action, entity_type, entity_id,
       related_employee_id, previous_value, new_value, reason)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9)`,
    [
      params.actorUserId,
      params.actorEmployeeId ?? null,
      params.action,
      params.entityType,
      params.entityId ?? null,
      params.relatedEmployeeId ?? null,
      params.previousValue == null ? null : JSON.stringify(params.previousValue),
      params.newValue == null ? null : JSON.stringify(params.newValue),
      params.reason ?? null,
    ]
  );
}

export async function sendBenchNotification(
  client: PoolClient,
  params: {
    userId: string;
    title: string;
    message: string;
    type?: string;
    link?: string;
  }
) {
  await client.query(
    `INSERT INTO public.notifications
      (recipient_user_id, title, message, type, is_read)
     VALUES ($1,$2,$3,$4,FALSE)`,
    [
      params.userId,
      params.title,
      params.message,
      params.type ?? "bench_manager",
    ]
  );
}

export async function getBenchEffectiveDates(
  client: PoolClient,
  employeeIds: string[]
): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  if (employeeIds.length === 0) return map;

  const result = await client.query(
    `SELECT employee_id, start_date
     FROM public.bench_assignments
     WHERE employee_id = ANY($1::uuid[])
       AND is_current = TRUE`,
    [employeeIds]
  );

  for (const row of result.rows) {
    if (row.employee_id && row.start_date) {
      map.set(row.employee_id, String(row.start_date).slice(0, 10));
    }
  }
  return map;
}
