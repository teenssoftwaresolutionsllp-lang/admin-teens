import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ALLOWED_STATUSES = ["present", "absent", "half_day"] as const;

type DecisionStatus = (typeof ALLOWED_STATUSES)[number];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function indiaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const parsed = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function isWeekend(date: string): boolean {
  const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return day === 0 || day === 6;
}

function errorResponse(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function getTimeInMinutes(value: string): number {
  const [hours, minutes] = value.slice(0, 5).split(":").map(Number);
  return hours * 60 + minutes;
}

function getISTDateAtMinutes(date: string, minutes: number): Date {
  const [year, month, day] = date.split("-").map(Number);

  return new Date(Date.UTC(year, month - 1, day, 0, minutes - 330));
}

export async function POST(request: NextRequest) {
  try {
    // 1. Verify Cognito session.
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return errorResponse("Unauthorized. Please log in again.", 401);
    }

    // 2. Validate request body.
    let body: Record<string, unknown>;

    try {
      const parsed = await request.json();

      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed)
      ) {
        return errorResponse("Invalid request body.", 400);
      }

      body = parsed as Record<string, unknown>;
    } catch {
      return errorResponse("Invalid request body.", 400);
    }

    const employeeId =
      typeof body.employeeId === "string" ? body.employeeId.trim() : "";

    const attendanceDate =
      typeof body.attendanceDate === "string"
        ? body.attendanceDate.trim()
        : "";

    const status = body.status as DecisionStatus;

    const reason =
      typeof body.reason === "string" ? body.reason.trim() : "";

    if (!UUID_REGEX.test(employeeId)) {
      return errorResponse("Invalid employee ID.");
    }

    if (!isValidDate(attendanceDate)) {
      return errorResponse("Invalid attendance date.");
    }

    if (attendanceDate > indiaToday()) {
      return errorResponse(
        "Future attendance decisions are not allowed."
      );
    }

    if (!ALLOWED_STATUSES.includes(status)) {
      return errorResponse("Choose present, absent, or half_day.");
    }

    if (!reason || reason.length > 1000) {
      return errorResponse(
        "A reason is mandatory and must not exceed 1000 characters."
      );
    }

    // 3. Perform authorization, checks, and save atomically.
    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query(
          `
            SELECT role
            FROM public.profiles
            WHERE id = $1
            LIMIT 1
          `,
          [actorId]
        );

        const profile = profileResult.rows[0];

        if (!profile || !["hr", "ceo"].includes(profile.role)) {
          return {
            status: 403,
            body: {
              error: "Only HR and CEO can submit attendance decisions.",
            },
          };
        }

        // Lock the employee row to serialize HR decisions and attendance
        // punches for this employee.
        const employeeResult = await client.query(
          `
            SELECT
              id,
              status,
              joining_date,
              exit_date,
              planned_last_working_date,
              project_id,
              shift_type,
              retained_calendar_id,
              retained_shift_start_time,
              retained_shift_end_time
            FROM public.employees
            WHERE id = $1
            LIMIT 1
            FOR UPDATE
          `,
          [employeeId]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return {
            status: 404,
            body: { error: "Employee not found." },
          };
        }

        if (!["active", "on_notice"].includes(employee.status)) {
          return {
            status: 400,
            body: {
              error:
                "Attendance decisions are only allowed for active or on-notice employees.",
            },
          };
        }

        if (
          employee.joining_date &&
          String(employee.joining_date).slice(0, 10) > attendanceDate
        ) {
          return {
            status: 400,
            body: {
              error:
                "The employee had not joined on the selected attendance date.",
            },
          };
        }

        if (
          employee.exit_date &&
          String(employee.exit_date).slice(0, 10) < attendanceDate
        ) {
          return {
            status: 400,
            body: {
              error:
                "The selected attendance date is after the employee's exit date.",
            },
          };
        }

        if (
          employee.status === "on_notice" &&
          employee.planned_last_working_date &&
          attendanceDate >
            String(employee.planned_last_working_date).slice(0, 10)
        ) {
          return {
            status: 400,
            body: {
              error:
                "The selected date is after the employee's planned last working date.",
            },
          };
        }

        // 4. Resolve the employee's holiday calendar and shift.
        let calendarId: string | null = null;
        let shiftStartTime = "09:00";
        let shiftEndTime = "18:00";

        // Priority 1: Assigned project's calendar and timings.
        if (employee.project_id) {
          const projectResult = await client.query(
            `
              SELECT id, calendar_id, shift_start_time, shift_end_time
              FROM public.projects
              WHERE id = $1
              LIMIT 1
            `,
            [employee.project_id]
          );

          const project = projectResult.rows[0];

          if (!project) {
            return {
              status: 409,
              body: {
                error:
                  "The employee's assigned project could not be found. HR review is required.",
              },
            };
          }

          if (
            !project.calendar_id ||
            !project.shift_start_time ||
            !project.shift_end_time
          ) {
            return {
              status: 409,
              body: {
                error:
                  "The employee's assigned project has no holiday calendar or shift timings. HR review is required.",
              },
            };
          }

          calendarId = project.calendar_id;
          shiftStartTime = String(project.shift_start_time);
          shiftEndTime = String(project.shift_end_time);
        }

        // Priority 2: Retained calendar and timings for bench employees.
        else if (
          employee.retained_calendar_id ||
          employee.retained_shift_start_time ||
          employee.retained_shift_end_time
        ) {
          if (
            !employee.retained_calendar_id ||
            !employee.retained_shift_start_time ||
            !employee.retained_shift_end_time
          ) {
            return {
              status: 409,
              body: {
                error:
                  "Retained project calendar or shift timings are incomplete. HR review is required.",
              },
            };
          }

          calendarId = employee.retained_calendar_id;
          shiftStartTime = String(employee.retained_shift_start_time);
          shiftEndTime = String(employee.retained_shift_end_time);
        }

        // Priority 3: Employee-level shift and matching India calendar.
        else {
          const shiftType =
            employee.shift_type === "night" ? "night" : "general";

          shiftStartTime =
            shiftType === "night" ? "18:30" : "09:00";

          shiftEndTime =
            shiftType === "night" ? "03:30" : "18:00";

          const calendarResult = await client.query(
            `
              SELECT id
              FROM public.holiday_calendars
              WHERE country_code = 'IN'
                AND shift_type = $1
                AND calendar_year = $2
              LIMIT 1
            `,
            [shiftType, Number(attendanceDate.slice(0, 4))]
          );

          calendarId = calendarResult.rows[0]?.id ?? null;
        }

        if (!calendarId) {
          return {
            status: 409,
            body: {
              error:
                "No applicable holiday calendar was found. HR review is required.",
            },
          };
        }

        // Confirm that the selected calendar exists.
        const calendarResult = await client.query(
          `
            SELECT id
            FROM public.holiday_calendars
            WHERE id = $1
            LIMIT 1
          `,
          [calendarId]
        );

        if (!calendarResult.rows[0]) {
          return {
            status: 409,
            body: {
              error:
                "The assigned holiday calendar does not exist. HR review is required.",
            },
          };
        }

        // 5. Check holiday and working-day rules.
        const holidayResult = await client.query(
          `
            SELECT id, title, is_working_day
            FROM public.holidays
            WHERE calendar_id = $1
              AND holiday_date = $2
            LIMIT 1
          `,
          [calendarId, attendanceDate]
        );

        const holiday = holidayResult.rows[0];

        if (holiday && holiday.is_working_day !== true) {
          return {
            status: 400,
            body: {
              error: `Attendance decisions are not allowed on the non-working holiday: ${holiday.title}.`,
            },
          };
        }

        // An explicitly working holiday overrides a weekend.
        if (!holiday && isWeekend(attendanceDate)) {
          return {
            status: 400,
            body: {
              error: "Attendance decisions are not allowed on a weekend.",
            },
          };
        }

        // 6. Check approved leave covering this date.
        const leaveResult = await client.query(
          `
            SELECT
              id,
              start_date,
              end_date,
              total_days,
              is_half_day,
              leave_duration
            FROM public.leave_requests
            WHERE employee_id = $1
              AND status = 'approved'
              AND start_date <= $2
              AND end_date >= $2
          `,
          [employeeId, attendanceDate]
        );

        const approvedLeaves = leaveResult.rows;

        if (approvedLeaves.length > 1) {
          return {
            status: 409,
            body: {
              error:
                "Multiple approved leave requests overlap this date. Resolve the overlapping leave records before submitting an attendance decision.",
            },
          };
        }

        if (approvedLeaves.length === 1) {
          const leave = approvedLeaves[0];

          const isSingleDay =
            String(leave.start_date).slice(0, 10) === attendanceDate &&
            String(leave.end_date).slice(0, 10) === attendanceDate;

          const isValidSingleDayHalfLeave =
            leave.is_half_day === true &&
            isSingleDay &&
            Number(leave.total_days) === 0.5 &&
            ["first_half", "second_half"].includes(
              leave.leave_duration ?? ""
            );

          if (
            leave.is_half_day === true &&
            !isValidSingleDayHalfLeave
          ) {
            return {
              status: 409,
              body: {
                error:
                  "This half-day leave has an ambiguous multi-day or duration pattern. HR review is required before recording attendance.",
              },
            };
          }

          if (!isValidSingleDayHalfLeave) {
            return {
              status: 409,
              body: {
                error:
                  "An approved full-day leave already covers this date. No attendance decision is required.",
              },
            };
          }
        }

        // 7. Enforce the applicable 3-hour HR remark threshold.
        const shiftStartMinutes = getTimeInMinutes(shiftStartTime);
        let shiftEndMinutes = getTimeInMinutes(shiftEndTime);

        if (shiftEndMinutes <= shiftStartMinutes) {
          shiftEndMinutes += 1440;
        }

        let thresholdMinutes = shiftStartMinutes + 180;

        const approvedHalfLeave = approvedLeaves[0];

        if (approvedHalfLeave?.leave_duration === "first_half") {
          const shiftDuration = shiftEndMinutes - shiftStartMinutes;

          thresholdMinutes =
            shiftStartMinutes + Math.floor(shiftDuration / 2) + 180;
        }

        const thresholdTime = getISTDateAtMinutes(
          attendanceDate,
          thresholdMinutes
        );

        if (Date.now() < thresholdTime.getTime()) {
          return {
            status: 403,
            body: {
              error:
                "HR remarks become available only after the applicable 3-hour attendance threshold.",
            },
          };
        }

        // 8. Approved regularization must not conflict with an HR decision.
        const regularizationResult = await client.query(
          `
            SELECT id
            FROM public.attendance_regularizations
            WHERE employee_id = $1
              AND attendance_date = $2
              AND status = 'approved'
            LIMIT 1
          `,
          [employeeId, attendanceDate]
        );

        if (regularizationResult.rows.length > 0) {
          return {
            status: 409,
            body: {
              error:
                "An approved regularization already exists for this date. Review that record instead.",
            },
          };
        }

        // 9. Lock and check any existing attendance record.
        const attendanceResult = await client.query(
          `
            SELECT
              id,
              check_in_time,
              session_check_in_time,
              hr_decision_by,
              is_regularized
            FROM public.attendance_logs
            WHERE employee_id = $1
              AND attendance_date = $2
            LIMIT 1
            FOR UPDATE
          `,
          [employeeId, attendanceDate]
        );

        const existing = attendanceResult.rows[0];

        if (existing?.hr_decision_by) {
          return {
            status: 409,
            body: {
              error:
                "An HR decision has already been saved for this employee and date.",
            },
          };
        }

        if (
          existing?.check_in_time ||
          existing?.session_check_in_time
        ) {
          return {
            status: 409,
            body: {
              error:
                "The employee has already clocked in. Review the existing attendance record instead.",
            },
          };
        }

        if (existing?.is_regularized) {
          return {
            status: 409,
            body: {
              error:
                "This attendance record is regularized. Review the regularization before changing it.",
            },
          };
        }

        // 10. Save decision and audit information.
        const reviewedAt = new Date().toISOString();

        if (existing) {
          const updateResult = await client.query(
            `
              UPDATE public.attendance_logs
              SET
                status = $1,
                hr_decision_by = $2,
                hr_decision_at = $3,
                hr_decision_reason = $4,
                absence_marked_by = CASE WHEN $1 IN ('present', 'half_day') THEN NULL ELSE absence_marked_by END,
                absence_marked_at = CASE WHEN $1 IN ('present', 'half_day') THEN NULL ELSE absence_marked_at END,
                absence_reason = CASE WHEN $1 IN ('present', 'half_day') THEN NULL ELSE absence_reason END
              WHERE id = $5
                AND hr_decision_by IS NULL
                AND check_in_time IS NULL
                AND session_check_in_time IS NULL
                AND is_regularized = false
              RETURNING id
            `,
            [
              status,
              actorId,
              reviewedAt,
              reason,
              existing.id,
            ]
          );

          if (updateResult.rowCount !== 1) {
            return {
              status: 409,
              body: {
                error:
                  "The attendance record changed while saving. Refresh and check the record.",
              },
            };
          }
        } else {
          const insertResult = await client.query(
            `
              INSERT INTO public.attendance_logs (
                employee_id,
                attendance_date,
                status,
                hr_decision_by,
                hr_decision_at,
                hr_decision_reason
              )
              VALUES ($1, $2, $3, $4, $5, $6)
              ON CONFLICT (employee_id, attendance_date) DO NOTHING
              RETURNING id
            `,
            [
              employeeId,
              attendanceDate,
              status,
              actorId,
              reviewedAt,
              reason,
            ]
          );

          if (insertResult.rowCount !== 1) {
            return {
              status: 409,
              body: {
                error:
                  "An attendance record was created simultaneously. Refresh and check the record.",
              },
            };
          }
        }

        if (status === "present" || status === "half_day") {
          await client.query(
            `SELECT public.restore_leave_for_attendance_date($1::uuid, $2::date)`,
            [employeeId, attendanceDate]
          );
        }

        return {
          status: 200,
          body: {
            success: true,
            message: "HR attendance decision saved successfully.",
            decision: {
              employeeId,
              attendanceDate,
              status,
              reason,
              reviewedBy: actorId,
              reviewedAt,
            },
          },
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
    });
  } catch (error) {
    console.error("HR attendance decision API error:", error);

    return errorResponse(
      "Unexpected error while saving the HR decision.",
      500
    );
  }
}
