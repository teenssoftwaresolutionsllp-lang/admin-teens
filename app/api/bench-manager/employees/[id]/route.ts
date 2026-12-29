import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import {
  getBenchManagerContext,
  isEmployeeInBenchScope,
  jsonError,
} from "../../../../../lib/bench-manager";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const cookieStore = await cookies();
    const accessToken = cookieStore.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { success: false, error: "Unauthorized. Please log in again." },
        { status: 401 }
      );
    }

    const { id } = await context.params;

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return jsonError("Invalid employee ID.", 400);
    }

    return await withCognitoTransaction(accessToken, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return ctx.response;

      const inScope = await isEmployeeInBenchScope(client, id);
      if (!inScope) {
        return jsonError("Employee is outside your authorized bench scope.", 403);
      }

      const employeeResult = await client.query(
        `SELECT * FROM public.employees WHERE id = $1 LIMIT 1`,
        [id]
      );

      if (!employeeResult.rows[0]) {
        return jsonError("Employee not found.", 404);
      }

      const [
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
        client.query(
          `SELECT * FROM public.bench_assignments
           WHERE employee_id = $1 ORDER BY start_date DESC NULLS LAST`,
          [id]
        ),
        client.query(
          `SELECT * FROM public.bench_skill_profiles
           WHERE employee_id = $1 ORDER BY is_primary DESC, skill_name`,
          [id]
        ),
        client.query(
          `SELECT id, attendance_date, check_in_time, check_out_time,
                  status, total_hours
           FROM public.attendance_logs
           WHERE employee_id = $1
           ORDER BY attendance_date DESC LIMIT 30`,
          [id]
        ),
        client.query(
          `SELECT id, week_start_date, timesheet_data, status,
                  manager_comments, submitted_at, reviewed_by,
                  created_at, updated_at
           FROM public.employee_timesheets
           WHERE employee_id = $1
           ORDER BY week_start_date DESC LIMIT 30`,
          [id]
        ),
        client.query(
          `SELECT * FROM public.bench_tasks
           WHERE employee_id = $1 ORDER BY created_at DESC`,
          [id]
        ),
        client.query(
          `SELECT * FROM public.bench_readiness_history
           WHERE employee_id = $1 ORDER BY created_at DESC`,
          [id]
        ),
        client.query(
          `SELECT id, start_date, end_date, total_days, status, created_at
           FROM public.leave_requests
           WHERE employee_id = $1 ORDER BY created_at DESC LIMIT 20`,
          [id]
        ),
        client.query(
          `SELECT n.id, n.request_id, n.readiness_snapshot,
                  n.allocation_pct_proposed, n.pm_decision,
                  n.hr_approval_status, n.created_at,
                  r.project_name, r.required_role, r.status AS request_status
           FROM public.resource_nominations n
           LEFT JOIN public.resource_requests r ON r.id = n.request_id
           WHERE n.employee_id = $1 ORDER BY n.created_at DESC`,
          [id]
        ),
        client.query(
          `SELECT * FROM public.allocation_history
           WHERE employee_id = $1 ORDER BY start_date DESC NULLS LAST`,
          [id]
        ),
        client.query(
          `SELECT * FROM public.bench_reviews
           WHERE employee_id = $1 ORDER BY created_at DESC`,
          [id]
        ),
      ]);

      const timesheetHistory = timesheetsRes.rows.flatMap((sheet: any) => {
        const entries = Array.isArray(sheet.timesheet_data?.entries)
          ? sheet.timesheet_data.entries
          : [];

        return entries.flatMap((entry: any) => {
          const hoursByDate =
            entry.hours && typeof entry.hours === "object" ? entry.hours : {};

          return Object.entries(hoursByDate).map(([date, hours]) => ({
            id: entry.id || sheet.id,
            date,
            week_start_date: sheet.week_start_date,
            project_id: entry.projectId ?? null,
            task_description: entry.task ?? "",
            hours: Number(hours) || 0,
            status:
              entry.statusByWeek?.[sheet.week_start_date] ?? sheet.status,
            billable: entry.billable ?? null,
            submitted_at: sheet.submitted_at,
          }));
        });
      }).sort((a: any, b: any) => b.date.localeCompare(a.date)).slice(0, 30);

      return NextResponse.json({
        success: true,
        employee: employeeResult.rows[0],
        assignments: assignmentsRes.rows,
        skills: skillsRes.rows,
        attendanceHistory: attendanceRes.rows,
        timesheetHistory,
        tasks: tasksRes.rows,
        readinessHistory: readinessRes.rows,
        leaveHistory: leavesRes.rows,
        proposalHistory: nominationsRes.rows,
        allocationHistory: allocationsRes.rows,
        reviews: reviewsRes.rows,
      });
    });
  } catch (err) {
    console.error("GET /api/bench-manager/employees/[id] error:", err);
    return jsonError("Failed to load employee profile.", 500);
  }
}
