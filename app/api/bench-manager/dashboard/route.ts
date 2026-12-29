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


function indiaDate(offset = 0) {
  const d = new Date(Date.now() + offset * 86400000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(d);
}

export async function GET(req: NextRequest) {
  try {
    const token = (await cookies()).get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token)))
      return jsonError("Unauthorized. Please log in again.", 401);

    const today = indiaDate();
    const range = req.nextUrl.searchParams.get("range") || "today";
    let fromDate = req.nextUrl.searchParams.get("from") || today;
    let toDate = req.nextUrl.searchParams.get("to") || today;
    if (range === "today") { fromDate = today; toDate = today; }
    else if (range === "week") { fromDate = indiaDate(-6); toDate = today; }
    else if (range === "month") { fromDate = `${today.slice(0, 7)}-01`; toDate = today; }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(toDate) || fromDate > toDate)
      return jsonError("Invalid date range.", 400);

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return { denied: ctx.response.status };

      const employees = await getAuthorizedBenchEmployees(client);
      const ids = employees.map((e: any) => e.id);
      const names = new Map(employees.map((e: any) => [
        e.id, `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() || "Employee"
      ]));

      const empty = { rows: [] as any[] };
      const [
        assignments, attendance, leaves, wfh, tasks,
        requests, nominations, audits, reviews
      ] = await Promise.all([
        ids.length ? client.query(
          `SELECT employee_id, bench_status, readiness_status, start_date
           FROM public.bench_assignments WHERE employee_id = ANY($1::uuid[]) AND is_current = TRUE`, [ids]) : Promise.resolve(empty),
        ids.length ? client.query(
          `SELECT employee_id, attendance_date, check_in_time, check_out_time, status
           FROM public.attendance_logs WHERE employee_id = ANY($1::uuid[])
           AND attendance_date BETWEEN $2 AND $3`, [ids, fromDate, toDate]) : Promise.resolve(empty),
        ids.length ? client.query(
          `SELECT id, employee_id, status, manager_reviewed_at, start_date, end_date
           FROM public.leave_requests WHERE employee_id = ANY($1::uuid[])`, [ids]) : Promise.resolve(empty),
        ids.length ? client.query(
          `SELECT id, employee_id, status, request_date FROM public.wfh_requests
           WHERE employee_id = ANY($1::uuid[])`, [ids]) : Promise.resolve(empty),
        ids.length ? client.query(
          `SELECT id, employee_id, title, task_type, priority, status, due_date, updated_at
           FROM public.bench_tasks WHERE employee_id = ANY($1::uuid[])
           ORDER BY updated_at DESC`, [ids]) : Promise.resolve(empty),
        client.query(
          `SELECT id, project_name, required_role, required_skills, resource_count,
           expected_start_date, priority, status, created_at FROM public.resource_requests
           ORDER BY created_at DESC`),
        client.query(`SELECT id, pm_decision, hr_approval_status FROM public.resource_nominations`),
        client.query(
          `SELECT id, action, entity_type, entity_id, related_employee_id, created_at
           FROM public.bench_audit_logs ORDER BY created_at DESC LIMIT 8`),
        ids.length ? client.query(
          `SELECT employee_id, readiness_decision, created_at FROM public.bench_reviews
           WHERE employee_id = ANY($1::uuid[]) ORDER BY created_at DESC`, [ids]) : Promise.resolve(empty)
      ]);

      const assignmentMap = new Map(assignments.rows.map((a: any) => [a.employee_id, a]));
      const approvedLeave = new Set(leaves.rows.filter((l: any) =>
        String(l.status).toLowerCase() === "approved" && l.start_date <= today && l.end_date >= today
      ).map((l: any) => l.employee_id));

      const employee = {
        total: 0, available: 0, training: 0, underEvaluation: 0,
        proposed: 0, allocated: 0, onLeave: 0, released: 0
      };
      const readiness = { ready: 0, needsTraining: 0, underEvaluation: 0 };
      const aging: Record<string, number> = {
        "0-15": 0, "16-30": 0, "31-60": 0, "61-90": 0, "90+": 0
      };
      for (const e of employees) {
        const a: any = assignmentMap.get(e.id);
        const status = a?.bench_status || (approvedLeave.has(e.id) ? "On Leave" : "Available");
        if (status === "Released from Bench") { employee.released++; continue; }
        employee.total++;
        if (status === "Available") employee.available++;
        else if (status === "Training") employee.training++;
        else if (status === "Under Evaluation") employee.underEvaluation++;
        else if (status === "Proposed") employee.proposed++;
        else if (status === "Allocated") employee.allocated++;
        else if (status === "On Leave") employee.onLeave++;
        const r = a?.readiness_status || "Under Evaluation";
        if (r === "Ready") readiness.ready++;
        else if (r === "Needs Training") readiness.needsTraining++;
        else readiness.underEvaluation++;
        const start = a?.start_date || e.joining_date || today;
        const days = Math.max(0, Math.floor((Date.now() - new Date(start).getTime()) / 86400000));
        if (days <= 15) aging["0-15"]++;
        else if (days <= 30) aging["16-30"]++;
        else if (days <= 60) aging["31-60"]++;
        else if (days <= 90) aging["61-90"]++;
        else aging["90+"]++;
      }

      const attendanceByEmp = new Map(attendance.rows
        .filter((a: any) => String(a.attendance_date).slice(0, 10) === toDate)
        .map((a: any) => [a.employee_id, a]));
      const wfhToday = new Set(wfh.rows.filter((w: any) =>
        String(w.status).toLowerCase() === "approved" && String(w.request_date).slice(0, 10) === toDate
      ).map((w: any) => w.employee_id));
      let present = 0, absent = 0, late = 0, pending = 0;
      for (const e of employees) {
        if (approvedLeave.has(e.id)) continue;
        const log: any = attendanceByEmp.get(e.id);
        if (!log) absent++;
        else if (log.check_in_time && log.check_out_time) {
          present++;
          if (String(log.status || "").toLowerCase().includes("late")) late++;
        } else if (log.check_in_time) pending++;
        else absent++;
      }

      const taskRows = tasks.rows;
      const count = (s: string) => taskRows.filter((t: any) => t.status === s).length;
      const overdue = taskRows.filter((t: any) => t.due_date && String(t.due_date).slice(0, 10) < today &&
        !["Completed", "Cancelled"].includes(t.status)).length;
      const recentTasks = taskRows.slice(0, 5).map((t: any) => ({
        id: t.id, title: t.title, employee_name: names.get(t.employee_id) || "Employee",
        status: t.status, due_date: t.due_date
      }));

      const openRequests = requests.rows.filter((r: any) =>
        !["Closed", "Cancelled", "Rejected", "Allocated"].includes(r.status)).length;
      const pendingNominations = nominations.rows.filter((n: any) => n.pm_decision === "Pending").length;
      const awaitingPm = nominations.rows.filter((n: any) =>
        ["Pending", "Interview Requested"].includes(n.pm_decision)).length;
      const awaitingHr = nominations.rows.filter((n: any) =>
        n.pm_decision === "Accepted" && n.hr_approval_status === "Pending").length;
      const approvedNominations = nominations.rows.filter((n: any) =>
        n.pm_decision === "Accepted" && n.hr_approval_status === "Approved").length;

      const pendingLeaves = leaves.rows.filter((l: any) =>
        !l.manager_reviewed_at && (!l.end_date || String(l.end_date).slice(0, 10) >= today) &&
        ["pending", "pending_manager"].includes(String(l.status).trim().toLowerCase())).length;
      const pendingWfh = wfh.rows.filter((w: any) =>
        (!w.request_date || String(w.request_date).slice(0, 10) >= today) &&
        ["pending", "pending_manager"].includes(String(w.status).trim().toLowerCase())).length;

      const latestReviews = new Map<string, string>();
      for (const r of reviews.rows)
        if (!latestReviews.has(r.employee_id)) latestReviews.set(r.employee_id, r.readiness_decision);
      const reviewValues = Array.from(latestReviews.values());

      return {
        success: true, today, range: { type: range, fromDate, toDate },
        employee, readiness,
        performanceReadiness: {
          ready: reviewValues.filter(v => v === "Ready").length,
          needsTraining: reviewValues.filter(v => v === "Needs Training").length,
          underEvaluation: reviewValues.filter(v => v === "Under Evaluation").length
        },
        aging,
        attendance: { present, absent, late, wfh: wfhToday.size, pending },
        tasks: {
          total: taskRows.length, pending: count("Assigned"),
          inProgress: count("In Progress"), submitted: count("Submitted for Review"),
          completed: count("Completed"), overdue, recent: recentTasks
        },
        resources: {
          openRequests, pendingNominations, awaitingPm, awaitingHr,
          approvedNominations, recentRequests: requests.rows.slice(0, 5)
        },
        pendingActions: {
          pendingTasks: count("Assigned"), submittedTasks: count("Submitted for Review"),
          overdueTasks: overdue, awaitingReadiness: readiness.underEvaluation,
          pendingLeaves, pendingWfh, pendingNominations
        },
        recentActivities: audits.rows.map((a: any) => ({
          id: a.id, action: String(a.action).replace(/_/g, " "),
          entity_type: a.entity_type, employee_id: a.related_employee_id,
          employee_name: a.related_employee_id ? names.get(a.related_employee_id) || "Employee" : "Bench Roster",
          created_at: a.created_at
        }))
      };
    });

    if ("denied" in result) return jsonError("Bench Manager access required.", result.denied);
    return NextResponse.json(result);
  } catch (error) {
    console.error("Bench dashboard GET failed:", error);
    return jsonError("Failed to load dashboard metrics.", 500);
  }
}
