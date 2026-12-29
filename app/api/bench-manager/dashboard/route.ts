import { NextRequest, NextResponse } from "next/server";
import {
  getBenchManagerContext,
  getAuthorizedBenchEmployees,
  jsonError,
} from "@/lib/bench-manager";

export const dynamic = "force-dynamic";

function getIndiaDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await getBenchManagerContext();
    if ("response" in ctx) return ctx.response;
    const { admin } = ctx;

    const today = getIndiaDate(0);
    const range = req.nextUrl.searchParams.get("range") || "today";
    let fromDate = req.nextUrl.searchParams.get("from") || today;
    let toDate = req.nextUrl.searchParams.get("to") || today;

    if (range === "today") {
      fromDate = today;
      toDate = today;
    } else if (range === "week") {
      fromDate = getIndiaDate(-6);
      toDate = today;
    } else if (range === "month") {
      fromDate = `${today.slice(0, 7)}-01`;
      toDate = today;
    }

    const employees = await getAuthorizedBenchEmployees(admin);
    const empIds = employees.map((e) => e.id);
    const empNameMap = new Map(
      employees.map((e) => [
        e.id,
        `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() || "Employee",
      ])
    );

    const [
      assignmentsRes,
      attendanceRes,
      leavesRes,
      wfhRes,
      tasksRes,
      requestsRes,
      nominationsRes,
      auditRes,
      reviewsRes,
    ] = await Promise.all([
      empIds.length > 0
        ? admin
            .from("bench_assignments")
            .select("employee_id, bench_status, readiness_status, start_date")
            .in("employee_id", empIds)
            .eq("is_current", true)
        : Promise.resolve({ data: [] }),
      empIds.length > 0
        ? admin
            .from("attendance_logs")
            .select("employee_id, attendance_date, check_in_time, check_out_time, status")
            .in("employee_id", empIds)
            .gte("attendance_date", fromDate)
            .lte("attendance_date", toDate)
        : Promise.resolve({ data: [] }),
      empIds.length > 0
        ? admin
            .from("leave_requests")
            .select("id, employee_id, status, manager_reviewed_at, start_date, end_date")
            .in("employee_id", empIds)
        : Promise.resolve({ data: [] }),
      empIds.length > 0
        ? admin
            .from("wfh_requests")
            .select("id, employee_id, status, request_date")
            .in("employee_id", empIds)
        : Promise.resolve({ data: [] }),
      empIds.length > 0
        ? admin
            .from("bench_tasks")
            .select("id, employee_id, title, task_type, priority, status, due_date, updated_at")
            .in("employee_id", empIds)
            .order("updated_at", { ascending: false })
        : Promise.resolve({ data: [] }),
      admin
        .from("resource_requests")
        .select("id, project_name, required_role, required_skills, resource_count, expected_start_date, priority, status, created_at")
        .order("created_at", { ascending: false }),
      admin.from("resource_nominations").select("id, pm_decision, hr_approval_status"),
      admin
        .from("bench_audit_logs")
        .select("id, action, entity_type, entity_id, related_employee_id, created_at")
        .order("created_at", { ascending: false })
        .limit(8),
      empIds.length > 0
        ? admin
            .from("bench_reviews")
            .select("employee_id, readiness_decision, created_at")
            .in("employee_id", empIds)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [] }),
    ]);

    const assignmentMap = new Map(
      (assignmentsRes.data || []).map((a) => [a.employee_id, a])
    );

    const approvedLeaveToday = new Set(
      (leavesRes.data || [])
        .filter(
          (l) =>
            String(l.status || "").toLowerCase() === "approved" &&
            l.start_date <= today &&
            l.end_date >= today
        )
        .map((l) => l.employee_id)
    );

    // 1. Employee & Readiness Distribution (exclude Released from Bench from current total)
    let total = 0;
    let available = 0;
    let training = 0;
    let underEvaluation = 0;
    let proposed = 0;
    let allocated = 0;
    let onLeave = 0;
    let released = 0;

    let ready = 0;
    let needsTraining = 0;
    let readinessEval = 0;
    const unreviewedEmployees: string[] = [];

    const aging = {
      "0-15": 0,
      "16-30": 0,
      "31-60": 0,
      "61-90": 0,
      "90+": 0,
    };

    const reviewMap = new Map<string, string>();
    for (const r of reviewsRes.data || []) {
      if (!reviewMap.has(r.employee_id)) {
        reviewMap.set(r.employee_id, r.readiness_decision);
      }
    }

    const todayMs = Date.now();
    for (const emp of employees) {
      const a = assignmentMap.get(emp.id);
      const bStatus =
        a?.bench_status || (approvedLeaveToday.has(emp.id) ? "On Leave" : "Available");

      if (bStatus === "Released from Bench") {
        released++;
        continue;
      }

      total++;
      if (bStatus === "Available") available++;
      else if (bStatus === "Training") training++;
      else if (bStatus === "Under Evaluation") underEvaluation++;
      else if (bStatus === "Proposed") proposed++;
      else if (bStatus === "Allocated") allocated++;
      else if (bStatus === "On Leave") onLeave++;

      const rStatus = reviewMap.get(emp.id) || "Under Evaluation";
      if (!reviewMap.has(emp.id)) {
        const empName =
          `${emp.first_name ?? ""} ${emp.last_name ?? ""}`.trim() || "Employee";
        unreviewedEmployees.push(empName);
      }
      if (rStatus === "Ready") ready++;
      else if (rStatus === "Needs Training") needsTraining++;
      else readinessEval++;

      const startDate = a?.start_date || emp.joining_date || today;
      const days = Math.max(
        0,
        Math.floor((todayMs - new Date(startDate).getTime()) / 86400000)
      );
      if (days <= 15) aging["0-15"]++;
      else if (days <= 30) aging["16-30"]++;
      else if (days <= 60) aging["31-60"]++;
      else if (days <= 90) aging["61-90"]++;
      else aging["90+"]++;
    }

    // 2. Attendance Overview (for selected range, defaulting to today's snapshot)
    const attLogs = attendanceRes.data || [];
    const attByEmpToday = new Map<string, (typeof attLogs)[number]>();
    for (const log of attLogs) {
      if (log.attendance_date === toDate) {
        attByEmpToday.set(log.employee_id, log);
      }
    }

    const wfhApprovedToday = new Set(
      (wfhRes.data || [])
        .filter(
          (w) =>
            String(w.status || "").toLowerCase() === "approved" &&
            w.request_date === toDate
        )
        .map((w) => w.employee_id)
    );

    let present = 0;
    let absent = 0;
    let late = 0;
    const wfh = wfhApprovedToday.size;
    let attPending = 0;

    for (const emp of employees) {
      if (approvedLeaveToday.has(emp.id)) continue;
      const log = attByEmpToday.get(emp.id);
      if (!log) {
        absent++;
      } else if (log.check_in_time && log.check_out_time) {
        present++;
        if (String(log.status || "").toLowerCase().includes("late")) late++;
      } else if (log.check_in_time && !log.check_out_time) {
        attPending++;
      } else {
        absent++;
      }
    }

    // 3. Tasks & Training Overview
    const tasks = tasksRes.data || [];
    const tasksTotal = tasks.length;
    const tasksPending = tasks.filter((t) => t.status === "Assigned").length;
    const tasksInProgress = tasks.filter((t) => t.status === "In Progress").length;
    const tasksSubmitted = tasks.filter((t) => t.status === "Submitted for Review").length;
    const tasksCompleted = tasks.filter((t) => t.status === "Completed").length;
    const tasksOverdue = tasks.filter(
      (t) =>
        t.due_date &&
        t.due_date < today &&
        !["Completed", "Cancelled"].includes(t.status)
    ).length;

    const recentTasks = tasks.slice(0, 5).map((t) => ({
      id: t.id,
      title: t.title,
      employee_name: empNameMap.get(t.employee_id) || "Employee",
      status: t.status,
      due_date: t.due_date,
    }));

    // 4. Resource Requests Overview
    const requests = requestsRes.data || [];
    const nominations = nominationsRes.data || [];
    const openRequests = requests.filter(
      (r) => !["Closed", "Cancelled", "Rejected", "Allocated"].includes(r.status)
    ).length;
    const pendingNominations = nominations.filter(
      (n) => n.pm_decision === "Pending"
    ).length;
    const awaitingPm = nominations.filter(
      (n) => n.pm_decision === "Pending" || n.pm_decision === "Interview Requested"
    ).length;
    const awaitingHr = nominations.filter(
      (n) => n.pm_decision === "Accepted" && n.hr_approval_status === "Pending"
    ).length;
    const approvedNominations = nominations.filter(
      (n) => n.pm_decision === "Accepted" && n.hr_approval_status === "Approved"
    ).length;

    // 5. Pending Actions
    const pendingLeavesCount = (leavesRes.data || []).filter(
      (l) =>
        !l.manager_reviewed_at &&
        (!l.end_date || l.end_date >= today) &&
        ["pending", "pending_manager"].includes(
          String(l.status || "").trim().toLowerCase()
        )
    ).length;

    const pendingWfhCount = (wfhRes.data || []).filter(
      (w) =>
        (!w.request_date || w.request_date >= today) &&
        ["pending", "pending_manager"].includes(
          String(w.status || "").trim().toLowerCase()
        )
    ).length;

    // 6. Recent Activities from bench_audit_logs
    const recentActivities = (auditRes.data || []).map((a) => ({
      id: a.id,
      action: a.action.replace(/_/g, " "),
      entity_type: a.entity_type,
      employee_id: a.related_employee_id,
      employee_name: a.related_employee_id
        ? empNameMap.get(a.related_employee_id) || "Employee"
        : "Bench Roster",
      created_at: a.created_at,
    }));

    const latestReviewByEmp = new Map<string, string>();
    for (const r of reviewsRes.data || []) {
      if (!latestReviewByEmp.has(r.employee_id)) {
        latestReviewByEmp.set(r.employee_id, r.readiness_decision);
      }
    }
    const perfReady = Array.from(latestReviewByEmp.values()).filter((v) => v === "Ready").length;
    const perfNeedsTraining = Array.from(latestReviewByEmp.values()).filter((v) => v === "Needs Training").length;
    const perfUnderEval = Array.from(latestReviewByEmp.values()).filter((v) => v === "Under Evaluation").length;

    return NextResponse.json({
      success: true,
      today,
      range: { type: range, fromDate, toDate },
      employee: {
        total,
        available,
        training,
        underEvaluation,
        proposed,
        allocated,
        onLeave,
        released,
      },
      readiness: {
        ready: perfReady,
        needsTraining: perfNeedsTraining,
        underEvaluation: perfUnderEval,
      },
      unreviewedEmployees,
      performanceReadiness: {
        ready: perfReady,
        needsTraining: perfNeedsTraining,
        underEvaluation: perfUnderEval,
      },
      aging,
      attendance: {
        present,
        absent,
        late,
        wfh,
        pending: attPending,
      },
      tasks: {
        total: tasksTotal,
        pending: tasksPending,
        inProgress: tasksInProgress,
        submitted: tasksSubmitted,
        completed: tasksCompleted,
        overdue: tasksOverdue,
        recent: recentTasks,
      },
      resources: {
        openRequests,
        pendingNominations,
        awaitingPm,
        awaitingHr,
        approvedNominations,
        recentRequests: requests.slice(0, 5),
      },
      pendingActions: {
        pendingTasks: tasksPending,
        submittedTasks: tasksSubmitted,
        overdueTasks: tasksOverdue,
        awaitingReadiness: readinessEval,
        pendingLeaves: pendingLeavesCount,
        pendingWfh: pendingWfhCount,
        pendingNominations,
      },
      recentActivities,
    });
  } catch (err) {
    console.error("GET /api/bench-manager/dashboard error:", err);
    return jsonError("Failed to load dashboard metrics.", 500);
  }
}
