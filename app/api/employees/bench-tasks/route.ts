import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ALLOWED_STATUSES = [
  "Assigned",
  "In Progress",
  "Blocked",
  "Submitted for Review",
] as const;

function response(message: string, status = 400) {
  return NextResponse.json({ success: false, message }, { status });
}

async function getToken(request: NextRequest) {
  const token = request.cookies.get("hrms_access_token")?.value;
  if (!token || !(await verifyCognitoAccessToken(token))) return null;
  return token;
}

export async function GET(request: NextRequest) {
  try {
    const token = await getToken(request);
    if (!token) return response("Unauthorized", 401);

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const employeeResult = await client.query(
        `SELECT id, reporting_manager_id, is_reporting_manager,
                is_manager, is_bench_manager
           FROM public.employees
          WHERE user_id = $1
          LIMIT 1`,
        [actorId]
      );
      const employee = employeeResult.rows[0];

      if (!employee) return { status: 404, body: { success: false, message: "Employee not found" } };

      const isBenchEmployee =
        !employee.reporting_manager_id &&
        !employee.is_reporting_manager &&
        !employee.is_manager &&
        !employee.is_bench_manager;

      if (!isBenchEmployee) {
        return { status: 200, body: { success: true, tasks: [], isBenchEmployee: false } };
      }

      const tasksResult = await client.query(
        `SELECT * FROM public.bench_tasks
          WHERE employee_id = $1
          ORDER BY created_at DESC`,
        [employee.id]
      );

      const seen = new Set<string>();
      const tasks = tasksResult.rows.filter((task: any) => {
        const key = String(task.title || "").trim().toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      return { status: 200, body: { success: true, tasks, isBenchEmployee: true } };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("GET bench tasks failed:", error);
    return response("Failed to load tasks", 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const token = await getToken(request);
    if (!token) return response("Unauthorized", 401);

    let body: Record<string, unknown>;
    try {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return response("Invalid request body");
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return response("Invalid request body");
    }

    const taskId = typeof body.taskId === "string" ? body.taskId.trim() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(taskId)) {
      return response("Valid taskId is required");
    }

    const status = body.status;
    if (status !== undefined && !ALLOWED_STATUSES.includes(status as any)) {
      return response("Invalid status for employee update");
    }

    if (
      body.progressPct !== undefined &&
      (typeof body.progressPct !== "number" ||
        !Number.isFinite(body.progressPct) ||
        body.progressPct < 0 ||
        body.progressPct > 100)
    ) {
      return response("Progress must be between 0 and 100");
    }

    for (const field of ["evidenceUrl", "evidenceNotes", "blockerNotes"] as const) {
      if (body[field] !== undefined && body[field] !== null &&
          (typeof body[field] !== "string" || body[field].length > 5000)) {
        return response(`${field} must be text up to 5000 characters`);
      }
    }

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const employeeResult = await client.query(
        `SELECT id, first_name, last_name
           FROM public.employees
          WHERE user_id = $1
          LIMIT 1`,
        [actorId]
      );
      const employee = employeeResult.rows[0];

      if (!employee) return { status: 404, body: { success: false, message: "Employee not found" } };

      const taskResult = await client.query(
        `SELECT * FROM public.bench_tasks
          WHERE id = $1 AND employee_id = $2
          FOR UPDATE`,
        [taskId, employee.id]
      );
      const existing = taskResult.rows[0];

      if (!existing) return { status: 404, body: { success: false, message: "Task not found" } };

      const updates: string[] = ["updated_at = NOW()"];
      const values: unknown[] = [];
      const set = (column: string, value: unknown) => {
        values.push(value);
        updates.push(`${column} = $${values.length}`);
      };

      if (status !== undefined) set("status", status);
      if (body.progressPct !== undefined) set("progress_pct", Math.round(body.progressPct as number));
      if (body.evidenceUrl !== undefined) set("evidence_url", body.evidenceUrl || null);
      if (body.evidenceNotes !== undefined) set("evidence_notes", body.evidenceNotes || null);
      if (body.blockerNotes !== undefined) set("blocker_notes", body.blockerNotes || null);

      values.push(taskId, employee.id);
      const updatedResult = await client.query(
        `UPDATE public.bench_tasks
            SET ${updates.join(", ")}
          WHERE id = $${values.length - 1}
            AND employee_id = $${values.length}
          RETURNING *`,
        values
      );
      const updated = updatedResult.rows[0];

      if (status !== undefined && status !== existing.status) {
        await client.query(
          `INSERT INTO public.bench_task_history
             (task_id, actor_id, previous_status, new_status, comment)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            taskId,
            actorId,
            existing.status,
            status,
            body.evidenceNotes || body.blockerNotes || null,
          ]
        );

        if (["In Progress", "Submitted for Review", "Blocked"].includes(status as string)) {
          const managerResult = await client.query(
            `SELECT user_id FROM public.employees WHERE id = $1 LIMIT 1`,
            [existing.assigned_by]
          );
          const managerUserId = managerResult.rows[0]?.user_id;

          if (managerUserId) {
            const employeeName =
              `${employee.first_name || ""} ${employee.last_name || ""}`.trim() || "Employee";
            const title =
              status === "Blocked" ? "Bench Task Blocked" :
              status === "Submitted for Review" ? "Task Submitted for Review" :
              "Task Started (In Progress)";

            await client.query(
              `INSERT INTO public.notifications
                 (recipient_user_id, title, message, type, is_read, created_at)
               VALUES ($1, $2, $3, 'bench_task', false, NOW())`,
              [managerUserId, title, `${employeeName} marked "${existing.title}" as ${status}.`]
            );
          }
        }
      }

      return { status: 200, body: { success: true, task: updated } };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("PATCH bench tasks failed:", error);
    return response("Failed to update task", 500);
  }
}
