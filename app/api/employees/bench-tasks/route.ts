import { NextRequest, NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import { sendBenchNotification } from "@/lib/bench-manager";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    const admin = await createAdminClient();
    let { data: emp } = await admin
      .from("employees")
      .select("id, reporting_manager_id, is_reporting_manager, is_manager, is_bench_manager")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!emp && user.email) {
      const { data: byEmail } = await admin
        .from("employees")
        .select("id, reporting_manager_id, is_reporting_manager, is_manager, is_bench_manager")
        .eq("email", user.email)
        .maybeSingle();
      emp = byEmail;
    }

    if (!emp) {
      return NextResponse.json({ success: false, message: "Employee not found" }, { status: 404 });
    }

    const isBenchEmployee =
      !emp.reporting_manager_id &&
      !emp.is_reporting_manager &&
      !emp.is_manager &&
      !emp.is_bench_manager;

    if (!isBenchEmployee) {
      return NextResponse.json({ success: true, tasks: [], isBenchEmployee: false });
    }

    const { data: tasks, error } = await admin
      .from("bench_tasks")
      .select("*")
      .eq("employee_id", emp.id)
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    }

    const seenTitles = new Set<string>();
    const uniqueTasks = (tasks || []).filter((t) => {
      const key = String(t.title || "").trim().toLowerCase();
      if (seenTitles.has(key)) return false;
      seenTitles.add(key);
      return true;
    });

    return NextResponse.json({ success: true, tasks: uniqueTasks });
  } catch (err) {
    console.error("GET /api/employees/bench-tasks error:", err);
    return NextResponse.json({ success: false, message: "Failed to load tasks" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    const admin = await createAdminClient();
    const { data: emp } = await admin
      .from("employees")
      .select("id, first_name, last_name")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!emp) {
      return NextResponse.json({ success: false, message: "Employee not found" }, { status: 404 });
    }

    const body = await req.json();
    const { taskId, status, progressPct, evidenceUrl, evidenceNotes, blockerNotes } = body;

    if (!taskId) {
      return NextResponse.json({ success: false, message: "taskId is required" }, { status: 400 });
    }

    const allowedStatuses = ["Assigned", "In Progress", "Blocked", "Submitted for Review"];
    if (status && !allowedStatuses.includes(status)) {
      return NextResponse.json(
        { success: false, message: "Invalid status for employee update" },
        { status: 400 }
      );
    }

    const { data: existing } = await admin
      .from("bench_tasks")
      .select("*")
      .eq("id", taskId)
      .eq("employee_id", emp.id)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ success: false, message: "Task not found" }, { status: 404 });
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (status) updates.status = status;
    if (progressPct !== undefined) {
      updates.progress_pct = Math.max(0, Math.min(100, Number(progressPct) || 0));
    }
    if (evidenceUrl !== undefined) updates.evidence_url = evidenceUrl || null;
    if (evidenceNotes !== undefined) updates.evidence_notes = evidenceNotes || null;
    if (blockerNotes !== undefined) updates.blocker_notes = blockerNotes || null;

    const { data: updated, error } = await admin
      .from("bench_tasks")
      .update(updates)
      .eq("id", taskId)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    }

    if (status && status !== existing.status) {
      await admin.from("bench_task_history").insert({
        task_id: taskId,
        actor_id: user.id,
        previous_status: existing.status,
        new_status: status,
        comment: evidenceNotes || blockerNotes || null,
      });
    }

    if (
      status === "In Progress" ||
      status === "Submitted for Review" ||
      status === "Blocked"
    ) {
      const { data: mgr } = await admin
        .from("employees")
        .select("user_id")
        .eq("id", existing.assigned_by)
        .maybeSingle();

      if (mgr?.user_id) {
        const empName = `${emp.first_name ?? ""} ${emp.last_name ?? ""}`.trim() || "Employee";
        await sendBenchNotification(admin, {
          userId: mgr.user_id,
          title:
            status === "Blocked"
              ? "Bench Task Blocked"
              : status === "Submitted for Review"
                ? "Task Submitted for Review"
                : "Task Started (In Progress)",
          message: `${empName} marked "${existing.title}" as ${status}.`,
          type: "bench_task",
        });
      }
    }

    return NextResponse.json({ success: true, task: updated });
  } catch (err) {
    console.error("PATCH /api/employees/bench-tasks error:", err);
    return NextResponse.json({ success: false, message: "Failed to update task" }, { status: 500 });
  }
}
