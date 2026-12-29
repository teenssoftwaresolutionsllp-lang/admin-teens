import { NextRequest, NextResponse } from "next/server";
import {
  getBenchManagerContext,
  isEmployeeInBenchScope,
  jsonError,
} from "@/lib/bench-manager";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await getBenchManagerContext();
    if ("response" in ctx) return ctx.response;
    const { admin } = ctx;

    const { id } = await context.params;
    const inScope = await isEmployeeInBenchScope(admin, id);
    if (!inScope) {
      return jsonError("Employee is outside your authorized bench scope.", 403);
    }

    const [
      empRes,
      assignmentsRes,
      skillsRes,
      attendanceRes,
      timesheetsRes,
      tasksRes,
      readinessRes,
      leavesRes,
      nominationsRes,
      allocationsRes,
      reviewsRes,
    ] = await Promise.all([
      admin
        .from("employees")
        .select("*")
        .eq("id", id)
        .single(),
      admin
        .from("bench_assignments")
        .select("*")
        .eq("employee_id", id)
        .order("start_date", { ascending: false }),
      admin
        .from("bench_skill_profiles")
        .select("*")
        .eq("employee_id", id)
        .order("is_primary", { ascending: false }),
      admin
        .from("attendance_logs")
        .select("id, attendance_date, check_in_time, check_out_time, status, total_hours")
        .eq("employee_id", id)
        .order("attendance_date", { ascending: false })
        .limit(30),
      admin
        .from("timesheets")
        .select("id, date, project_name, task_description, hours, status")
        .eq("employee_id", id)
        .order("date", { ascending: false })
        .limit(30),
      admin
        .from("bench_tasks")
        .select("*")
        .eq("employee_id", id)
        .order("created_at", { ascending: false }),
      admin
        .from("bench_readiness_history")
        .select("*")
        .eq("employee_id", id)
        .order("created_at", { ascending: false }),
      // Exclude sensitive private leave reasons
      admin
        .from("leave_requests")
        .select("id, start_date, end_date, total_days, status, created_at")
        .eq("employee_id", id)
        .order("created_at", { ascending: false })
        .limit(20),
      admin
        .from("resource_nominations")
        .select(
          "id, request_id, readiness_snapshot, allocation_pct_proposed, pm_decision, hr_approval_status, created_at, resource_requests(project_name, required_role, status)"
        )
        .eq("employee_id", id)
        .order("created_at", { ascending: false }),
      admin
        .from("allocation_history")
        .select("*")
        .eq("employee_id", id)
        .order("start_date", { ascending: false }),
      admin
        .from("bench_reviews")
        .select("*")
        .eq("employee_id", id)
        .order("created_at", { ascending: false }),
    ]);

    if (empRes.error || !empRes.data) {
      return jsonError("Employee not found.", 404);
    }

    return NextResponse.json({
      success: true,
      employee: empRes.data,
      assignments: assignmentsRes.data || [],
      skills: skillsRes.data || [],
      attendanceHistory: attendanceRes.data || [],
      timesheetHistory: timesheetsRes.data || [],
      tasks: tasksRes.data || [],
      readinessHistory: readinessRes.data || [],
      leaveHistory: leavesRes.data || [],
      proposalHistory: nominationsRes.data || [],
      allocationHistory: allocationsRes.data || [],
      reviews: reviewsRes.data || [],
    });
  } catch (err) {
    console.error("GET /api/bench-manager/employees/[id] error:", err);
    return jsonError("Failed to load employee profile.", 500);
  }
}
