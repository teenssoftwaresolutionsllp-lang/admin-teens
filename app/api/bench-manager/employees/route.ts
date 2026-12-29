import { NextRequest, NextResponse } from "next/server";
import {
  getBenchManagerContext,
  getAuthorizedBenchEmployees,
  isEmployeeInBenchScope,
  recordBenchAudit,
  jsonError,
} from "@/lib/bench-manager";

export const dynamic = "force-dynamic";

function getIndiaDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await getBenchManagerContext();
    if ("response" in ctx) return ctx.response;
    const { admin } = ctx;

    const employees = await getAuthorizedBenchEmployees(admin);
    const empIds = employees.map((e) => e.id);
    const today = req.nextUrl.searchParams.get("date") || getIndiaDate();

    const [assignmentsRes, skillsRes, attendanceRes, tasksRes, leavesRes, reviewsRes] =
      empIds.length > 0
        ? await Promise.all([
            admin
              .from("bench_assignments")
              .select("*")
              .in("employee_id", empIds)
              .eq("is_current", true),
            admin
              .from("bench_skill_profiles")
              .select("employee_id, skill_name, is_primary, proficiency_level, experience_years")
              .in("employee_id", empIds),
            admin
              .from("attendance_logs")
              .select("employee_id, check_in_time, check_out_time, status")
              .in("employee_id", empIds)
              .eq("attendance_date", today),
            admin
              .from("bench_tasks")
              .select("employee_id, status, progress_pct")
              .in("employee_id", empIds)
              .neq("status", "Cancelled"),
            admin
              .from("leave_requests")
              .select("employee_id, status")
              .in("employee_id", empIds)
              .lte("start_date", today)
              .gte("end_date", today),
            admin
              .from("bench_reviews")
              .select("employee_id, readiness_decision, created_at")
              .in("employee_id", empIds)
              .order("created_at", { ascending: false }),
          ])
        : [
            { data: [] },
            { data: [] },
            { data: [] },
            { data: [] },
            { data: [] },
            { data: [] },
          ];

    const assignmentMap = new Map(
      (assignmentsRes.data || []).map((a) => [a.employee_id, a])
    );
    const reviewMap = new Map<string, string>();
    for (const r of reviewsRes.data || []) {
      if (!reviewMap.has(r.employee_id)) {
        reviewMap.set(r.employee_id, r.readiness_decision);
      }
    }

    const skillsMap = new Map<string, typeof skillsRes.data>();
    for (const s of skillsRes.data || []) {
      const list = skillsMap.get(s.employee_id) || [];
      list.push(s);
      skillsMap.set(s.employee_id, list);
    }

    const attendanceMap = new Map(
      (attendanceRes.data || []).map((a) => [a.employee_id, a])
    );

    const leaveSet = new Set(
      (leavesRes.data || [])
        .filter((l) => String(l.status || "").toLowerCase() === "approved")
        .map((l) => l.employee_id)
    );

    const taskStatsMap = new Map<
      string,
      { total: number; completed: number; avgProgress: number }
    >();
    const tasksByEmp = new Map<string, { status: string; progress_pct: number }[]>();
    for (const t of tasksRes.data || []) {
      const list = tasksByEmp.get(t.employee_id) || [];
      list.push(t);
      tasksByEmp.set(t.employee_id, list);
    }
    for (const [eid, list] of tasksByEmp.entries()) {
      const completed = list.filter((t) => t.status === "Completed").length;
      const avgProgress =
        list.length > 0
          ? Math.round(
              list.reduce((sum, t) => sum + (Number(t.progress_pct) || 0), 0) /
                list.length
            )
          : 0;
      taskStatsMap.set(eid, { total: list.length, completed, avgProgress });
    }

    const roster = employees.map((emp) => {
      const assignment = assignmentMap.get(emp.id);
      const skills = skillsMap.get(emp.id) || [];
      const primarySkills = skills
        .filter((s) => s.is_primary)
        .map((s) => s.skill_name);
      const secondarySkills = skills
        .filter((s) => !s.is_primary)
        .map((s) => s.skill_name);
      const maxExp = skills.reduce(
        (m, s) => Math.max(m, Number(s.experience_years) || 0),
        0
      );

      const att = attendanceMap.get(emp.id);
      let attendanceStatus = "Absent";
      if (leaveSet.has(emp.id)) {
        attendanceStatus = "Approved Leave";
      } else if (att) {
        if (att.check_in_time && att.check_out_time) attendanceStatus = "Present";
        else if (att.check_in_time && !att.check_out_time) attendanceStatus = "Missing Logout";
        else if (!att.check_in_time && att.check_out_time) attendanceStatus = "Missing Login";
        else attendanceStatus = att.status || "Absent";
      }

      const taskStats = taskStatsMap.get(emp.id) || {
        total: 0,
        completed: 0,
        avgProgress: 0,
      };

      const allocationPct = Number(assignment?.allocation_pct ?? 0);
      const allocationStatus =
        allocationPct >= 100
          ? "Fully Allocated"
          : allocationPct > 0
            ? `Partially Allocated (${allocationPct}%)`
            : "Unallocated";

      return {
        id: emp.id,
        employee_id: emp.employee_id,
        name: `${emp.first_name ?? ""} ${emp.last_name ?? ""}`.trim() || "Employee",
        designation: emp.designation || "-",
        department: emp.department || "-",
        location: emp.location || "-",
        experience_years: maxExp,
        primary_skills: primarySkills,
        secondary_skills: secondarySkills,
        bench_start_date: assignment?.start_date || emp.joining_date || null,
        expected_availability_date: assignment?.expected_availability_date || null,
        bench_status:
          assignment?.bench_status ||
          (leaveSet.has(emp.id)
            ? "On Leave"
            : String(emp.joining_date || "").slice(0, 10) === today
              ? "Training"
              : "Available"),
        readiness_status: reviewMap.get(emp.id) || "Under Evaluation",
        has_review: reviewMap.has(emp.id),
        allocation_pct: allocationPct,
        allocation_status: allocationStatus,
        attendance_status: attendanceStatus,
        task_progress: taskStats,
      };
    });

    return NextResponse.json({ success: true, employees: roster, date: today });
  } catch (err) {
    console.error("GET /api/bench-manager/employees error:", err);
    return jsonError(
      err instanceof Error ? err.message : "Failed to load bench employees.",
      500
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await getBenchManagerContext();
    if ("response" in ctx) return ctx.response;
    const { admin, userId, manager } = ctx;

    const body = await req.json();
    const {
      employeeId,
      benchStatus,
      readinessStatus,
      expectedAvailabilityDate,
      notes,
    } = body as {
      employeeId?: string;
      benchStatus?: string;
      readinessStatus?: string;
      expectedAvailabilityDate?: string | null;
      notes?: string;
    };

    if (!employeeId) {
      return jsonError("employeeId is required.", 400);
    }

    const inScope = await isEmployeeInBenchScope(admin, employeeId);
    if (!inScope) {
      return jsonError("Employee is outside your authorized bench scope.", 403);
    }

    // Bench Manager cannot unilaterally set Allocated or Released from Bench without approval workflow
    const allowedStatuses = [
      "Available",
      "Training",
      "Under Evaluation",
      "Proposed",
      "On Leave",
    ];
    if (benchStatus && !allowedStatuses.includes(benchStatus)) {
      return jsonError(
        "Bench Manager can only set status to Available, Training, Under Evaluation, Proposed, or On Leave. Allocation requires the approved allocation workflow.",
        403
      );
    }

    const { data: current } = await admin
      .from("bench_assignments")
      .select("*")
      .eq("employee_id", employeeId)
      .eq("is_current", true)
      .maybeSingle();

    if (current) {
      const updates: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };
      if (benchStatus) updates.bench_status = benchStatus;
      if (readinessStatus) updates.readiness_status = readinessStatus;
      if (expectedAvailabilityDate !== undefined) {
        updates.expected_availability_date = expectedAvailabilityDate || null;
      }
      if (notes !== undefined) updates.notes = notes;

      const { data: updated, error } = await admin
        .from("bench_assignments")
        .update(updates)
        .eq("id", current.id)
        .select("*")
        .single();

      if (error) {
        return jsonError(error.message, 500);
      }

      await recordBenchAudit(admin, {
        actorUserId: userId,
        actorEmployeeId: manager.id,
        action: "UPDATE_BENCH_LIFECYCLE",
        entityType: "bench_assignments",
        entityId: current.id,
        relatedEmployeeId: employeeId,
        previousValue: current,
        newValue: updated,
      });

      return NextResponse.json({ success: true, assignment: updated });
    } else {
      const { data: created, error } = await admin
        .from("bench_assignments")
        .insert({
          employee_id: employeeId,
          bench_manager_id: manager.id,
          bench_status: benchStatus || "Training",
          readiness_status: readinessStatus || "Under Evaluation",
          expected_availability_date: expectedAvailabilityDate || null,
          notes: notes || null,
          is_current: true,
          created_by: userId,
        })
        .select("*")
        .single();

      if (error) {
        return jsonError(error.message, 500);
      }

      await recordBenchAudit(admin, {
        actorUserId: userId,
        actorEmployeeId: manager.id,
        action: "CREATE_BENCH_ASSIGNMENT",
        entityType: "bench_assignments",
        entityId: created.id,
        relatedEmployeeId: employeeId,
        newValue: created,
      });

      return NextResponse.json({ success: true, assignment: created });
    }
  } catch (err) {
    console.error("PATCH /api/bench-manager/employees error:", err);
    return jsonError("Failed to update bench assignment.", 500);
  }
}
