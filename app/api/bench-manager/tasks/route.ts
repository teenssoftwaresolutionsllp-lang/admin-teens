import { NextRequest, NextResponse } from "next/server";
import {
  getBenchManagerContext,
  getAuthorizedBenchEmployees,
  isEmployeeInBenchScope,
  recordBenchAudit,
  sendBenchNotification,
  jsonError,
} from "@/lib/bench-manager";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await getBenchManagerContext();
    if ("response" in ctx) return ctx.response;
    const { admin } = ctx;

    const employees = await getAuthorizedBenchEmployees(admin);
    const empIds = employees.map((e) => e.id);
    const statusFilter = req.nextUrl.searchParams.get("status");

    let query =
      empIds.length > 0
        ? admin
            .from("bench_tasks")
            .select("*")
            .in("employee_id", empIds)
            .order("created_at", { ascending: false })
        : null;

    if (query && statusFilter && statusFilter !== "all") {
      query = query.eq("status", statusFilter);
    }

    const { data: tasks, error } = query
      ? await query
      : { data: [], error: null };

    if (error) return jsonError(error.message, 500);

    const empMap = new Map(
      employees.map((e) => [
        e.id,
        `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() || "Employee",
      ])
    );

    const seen = new Set<string>();
    const uniqueTasks = (tasks || []).filter((t) => {
      const key = `${t.employee_id}:${String(t.title || "").trim().toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const enriched = uniqueTasks.map((t) => ({
      ...t,
      employee_name: empMap.get(t.employee_id) || "Employee",
    }));

    return NextResponse.json({
      success: true,
      tasks: enriched,
      employees: employees.map((e) => ({
        id: e.id,
        name: `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() || "Employee",
        employee_id: e.employee_id,
      })),
    });
  } catch (err) {
    console.error("GET /api/bench-manager/tasks error:", err);
    return jsonError("Failed to load tasks.", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await getBenchManagerContext();
    if ("response" in ctx) return ctx.response;
    const { admin, userId, manager } = ctx;

    const body = await req.json();
    const {
      employeeId,
      title,
      taskType,
      skill,
      description,
      priority,
      dueDate,
      estimatedHours,
      acceptanceCriteria,
    } = body;

    if (!employeeId || !title) {
      return jsonError("employeeId and title are required.", 400);
    }

    const inScope = await isEmployeeInBenchScope(admin, employeeId);
    if (!inScope) {
      return jsonError("Employee is outside your authorized bench scope.", 403);
    }

    const normalizedTitle = String(title).trim();
    const { data: duplicate } = await admin
      .from("bench_tasks")
      .select("id")
      .eq("employee_id", employeeId)
      .ilike("title", normalizedTitle)
      .not("status", "in", '("Completed","Cancelled")')
      .maybeSingle();

    if (duplicate) {
      return jsonError(
        `An active task titled "${normalizedTitle}" is already assigned to this employee.`,
        409
      );
    }

    const { data: created, error } = await admin
      .from("bench_tasks")
      .insert({
        employee_id: employeeId,
        assigned_by: manager.id,
        title,
        task_type: taskType || "Technical Task",
        skill: skill || null,
        description: description || null,
        priority: priority || "Medium",
        due_date: dueDate || null,
        estimated_hours: estimatedHours ? Number(estimatedHours) : null,
        acceptance_criteria: acceptanceCriteria || null,
        status: "Assigned",
        progress_pct: 0,
      })
      .select("*")
      .single();

    if (error) return jsonError(error.message, 500);

    await admin.from("bench_task_history").insert({
      task_id: created.id,
      actor_id: userId,
      previous_status: null,
      new_status: "Assigned",
      comment: "Task assigned by Bench Manager",
    });

    await recordBenchAudit(admin, {
      actorUserId: userId,
      actorEmployeeId: manager.id,
      action: "ASSIGN_BENCH_TASK",
      entityType: "bench_tasks",
      entityId: created.id,
      relatedEmployeeId: employeeId,
      newValue: created,
    });

    const { data: emp } = await admin
      .from("employees")
      .select("user_id")
      .eq("id", employeeId)
      .maybeSingle();

    if (emp?.user_id) {
      await sendBenchNotification(admin, {
        userId: emp.user_id,
        title: "New Technical Task Assigned",
        message: `You have been assigned: ${title}`,
        link: "/workspace",
      });
    }

    return NextResponse.json({ success: true, task: created });
  } catch (err) {
    console.error("POST /api/bench-manager/tasks error:", err);
    return jsonError("Failed to create task.", 500);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await getBenchManagerContext();
    if ("response" in ctx) return ctx.response;
    const { admin, userId, manager } = ctx;

    const body = await req.json();
    const { taskId, status, reviewerFeedback, assessmentScore } = body;

    if (!taskId || !status) {
      return jsonError("taskId and status are required.", 400);
    }

    const { data: existing, error: fetchErr } = await admin
      .from("bench_tasks")
      .select("*")
      .eq("id", taskId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return jsonError("Task not found.", 404);
    }

    const inScope = await isEmployeeInBenchScope(admin, existing.employee_id);
    if (!inScope) {
      return jsonError("Employee is outside your authorized bench scope.", 403);
    }

    if (
      ["Completed", "Rework"].includes(status) &&
      existing.status !== "Submitted for Review"
    ) {
      return jsonError(
        `Task must be "Submitted for Review" before it can be marked as ${status}.`,
        409
      );
    }

    const updates: Record<string, unknown> = {
      status,
      updated_at: new Date().toISOString(),
    };
    if (status === "Completed") updates.progress_pct = 100;
    if (reviewerFeedback !== undefined) updates.reviewer_feedback = reviewerFeedback;
    if (assessmentScore !== undefined && assessmentScore !== "") {
      updates.assessment_score = Number(assessmentScore);
    }
    if (["Completed", "Rework"].includes(status)) {
      updates.reviewed_by = manager.id;
      updates.reviewed_at = new Date().toISOString();
    }

    const { data: updated, error } = await admin
      .from("bench_tasks")
      .update(updates)
      .eq("id", taskId)
      .select("*")
      .single();

    if (error) return jsonError(error.message, 500);

    await admin.from("bench_task_history").insert({
      task_id: taskId,
      actor_id: userId,
      previous_status: existing.status,
      new_status: status,
      comment: reviewerFeedback || null,
    });

    await recordBenchAudit(admin, {
      actorUserId: userId,
      actorEmployeeId: manager.id,
      action: "REVIEW_BENCH_TASK",
      entityType: "bench_tasks",
      entityId: taskId,
      relatedEmployeeId: existing.employee_id,
      previousValue: { status: existing.status },
      newValue: { status, reviewerFeedback, assessmentScore },
    });

    if (["Completed", "Rework"].includes(status)) {
      const { data: emp } = await admin
        .from("employees")
        .select("user_id")
        .eq("id", existing.employee_id)
        .maybeSingle();

      if (emp?.user_id) {
        await sendBenchNotification(admin, {
          userId: emp.user_id,
          title:
            status === "Completed"
              ? "Technical Task Approved"
              : "Technical Task Returned for Rework",
          message:
            status === "Completed"
              ? `Your task "${existing.title}" has been approved as Completed.`
              : `Your task "${existing.title}" was returned for rework. Feedback: ${reviewerFeedback || "Please revise."}`,
          type: "bench_task",
        });
      }
    }

    return NextResponse.json({ success: true, task: updated });
  } catch (err) {
    console.error("PATCH /api/bench-manager/tasks error:", err);
    return jsonError("Failed to update task.", 500);
  }
}
