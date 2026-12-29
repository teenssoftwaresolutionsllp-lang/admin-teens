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

function indiaDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export async function GET(request: NextRequest) {
  try {
    const token = (await cookies()).get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const date = request.nextUrl.searchParams.get("date") || indiaDate();
    if (!validDate(date)) return jsonError("Invalid date. Use YYYY-MM-DD.", 400);

    return await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return ctx.response;

      const employees = await getAuthorizedBenchEmployees(client);
      const ids = employees.map((e: any) => e.id);

      if (!ids.length) return NextResponse.json({ success: true, date, employees: [] });

      const [assignments, skills, attendance, tasks, leaves, reviews] = await Promise.all([
        client.query(
          `SELECT * FROM public.bench_assignments
           WHERE employee_id = ANY($1::uuid[]) AND is_current = TRUE`,
          [ids]
        ),
        client.query(
          `SELECT * FROM public.bench_skill_profiles
           WHERE employee_id = ANY($1::uuid[])
           ORDER BY is_primary DESC, skill_name`,
          [ids]
        ),
        client.query(
          `SELECT employee_id, attendance_date, status, check_in_time,
                  check_out_time, total_hours
           FROM public.attendance_logs
           WHERE employee_id = ANY($1::uuid[]) AND attendance_date = $2::date`,
          [ids, date]
        ),
        client.query(
          `SELECT employee_id, status, progress_pct
           FROM public.bench_tasks WHERE employee_id = ANY($1::uuid[])`,
          [ids]
        ),
        client.query(
          `SELECT employee_id, status, start_date, end_date
           FROM public.leave_requests
           WHERE employee_id = ANY($1::uuid[])
             AND start_date <= $2::date AND end_date >= $2::date`,
          [ids, date]
        ),
        client.query(
          `SELECT DISTINCT ON (employee_id) employee_id, readiness_decision,
                  next_review_date, created_at
           FROM public.bench_reviews
           WHERE employee_id = ANY($1::uuid[])
           ORDER BY employee_id, created_at DESC`,
          [ids]
        ),
      ]);

      const assignmentByEmployee = new Map(assignments.rows.map((r: any) => [r.employee_id, r]));
      const attendanceByEmployee = new Map(attendance.rows.map((r: any) => [r.employee_id, r]));
      const leaveByEmployee = new Map(leaves.rows.map((r: any) => [r.employee_id, r]));
      const reviewByEmployee = new Map(reviews.rows.map((r: any) => [r.employee_id, r]));

      const roster = employees.map((employee: any) => {
        const employeeSkills = skills.rows.filter((s: any) => s.employee_id === employee.id);
        const employeeTasks = tasks.rows.filter((t: any) => t.employee_id === employee.id);
        const assignment: any = assignmentByEmployee.get(employee.id) || null;
        const attendanceRow: any = attendanceByEmployee.get(employee.id) || null;
        const leave: any = leaveByEmployee.get(employee.id) || null;
        const review: any = reviewByEmployee.get(employee.id) || null;

        return {
          ...employee,
          assignment,
          bench_status: assignment?.bench_status ?? null,
          readiness_status: assignment?.readiness_status ?? null,
          expected_availability_date: assignment?.expected_availability_date ?? null,
          primary_skills: employeeSkills.filter((s: any) => s.is_primary),
          secondary_skills: employeeSkills.filter((s: any) => !s.is_primary),
          skills: employeeSkills,
          max_skill_experience: employeeSkills.reduce(
            (max: number, s: any) => Math.max(max, Number(s.experience_years) || 0), 0
          ),
          attendance: attendanceRow,
          attendance_status: leave ? "On Leave" : attendanceRow?.status ?? "Not Marked",
          task_count: employeeTasks.length,
          completed_task_count: employeeTasks.filter((t: any) => t.status === "Completed").length,
          pending_task_count: employeeTasks.filter((t: any) => !["Completed", "Cancelled"].includes(t.status)).length,
          tasks: employeeTasks,
          review,
          allocation_status: assignment?.bench_status === "Allocated" ? "Allocated" : "On Bench",
        };
      });

      return NextResponse.json({ success: true, date, employees: roster });
    });
  } catch (error) {
    console.error("GET /api/bench-manager/employees error:", error);
    return jsonError("Failed to load bench employees.", 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const token = (await cookies()).get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const body = await request.json();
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

    if (!employeeId) return jsonError("employeeId is required.", 400);

    const allowedStatuses = ["Available", "Training", "Under Evaluation", "Proposed", "On Leave"];
    if (benchStatus && !allowedStatuses.includes(benchStatus)) {
      return jsonError(
        "Bench Manager can only set Available, Training, Under Evaluation, Proposed, or On Leave. Allocation requires the approved workflow.",
        403
      );
    }

    const allowedReadiness = ["Ready", "Needs Training", "Under Evaluation"];
    if (readinessStatus && !allowedReadiness.includes(readinessStatus)) {
      return jsonError("Invalid readiness status.", 400);
    }

    if (expectedAvailabilityDate && !validDate(expectedAvailabilityDate)) {
      return jsonError("expectedAvailabilityDate must be a valid YYYY-MM-DD date.", 400);
    }

    if (notes !== undefined && (typeof notes !== "string" || notes.length > 5000)) {
      return jsonError("Notes must be text up to 5000 characters.", 400);
    }

    return await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return ctx.response;

      if (!(await isEmployeeInBenchScope(client, employeeId))) {
        return jsonError("Employee is outside your authorized bench scope.", 403);
      }

      const currentResult = await client.query(
        `SELECT * FROM public.bench_assignments
         WHERE employee_id = $1 AND is_current = TRUE
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [employeeId]
      );
      const current = currentResult.rows[0];

      let saved;
      if (current) {
        const result = await client.query(
          `UPDATE public.bench_assignments SET
             bench_status = COALESCE($2, bench_status),
             readiness_status = COALESCE($3, readiness_status),
             expected_availability_date = CASE WHEN $4::boolean
               THEN $5::date ELSE expected_availability_date END,
             notes = CASE WHEN $6::boolean THEN $7 ELSE notes END,
             updated_at = NOW()
           WHERE id = $1 RETURNING *`,
          [
            current.id,
            benchStatus ?? null,
            readinessStatus ?? null,
            expectedAvailabilityDate !== undefined,
            expectedAvailabilityDate || null,
            notes !== undefined,
            notes ?? null,
          ]
        );
        saved = result.rows[0];
      } else {
        const result = await client.query(
          `INSERT INTO public.bench_assignments
             (employee_id, bench_manager_id, bench_status, readiness_status,
              expected_availability_date, notes, is_current, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7) RETURNING *`,
          [
            employeeId,
            ctx.manager.id,
            benchStatus || "Available",
            readinessStatus || "Under Evaluation",
            expectedAvailabilityDate || null,
            notes || null,
            actorId,
          ]
        );
        saved = result.rows[0];
      }

      await recordBenchAudit(client, {
        actorUserId: actorId,
        actorEmployeeId: ctx.manager.id,
        action: current ? "UPDATE_BENCH_LIFECYCLE" : "CREATE_BENCH_ASSIGNMENT",
        entityType: "bench_assignments",
        entityId: saved.id,
        relatedEmployeeId: employeeId,
        previousValue: current ?? null,
        newValue: saved,
      });

      return NextResponse.json({ success: true, assignment: saved });
    });
  } catch (error) {
    console.error("PATCH /api/bench-manager/employees error:", error);
    return jsonError("Failed to update bench assignment.", 500);
  }
}
