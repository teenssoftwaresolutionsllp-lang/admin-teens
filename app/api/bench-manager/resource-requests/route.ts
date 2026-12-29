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
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    return await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return ctx.response;

      const [requests, nominations, employees] = await Promise.all([
        client.query(
          `SELECT r.*, p.full_name AS project_manager_name
           FROM public.resource_requests r
           LEFT JOIN public.profiles p ON p.id = r.pm_user_id
           ORDER BY r.created_at DESC`
        ),
        client.query(
          `SELECT n.*, e.first_name, e.last_name, e.employee_id AS employee_code
           FROM public.resource_nominations n
           JOIN public.employees e ON e.id = n.employee_id
           ORDER BY n.created_at DESC`
        ),
        getAuthorizedBenchEmployees(client),
      ]);

      const ids = employees.map((e: any) => e.id);
      const assignments = ids.length
        ? await client.query(
            `SELECT employee_id, allocation_pct, bench_status
             FROM public.bench_assignments
             WHERE employee_id = ANY($1::uuid[]) AND is_current = TRUE`,
            [ids]
          )
        : { rows: [] };

      return NextResponse.json({
        success: true,
        requests: requests.rows,
        nominations: nominations.rows,
        employees,
        assignments: assignments.rows,
      });
    });
  } catch (error) {
    console.error("GET /api/bench-manager/resource-requests:", error);
    return jsonError("Failed to load resource requests.", 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const token = (await cookies()).get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const body = await request.json();
    const { requestId, employeeId, allocationPctProposed, benchManagerComments } = body as {
      requestId?: string;
      employeeId?: string;
      allocationPctProposed?: number;
      benchManagerComments?: string;
    };

    if (!requestId || !employeeId) return jsonError("requestId and employeeId are required.", 400);
    const pct = Number(allocationPctProposed);
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      return jsonError("Allocation percentage must be between 1 and 100.", 400);
    }
    if (benchManagerComments !== undefined &&
        (typeof benchManagerComments !== "string" || benchManagerComments.length > 5000)) {
      return jsonError("Invalid comments.", 400);
    }

    return await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return ctx.response;

      if (!(await isEmployeeInBenchScope(client, employeeId))) {
        return jsonError("Employee is outside your authorized bench scope.", 403);
      }

      const reqResult = await client.query(
        `SELECT * FROM public.resource_requests WHERE id = $1 FOR UPDATE`,
        [requestId]
      );
      const resourceRequest = reqResult.rows[0];
      if (!resourceRequest) return jsonError("Resource request not found.", 404);

      const existing = await client.query(
        `SELECT id FROM public.resource_nominations
         WHERE request_id = $1 AND employee_id = $2 LIMIT 1`,
        [requestId, employeeId]
      );
      if (existing.rows.length) return jsonError("Employee is already nominated for this request.", 409);

      const current = await client.query(
        `SELECT allocation_pct FROM public.bench_assignments
         WHERE employee_id = $1 AND is_current = TRUE
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [employeeId]
      );
      const allocated = Number(current.rows[0]?.allocation_pct || 0);
      if (allocated + pct > 100) {
        return jsonError("Proposed allocation exceeds the employee's available capacity.", 409);
      }

      const inserted = await client.query(
        `INSERT INTO public.resource_nominations
          (request_id, employee_id, proposed_by, readiness_snapshot,
           allocation_pct_proposed, bench_manager_comments, pm_decision,
           hr_approval_status)
         VALUES ($1,$2,$3,$4,$5,$6,'Pending','Pending')
         RETURNING *`,
        [
          requestId, employeeId, ctx.manager.id,
          current.rows[0] ? JSON.stringify({ allocation_pct: allocated }) : null,
          pct, benchManagerComments ?? null,
        ]
      );

      await client.query(
        `UPDATE public.resource_requests
         SET status = CASE WHEN status IN ('Submitted','Under Bench Review')
                           THEN 'Candidates Proposed' ELSE status END,
             updated_at = NOW()
         WHERE id = $1`,
        [requestId]
      );

      await recordBenchAudit(client, {
        actorUserId: actorId,
        actorEmployeeId: ctx.manager.id,
        action: "CREATE_RESOURCE_NOMINATION",
        entityType: "resource_nominations",
        entityId: inserted.rows[0].id,
        relatedEmployeeId: employeeId,
        newValue: inserted.rows[0],
      });

      return NextResponse.json({ success: true, nomination: inserted.rows[0] }, { status: 201 });
    });
  } catch (error) {
    console.error("POST /api/bench-manager/resource-requests:", error);
    return jsonError("Failed to create resource nomination.", 500);
  }
}
