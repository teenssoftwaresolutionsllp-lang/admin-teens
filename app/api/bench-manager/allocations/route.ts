import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import {
  getBenchManagerContext,
  getAuthorizedBenchEmployees,
  isEmployeeInBenchScope,
  recordBenchAudit,
  jsonError,
} from "../../../../lib/bench-manager";

export const dynamic = "force-dynamic";
export const revalidate = 0;


export async function GET() {
  try {
    const token = (await cookies()).get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token)))
      return jsonError("Unauthorized. Please log in again.", 401);

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return { denied: ctx.response.status };

      const employees = await getAuthorizedBenchEmployees(client);
      const ids = employees.map((e: any) => e.id);
      const names = new Map(employees.map((e: any) => [
        e.id, `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() || "Employee"
      ]));

      const [allocations, changes] = ids.length ? await Promise.all([
        client.query(
          `SELECT * FROM public.allocation_history
           WHERE employee_id = ANY($1::uuid[]) ORDER BY start_date DESC`, [ids]),
        client.query(
          `SELECT * FROM public.bench_allocation_change_requests
           WHERE employee_id = ANY($1::uuid[]) ORDER BY created_at DESC`, [ids])
      ]) : [{ rows: [] }, { rows: [] }];

      const totals = new Map<string, number>();
      for (const a of allocations.rows) {
        if (a.status === "Active")
          totals.set(a.employee_id, (totals.get(a.employee_id) || 0) + Number(a.allocation_pct || 0));
      }

      return {
        success: true,
        allocations: allocations.rows.map((a: any) => ({
          ...a, employee_name: names.get(a.employee_id) || "Employee"
        })),
        changeRequests: changes.rows.map((c: any) => ({
          ...c, employee_name: names.get(c.employee_id) || "Employee"
        })),
        capacitySummary: employees.map((e: any) => {
          const allocated = totals.get(e.id) || 0;
          return {
            id: e.id, name: names.get(e.id) || "Employee",
            employee_id: e.employee_id, allocated_pct: allocated,
            available_pct: Math.max(0, 100 - allocated)
          };
        })
      };
    });

    if ("denied" in result)
      return jsonError("Forbidden. Bench Manager access required.", result.denied);
    return NextResponse.json(result);
  } catch (error) {
    console.error("Bench allocations GET failed:", error);
    return jsonError("Failed to load allocations.", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const token = (await cookies()).get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token)))
      return jsonError("Unauthorized. Please log in again.", 401);

    const body = await req.json();
    const { allocationId, employeeId, requestType,
      requestedAllocationPct, requestedEndDate, reason } = body;

    if (!allocationId || !employeeId || !requestType || !reason)
      return jsonError("allocationId, employeeId, requestType, and reason are required.", 400);

    if (!["Extension", "Reduction", "Release"].includes(requestType))
      return jsonError("Invalid allocation request type.", 400);

    if (typeof reason !== "string" || !reason.trim() || reason.length > 2000)
      return jsonError("A valid reason is required (maximum 2000 characters).", 400);

    if (requestedAllocationPct != null &&
        (!Number.isFinite(Number(requestedAllocationPct)) ||
         Number(requestedAllocationPct) <= 0 || Number(requestedAllocationPct) > 100))
      return jsonError("Allocation percentage must be between 1 and 100.", 400);

    if (requestedEndDate != null && requestedEndDate !== "") {
      const date = String(requestedEndDate);
      const parsed = new Date(`${date}T00:00:00Z`);
      if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date) ||
          Number.isNaN(parsed.getTime()) ||
          parsed.toISOString().slice(0, 10) !== date)
        return jsonError("requestedEndDate must be a valid YYYY-MM-DD date.", 400);
    }

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return { denied: ctx.response.status };

      if (!(await isEmployeeInBenchScope(client, employeeId)))
        return { forbidden: true };

      const allocation = await client.query(
        `SELECT id FROM public.allocation_history
         WHERE id = $1 AND employee_id = $2 AND status = 'Active' FOR UPDATE`,
        [allocationId, employeeId]
      );
      if (!allocation.rows.length) return { notFound: true };

      const pending = await client.query(
        `SELECT id FROM public.bench_allocation_change_requests
         WHERE allocation_id = $1 AND status = 'Pending' LIMIT 1`,
        [allocationId]
      );
      if (pending.rows.length) return { duplicate: true };

      const inserted = await client.query(
        `INSERT INTO public.bench_allocation_change_requests
          (allocation_id, employee_id, request_type, requested_allocation_pct,
           requested_end_date, reason, status, requested_by)
         VALUES ($1,$2,$3,$4,$5,$6,'Pending',$7) RETURNING *`,
        [allocationId, employeeId, requestType,
         requestedAllocationPct ? Number(requestedAllocationPct) : null,
         requestedEndDate || null, reason.trim(), actorId]
      );

      await recordBenchAudit(client, {
        actorUserId: actorId, actorEmployeeId: ctx.manager.id,
        action: `REQUEST_ALLOCATION_${requestType.toUpperCase()}`,
        entityType: "bench_allocation_change_requests",
        entityId: inserted.rows[0].id, relatedEmployeeId: employeeId,
        newValue: inserted.rows[0], reason: reason.trim()
      });
      return { success: true, changeRequest: inserted.rows[0] };
    });

    if ("denied" in result) return jsonError("Bench Manager access required.", result.denied);
    if ("forbidden" in result) return jsonError("Employee is outside your authorized bench scope.", 403);
    if ("notFound" in result) return jsonError("Active allocation not found for this employee.", 404);
    if ("duplicate" in result) return jsonError("A pending change request already exists for this allocation.", 409);
    return NextResponse.json(result);
  } catch (error) {
    console.error("Bench allocations POST failed:", error);
    return jsonError("Failed to submit allocation change request.", 500);
  }
}
