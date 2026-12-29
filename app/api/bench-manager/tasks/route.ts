import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import {
  getBenchManagerContext,
  getAuthorizedBenchEmployees,
  isEmployeeInBenchScope,
  recordBenchAudit,
  sendBenchNotification,
  jsonError,
} from "../../../../lib/bench-manager";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const token = (await cookies()).get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const requestedStatus = request.nextUrl.searchParams.get("status");
    const statusFilter =
      requestedStatus && requestedStatus.toLowerCase() !== "all"
        ? requestedStatus
        : null;

    return await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return ctx.response;

      const employees = await getAuthorizedBenchEmployees(client);
      const ids = employees.map((e: any) => e.id);
      const result = await client.query(
        `SELECT t.*, e.first_name, e.last_name,
                e.employee_id AS employee_code,
                concat_ws(' ', e.first_name, e.last_name) AS employee_name
         FROM public.bench_tasks t
         JOIN public.employees e ON e.id = t.employee_id
         WHERE t.employee_id = ANY($1::uuid[])
           AND ($2::text IS NULL OR lower(t.status) = lower($2))
         ORDER BY t.created_at DESC`,
        [ids, statusFilter]
      );

      return NextResponse.json({
        success: true,
        tasks: result.rows,
        employees: employees.map((e: any) => ({
          id: e.id,
          name: [e.first_name, e.last_name].filter(Boolean).join(" "),
          employee_id: e.employee_id ?? null,
        })),
      });
    });
  } catch (error) {
    console.error("GET /api/bench-manager/tasks:", error);
    return jsonError("Failed to load bench tasks.", 500);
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
      employeeId, title, taskType, skill, description, priority,
      dueDate, estimatedHours, acceptanceCriteria,
    } = body as Record<string, any>;

    if (!employeeId || !title || typeof title !== "string" || !title.trim()) {
      return jsonError("employeeId and task title are required.", 400);
    }
    if (title.length > 200) return jsonError("Task title is too long.", 400);
    if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      return jsonError("dueDate must use YYYY-MM-DD.", 400);
    }
    if (estimatedHours != null &&
        (!Number.isFinite(Number(estimatedHours)) || Number(estimatedHours) <= 0 || Number(estimatedHours) > 1000)) {
      return jsonError("Invalid estimated hours.", 400);
    }
    if (priority && !["Low", "Medium", "High", "Critical"].includes(priority)) {
      return jsonError("Invalid task priority.", 400);
    }

    return await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return ctx.response;

      if (!(await isEmployeeInBenchScope(client, employeeId))) {
        return jsonError("Employee is outside your authorized bench scope.", 403);
      }

      const duplicate = await client.query(
        `SELECT id FROM public.bench_tasks
         WHERE employee_id = $1 AND lower(title) = lower($2)
           AND status NOT IN ('Completed','Cancelled')
         LIMIT 1`,
        [employeeId, title.trim()]
      );
      if (duplicate.rows.length) return jsonError("An active task with this title already exists.", 409);

      const employee = await client.query(
        `SELECT user_id FROM public.employees WHERE id = $1`,
        [employeeId]
      );
      const inserted = await client.query(
        `INSERT INTO public.bench_tasks
          (employee_id, assigned_by, title, task_type, skill, description,
           priority, due_date, estimated_hours, acceptance_criteria, status, progress_pct)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Assigned',0)
         RETURNING *`,
        [
          employeeId, ctx.manager.id, title.trim(), taskType ?? null, skill ?? null,
          description ?? null, priority || "Medium", dueDate || null,
          estimatedHours ?? null, acceptanceCriteria ?? null,
        ]
      );
      const task = inserted.rows[0];

      await client.query(
        `INSERT INTO public.bench_task_history
          (task_id, actor_id, previous_status, new_status, comment)
         VALUES ($1,$2,NULL,'Assigned','Task created')`,
        [task.id, actorId]
      );

      await recordBenchAudit(client, {
        actorUserId: actorId,
        actorEmployeeId: ctx.manager.id,
        action: "CREATE_BENCH_TASK",
        entityType: "bench_tasks",
        entityId: task.id,
        relatedEmployeeId: employeeId,
        newValue: task,
      });

      if (employee.rows[0]?.user_id) {
        await sendBenchNotification(client, {
          userId: employee.rows[0].user_id,
          title: "New bench task assigned",
          message: `You have been assigned: ${task.title}`,
          type: "bench_manager",
        });
      }

      return NextResponse.json({ success: true, task }, { status: 201 });
    });
  } catch (error) {
    console.error("POST /api/bench-manager/tasks:", error);
    return jsonError("Failed to create bench task.", 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const token = (await cookies()).get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const body = await request.json();
    const { taskId, status, reviewerFeedback, assessmentScore } = body as {
      taskId?: string;
      status?: string;
      reviewerFeedback?: string;
      assessmentScore?: number;
    };

    if (!taskId || !["Completed", "Rework"].includes(status || "")) {
      return jsonError("taskId and a valid review status (Completed or Rework) are required.", 400);
    }
    if (!reviewerFeedback || !reviewerFeedback.trim()) {
      return jsonError("Reviewer feedback is required.", 400);
    }
    if (assessmentScore != null &&
        (!Number.isFinite(Number(assessmentScore)) || Number(assessmentScore) < 0 || Number(assessmentScore) > 100)) {
      return jsonError("Assessment score must be between 0 and 100.", 400);
    }

    return await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return ctx.response;

      const taskResult = await client.query(
        `SELECT * FROM public.bench_tasks WHERE id = $1 FOR UPDATE`,
        [taskId]
      );
      const task = taskResult.rows[0];
      if (!task) return jsonError("Task not found.", 404);

      if (!(await isEmployeeInBenchScope(client, task.employee_id))) {
        return jsonError("Employee is outside your authorized bench scope.", 403);
      }
      if (task.status !== "Submitted for Review") {
        return jsonError("Only tasks submitted for review can be assessed.", 409);
      }

      const updated = await client.query(
        `UPDATE public.bench_tasks SET
           status = $2, reviewer_feedback = $3, assessment_score = $4,
           reviewed_by = $5, reviewed_at = NOW(), updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [taskId, status, reviewerFeedback.trim(), assessmentScore ?? null, ctx.manager.id]
      );

      await client.query(
        `INSERT INTO public.bench_task_history
          (task_id, actor_id, previous_status, new_status, comment)
         VALUES ($1,$2,$3,$4,$5)`,
        [taskId, actorId, task.status, status, reviewerFeedback.trim()]
      );

      await recordBenchAudit(client, {
        actorUserId: actorId,
        actorEmployeeId: ctx.manager.id,
        action: "REVIEW_BENCH_TASK",
        entityType: "bench_tasks",
        entityId: taskId,
        relatedEmployeeId: task.employee_id,
        previousValue: task,
        newValue: updated.rows[0],
      });

      const employee = await client.query(
        `SELECT user_id FROM public.employees WHERE id = $1`,
        [task.employee_id]
      );
      if (employee.rows[0]?.user_id) {
        await sendBenchNotification(client, {
          userId: employee.rows[0].user_id,
          title: status === "Completed" ? "Bench task completed" : "Bench task needs rework",
          message: reviewerFeedback.trim(),
          type: "bench_manager",
        });
      }

      return NextResponse.json({ success: true, task: updated.rows[0] });
    });
  } catch (error) {
    console.error("PATCH /api/bench-manager/tasks:", error);
    return jsonError("Failed to review bench task.", 500);
  }
}
