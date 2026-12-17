import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { evaluateAttendancePunch } from "@/lib/calculations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type EffectiveShift = {
  startTime: string;
  endTime: string;
  timezone: string;
  gracePeriodMinutes: number;
  halfDayCutoffMinutes: number;
};

function timeValue(value: unknown, fallback: string): string {
  return typeof value === "string" && value.length >= 5
    ? value.slice(0, 5)
    : fallback;
}

function getLocalDateTimeParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const values: Record<string, number> = {};

  for (const part of parts) {
    if (part.type !== "literal") {
      values[part.type] = Number(part.value);
    }
  }

  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
  };
}

function getLocalDateKey(date: Date, timezone: string): string {
  const parts = getLocalDateTimeParts(date, timezone);

  return [
    parts.year,
    String(parts.month).padStart(2, "0"),
    String(parts.day).padStart(2, "0"),
  ].join("-");
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));

  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function zonedDateTimeToUtc(
  dateKey: string,
  time: string,
  timezone: string
): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);

  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  let guess = targetAsUtc;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const local = getLocalDateTimeParts(new Date(guess), timezone);
    const representedAsUtc = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute
    );

    const difference = targetAsUtc - representedAsUtc;

    if (difference === 0) {
      break;
    }

    guess += difference;
  }

  return new Date(guess);
}

function getShiftAttendanceDate(
  now: Date,
  shift: EffectiveShift
): string {
  const local = getLocalDateTimeParts(now, shift.timezone);
  const today = getLocalDateKey(now, shift.timezone);

  const [startHour, startMinute] = shift.startTime.split(":").map(Number);
  const [endHour, endMinute] = shift.endTime.split(":").map(Number);

  const startMinutes = startHour * 60 + startMinute;
  const endMinutes = endHour * 60 + endMinute;
  const currentMinutes = local.hour * 60 + local.minute;

  const isOvernight = endMinutes <= startMinutes;

  if (isOvernight && currentMinutes < endMinutes) {
    return addDaysToDateKey(today, -1);
  }

  return today;
}

function getEffectiveShift(employee: Record<string, unknown>): EffectiveShift {
  if (employee.project_id) {
    if (!employee.project_shift_start_time || !employee.project_shift_end_time) {
      throw new Error("The employee's assigned project shift could not be found.");
    }

    return {
      startTime: timeValue(employee.project_shift_start_time, "09:00"),
      endTime: timeValue(employee.project_shift_end_time, "18:00"),
      timezone:
        typeof employee.project_timezone === "string" &&
        employee.project_timezone
          ? employee.project_timezone
          : "Asia/Kolkata",
      gracePeriodMinutes: Number(employee.project_grace_period_minutes ?? 30),
      halfDayCutoffMinutes: Number(
        employee.project_half_day_cutoff_minutes ?? 150
      ),
    };
  }

  if (
    employee.retained_shift_start_time &&
    employee.retained_shift_end_time
  ) {
    return {
      startTime: timeValue(employee.retained_shift_start_time, "09:00"),
      endTime: timeValue(employee.retained_shift_end_time, "18:00"),
      timezone: "Asia/Kolkata",
      gracePeriodMinutes: Number(
        employee.retained_grace_period_minutes ?? 30
      ),
      halfDayCutoffMinutes: Number(
        employee.retained_half_day_cutoff_minutes ?? 150
      ),
    };
  }

  if (employee.shift_type === "night") {
    return {
      startTime: "18:30",
      endTime: "03:30",
      timezone: "Asia/Kolkata",
      gracePeriodMinutes: 30,
      halfDayCutoffMinutes: 150,
    };
  }

  return {
    startTime: "09:00",
    endTime: "18:00",
    timezone: "Asia/Kolkata",
    gracePeriodMinutes: 30,
    halfDayCutoffMinutes: 150,
  };
}

