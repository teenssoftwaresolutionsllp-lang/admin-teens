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

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export async function GET() {
  try {
    const token = (await cookies()).get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    return await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return ctx.response;

      const employees = await getAuthorizedBenchEmployees(client);
      const ids = employees.map((e: any) => e.id);
      const result = await client.query(
        `SELECT r.*, e.first_name, e.last_name,
                e.employee_id AS employee_code,
                concat_ws(' ', e.first_name, e.last_name) AS employee_name
         FROM public.bench_reviews r
         JOIN public.employees e ON e.id = r.employee_id
         WHERE r.employee_id = ANY($1::uuid[])
         ORDER BY r.created_at DESC`,
        [ids]
      );

      return NextResponse.json({
        success: true,
        employees: employees.map((e: any) => ({
          id: e.id,
          name: [e.first_name, e.last_name].filter(Boolean).join(" "),
        })),
        reviews: result.rows,
      });
    });
  } catch (error) {
    console.error("GET /api/bench-manager/reviews:", error);
    return jsonError("Failed to load bench reviews.", 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const token = (await cookies()).get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const body = await request.json();
    const {
      employeeId, reviewPeriod, taskCompletionNotes, workQualityNotes,
      learningProgressNotes, supportingEvidence, feedback, developmentActions,
      readinessDecision, nextReviewDate, benchStatus,
    } = body as Record<string, any>;

    if (!employeeId || !reviewPeriod || !readinessDecision) {
      return jsonError("employeeId, reviewPeriod and readinessDecision are required.", 400);
    }
    if (!["Ready", "Needs Training", "Under Evaluation"].includes(readinessDecision)) {
      return jsonError("Invalid readiness decision.", 400);
    }
    if (!feedback || typeof feedback !== "string" || feedback.trim().length < 3) {
      return jsonError("Review feedback is required.", 400);
    }
    if (nextReviewDate && !validDate(nextReviewDate)) {
      return jsonError("nextReviewDate must be a valid YYYY-MM-DD date.", 400);
    }
    if (["Needs Training", "Under Evaluation"].includes(readinessDecision) &&
        (!nextReviewDate || nextReviewDate <= new Date().toISOString().slice(0, 10))) {
      return jsonError("A future next review date is required for this decision.", 400);
    }
    if (readinessDecision === "Needs Training" &&
        (!developmentActions || (Array.isArray(developmentActions) && !developmentActions.length))) {
      return jsonError("Development actions are required when training is needed.", 400);
    }
    const allowedBenchStatuses = ["Available", "Training", "Under Evaluation", "Proposed", "On Leave"];
    if (benchStatus && !allowedBenchStatuses.includes(benchStatus)) {
      return jsonError("Invalid bench status. Use the approved allocation workflow for allocation changes.", 400);
    }

    return await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return ctx.response;

      if (!(await isEmployeeInBenchScope(client, employeeId))) {
        return jsonError("Employee is outside your authorized bench scope.", 403);
      }

      const inserted = await client.query(
        `INSERT INTO public.bench_reviews
          (employee_id, reviewer_id, review_period, task_completion_notes,
           work_quality_notes, learning_progress_notes, supporting_evidence,
           feedback, development_actions, readiness_decision, next_review_date)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING *`,
        [
          employeeId, ctx.manager.id, reviewPeriod, taskCompletionNotes ?? null,
          workQualityNotes ?? null, learningProgressNotes ?? null,
          supportingEvidence ?? null, feedback.trim(),
          developmentActions ?? null, readinessDecision, nextReviewDate ?? null,
        ]
      );

      const current = await client.query(
        `SELECT * FROM public.bench_assignments
         WHERE employee_id = $1 AND is_current = TRUE
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [employeeId]
      );

      if (current.rows[0]) {
        await client.query(
          `UPDATE public.bench_assignments
           SET readiness_status = $2,
               bench_status = COALESCE($3, bench_status),
               updated_at = NOW()
           WHERE id = $1`,
          [current.rows[0].id, readinessDecision, benchStatus ?? null]
        );
      } else {
        await client.query(
          `INSERT INTO public.bench_assignments
            (employee_id, bench_manager_id, bench_status, readiness_status,
             is_current, created_by)
           VALUES ($1,$2,$3,$4,TRUE,$5)`,
          [employeeId, ctx.manager.id, benchStatus || "Under Evaluation",
           readinessDecision, actorId]
        );
      }

      await recordBenchAudit(client, {
        actorUserId: actorId,
        actorEmployeeId: ctx.manager.id,
        action: "CREATE_BENCH_REVIEW",
        entityType: "bench_reviews",
        entityId: inserted.rows[0].id,
        relatedEmployeeId: employeeId,
        newValue: inserted.rows[0],
      });

      return NextResponse.json({ success: true, review: inserted.rows[0] }, { status: 201 });
    });
  } catch (error) {
    console.error("POST /api/bench-manager/reviews:", error);
    return jsonError("Failed to save bench review.", 500);
  }
}