export async function POST(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Your session has expired. Please log in again." },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const { employeeId, action } = body as {
      employeeId?: unknown;
      action?: unknown;
    };

    if (
      typeof employeeId !== "string" ||
      !employeeId.trim() ||
      !["in", "out"].includes(String(action))
    ) {
      return NextResponse.json(
        { error: "Invalid employee ID or attendance action." },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        // Lock the employee row so simultaneous punches for this employee
        // cannot create overlapping attendance sessions.
        const employeeResult = await client.query(
          `
            SELECT
              e.id,
              e.user_id,
              e.project_id,
              e.shift_type,
              e.retained_shift_start_time,
              e.retained_shift_end_time,
              e.retained_grace_period_minutes,
              e.retained_half_day_cutoff_minutes,
              p.shift_start_time AS project_shift_start_time,
              p.shift_end_time AS project_shift_end_time,
              p.timezone AS project_timezone,
              p.grace_period_minutes AS project_grace_period_minutes,
              p.half_day_cutoff_minutes AS project_half_day_cutoff_minutes
            FROM public.employees e
            LEFT JOIN public.projects p ON p.id = e.project_id
            WHERE (e.id::text = $1 OR e.employee_id = $1)
              AND e.user_id = $2
            LIMIT 1
            FOR UPDATE OF e
          `,
          [employeeId.trim(), actorId]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return {
            status: 403,
            body: { error: "You are not authorized to punch attendance for this employee." },
          };
        }

        const employeeUuid = employee.id as string;
        const now = new Date();
        const shift = getEffectiveShift(employee);
        const attendanceDate = getShiftAttendanceDate(now, shift);

        if (action === "in") {
          const existingResult = await client.query(
            `
              SELECT
                id,
                check_in_time,
                check_out_time,
                total_hours,
                status,
                is_late,
                is_regularized,
                work_mode,
                hr_decision_by,
                hr_decision_at,
                hr_decision_reason
              FROM public.attendance_logs
              WHERE employee_id = $1
                AND attendance_date = $2::date
              LIMIT 1
              FOR UPDATE
            `,
            [employeeUuid, attendanceDate]
          );

          const existingLog = existingResult.rows[0];

          if (existingLog?.hr_decision_by) {
            return {
              status: 403,
              body: {
                error: "Your attendance has been reviewed by HR. Please contact HR for further assistance.",
                hrDecision: {
                  by: existingLog.hr_decision_by,
                  at: existingLog.hr_decision_at,
                  reason: existingLog.hr_decision_reason,
                },
              },
            };
          }

          if (
            existingLog?.check_in_time &&
            !existingLog.check_out_time
          ) {
            return {
              status: 400,
              body: {
                error: "You are already checked in. Please check out first.",
              },
            };
          }

          const wfhResult = await client.query(
            `
              SELECT id
              FROM public.wfh_requests
              WHERE employee_id = $1
                AND request_date = $2::date
                AND status = 'approved'
              LIMIT 1
            `,
            [employeeUuid, attendanceDate]
          );

          const workMode = wfhResult.rows.length > 0 ? "WFH" : "WFO";
          const shiftStartInstant = zonedDateTimeToUtc(
            attendanceDate,
            shift.startTime,
            shift.timezone
          );

          const evaluation = evaluateAttendancePunch(
            now,
            shift.startTime,
            shift.gracePeriodMinutes,
            shift.halfDayCutoffMinutes,
            shiftStartInstant
          );

          let log;

          if (existingLog) {
            const updateResult = await client.query(
              `
                UPDATE public.attendance_logs
                SET
                  check_in_time = COALESCE(check_in_time, $2),
                  session_check_in_time = $2,
                  check_out_time = NULL,
                  total_hours = COALESCE(total_hours, 0),
                  is_late = COALESCE(is_late, false) OR $3,
                  work_mode = COALESCE(work_mode, $4),
                  absence_marked_by = NULL,
                  absence_marked_at = NULL,
                  absence_reason = NULL
                WHERE id = $1
                RETURNING *
              `,
              [existingLog.id, now, evaluation.isLate, workMode]
            );

            log = updateResult.rows[0];
          } else {
            const insertResult = await client.query(
              `
                INSERT INTO public.attendance_logs (
                  employee_id,
                  attendance_date,
                  check_in_time,
                  session_check_in_time,
                  check_out_time,
                  total_hours,
                  status,
                  is_late,
                  is_regularized,
                  work_mode
                )
                VALUES ($1, $2::date, $3, $3, NULL, 0, $4, $5, false, $6)
                RETURNING *
              `,
              [
                employeeUuid,
                attendanceDate,
                now,
                evaluation.status,
                evaluation.isLate,
                workMode,
              ]
            );

            log = insertResult.rows[0];
          }

          return {
            status: 200,
            body: {
              success: true,
              message: "Checked in successfully.",
              log,
              workMode,
            },
          };
        }

        // Clock-out can belong to today's or yesterday's attendance date
        // for an overnight shift.
        const today = getLocalDateKey(now, shift.timezone);
        const yesterday = addDaysToDateKey(today, -1);

        const activeResult = await client.query(
          `
            SELECT *
            FROM public.attendance_logs
            WHERE employee_id = $1
              AND attendance_date IN ($2::date, $3::date)
              AND check_out_time IS NULL
              AND check_in_time IS NOT NULL
            ORDER BY attendance_date DESC
            FOR UPDATE
          `,
          [employeeUuid, today, yesterday]
        );

        const activeLog = activeResult.rows.find(
          (log: Record<string, unknown>) =>
            log.session_check_in_time != null || log.check_in_time != null
        );

        if (!activeLog) {
          return {
            status: 400,
            body: {
              error: "No active check-in session found. Please check in first.",
            },
          };
        }

        if (activeLog.hr_decision_by) {
          return {
            status: 403,
            body: {
              error: "Your attendance has been reviewed by HR. Please contact HR for further assistance.",
              hrDecision: {
                by: activeLog.hr_decision_by,
                at: activeLog.hr_decision_at,
                reason: activeLog.hr_decision_reason,
              },
            },
          };
        }

        const sessionStartValue =
          activeLog.session_check_in_time ?? activeLog.check_in_time;
        const sessionStart = new Date(sessionStartValue as string | Date);

        if (Number.isNaN(sessionStart.getTime())) {
          return {
            status: 500,
            body: { error: "Invalid attendance session start time." },
          };
        }

        // Preserve the existing maximum of nine hours per punch session.
        const maximumSessionEnd = new Date(
          sessionStart.getTime() + 9 * 60 * 60 * 1000
        );
        const effectiveCheckout =
          now.getTime() > maximumSessionEnd.getTime()
            ? maximumSessionEnd
            : now;

        const sessionHours = Math.max(
          0,
          (effectiveCheckout.getTime() - sessionStart.getTime()) /
            (1000 * 60 * 60)
        );

        const previousHours = Number(activeLog.total_hours ?? 0);

        if (!Number.isFinite(previousHours) || previousHours < 0) {
          return {
            status: 500,
            body: { error: "Invalid previous attendance hours." },
          };
        }

        const totalHours = Math.round(
          (previousHours + sessionHours) * 100
        ) / 100;

        let updatedStatus = activeLog.status;

        if (!activeLog.is_regularized) {
          if (totalHours < 4.5 && updatedStatus === "present") {
            updatedStatus = "half_day";
          } else if (totalHours >= 4.5 && updatedStatus === "half_day") {
            updatedStatus = "present";
          }
        }

        // Keep the original session timestamp as a concurrency guard.
        const updateResult = await client.query(
          `
            UPDATE public.attendance_logs
            SET
              check_out_time = $2,
              session_check_in_time = NULL,
              total_hours = $3,
              status = $4,
              absence_marked_by = NULL,
              absence_marked_at = NULL,
              absence_reason = NULL
            WHERE id = $1
              AND check_out_time IS NULL
              AND session_check_in_time IS NOT DISTINCT FROM $5
            RETURNING *
          `,
          [
            activeLog.id,
            effectiveCheckout,
            totalHours,
            updatedStatus,
            activeLog.session_check_in_time ?? null,
          ]
        );

        if (!updateResult.rows[0]) {
          return {
            status: 409,
            body: {
              error: "This attendance session was already updated. Please refresh and try again.",
            },
          };
        }

        if (updatedStatus === "present" || updatedStatus === "half_day") {
          await client.query(
            `SELECT public.restore_leave_for_attendance_date($1::uuid, $2::date)`,
            [employeeUuid, activeLog.attendance_date]
          );
        }

        return {
          status: 200,
          body: {
            success: true,
            message: "Checked out successfully.",
            log: updateResult.rows[0],
          },
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Attendance punch failed:", error);

    return NextResponse.json(
      { error: "Unable to process attendance punch." },
      { status: 500 }
    );
  }
}
