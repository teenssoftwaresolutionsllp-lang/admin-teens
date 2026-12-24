import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function getIndiaDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function getWeekStartDate(dateString: string) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = date.getUTCDay();
  const difference = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  date.setUTCDate(date.getUTCDate() - difference);

  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function formatTime(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";

  return date.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function calculateHours(
  checkIn?: string | null,
  checkOut?: string | null,
  storedHours?: number | null
) {
  if (
    storedHours !== null &&
    storedHours !== undefined &&
    Number.isFinite(Number(storedHours))
  ) {
    return Number(storedHours);
  }

  if (!checkIn) return 0;

  const start = new Date(checkIn).getTime();
  const end = checkOut ? new Date(checkOut).getTime() : Date.now();

  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return 0;
  }

  return Number(((end - start) / 3600000).toFixed(2));
}

function normalizeStatus(value?: string | null) {
  return (value || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function isEligibleEmployee(
  employee: {
    status?: string | null;
    planned_last_working_date?: string | null;
    exit_date?: string | null;
  },
  selectedDate: string
) {
  const employeeStatus = normalizeStatus(employee.status);

  if (
    [
      "terminated",
      "resigned",
      "inactive",
      "terminated_member",
      "resigned_member",
    ].includes(employeeStatus)
  ) {
    return false;
  }

  const lastWorkingDate =
    employee.planned_last_working_date || employee.exit_date;

  if (
    lastWorkingDate &&
    selectedDate > String(lastWorkingDate).slice(0, 10)
  ) {
    return false;
  }

  return true;
}

function isFullyApprovedLeave(status?: string | null) {
  return [
    "approved",
    "hr_approved",
    "fully_approved",
  ].includes(normalizeStatus(status));
}

export async function GET(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const accessToken = cookieStore.get("hrms_access_token")?.value;

    if (
      !accessToken ||
      !(await verifyCognitoAccessToken(accessToken))
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Unauthorized. Please log in again.",
        },
        { status: 401 }
      );
    }

    const requestedDate = request.nextUrl.searchParams.get("date");
    const selectedDate = requestedDate || getIndiaDate();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid date. Use YYYY-MM-DD.",
        },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const managerResult = await client.query(
          `SELECT id, user_id, is_bench_manager
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId]
        );

        const manager = managerResult.rows[0];

        if (!manager || manager.is_bench_manager !== true) {
          return { accessDenied: true as const };
        }

        const weekStartDate = getWeekStartDate(selectedDate);

        const teamResult = await client.query(
          `SELECT
             id, user_id, employee_id, first_name, last_name,
             status, exit_date, planned_last_working_date
           FROM public.employees
           WHERE reporting_manager_id IS NULL
             AND COALESCE(is_reporting_manager, FALSE) = FALSE
             AND COALESCE(is_manager, FALSE) = FALSE
             AND COALESCE(is_bench_manager, FALSE) = FALSE`
        );

        const teamMembers = teamResult.rows.filter((employee: any) =>
          isEligibleEmployee(employee, selectedDate)
        );

        const employeeIds = teamMembers.map((employee: any) => employee.id);

        if (employeeIds.length === 0) {
          return {
            accessDenied: false as const,
            date: selectedDate,
            weekStartDate,
            teamCount: 0,
            attendance: [],
          };
        }

        const attendanceResult = await client.query(
          `SELECT
             id, employee_id, attendance_date, check_in_time,
             check_out_time, total_hours, status, is_late,
             is_regularized, work_mode
           FROM public.attendance_logs
           WHERE employee_id = ANY($1::uuid[])
             AND attendance_date = $2`,
          [employeeIds, selectedDate]
        );

        const wfhResult = await client.query(
          `SELECT id, employee_id, request_date, status
           FROM public.wfh_requests
           WHERE employee_id = ANY($1::uuid[])
             AND request_date = $2`,
          [employeeIds, selectedDate]
        );

        const leaveResult = await client.query(
          `SELECT id, employee_id, start_date, end_date, status
           FROM public.leave_requests
           WHERE employee_id = ANY($1::uuid[])
             AND start_date <= $2
             AND end_date >= $2`,
          [employeeIds, selectedDate]
        );

        const timesheetResult = await client.query(
          `SELECT id, employee_id, week_start_date, status, submitted_at
           FROM public.employee_timesheets
           WHERE employee_id = ANY($1::uuid[])
             AND week_start_date = $2
             AND status = 'submitted'`,
          [employeeIds, weekStartDate]
        );

        const attendanceByEmployee = new Map<string, any>();
        for (const log of attendanceResult.rows) {
          attendanceByEmployee.set(log.employee_id, log);
        }

        const wfhByEmployee = new Map<string, any>();
        for (const wfh of wfhResult.rows) {
          wfhByEmployee.set(wfh.employee_id, wfh);
        }

        const approvedLeaveEmployeeIds = new Set<string>();
        for (const leave of leaveResult.rows) {
          if (isFullyApprovedLeave(leave.status)) {
            approvedLeaveEmployeeIds.add(leave.employee_id);
          }
        }

        const submittedTimesheetEmployeeIds = new Set<string>();
        for (const timesheet of timesheetResult.rows) {
          submittedTimesheetEmployeeIds.add(timesheet.employee_id);
        }

        const today = getIndiaDate();

        const attendance = teamMembers.map((employee: any) => {
          const log = attendanceByEmployee.get(employee.id);
          const wfh = wfhByEmployee.get(employee.id);

          const employeeName = [
            employee.first_name,
            employee.last_name,
          ]
            .filter(Boolean)
            .join(" ")
            .trim();

          const rawStatus = normalizeStatus(log?.status);
          const wfhStatus = normalizeStatus(wfh?.status);
          const workMode = log?.work_mode || null;

          const hasApprovedLeave =
            approvedLeaveEmployeeIds.has(employee.id);

          const hasApprovedWfh = [
            "approved",
            "hr_approved",
          ].includes(wfhStatus);

          const hasCheckedIn = Boolean(log?.check_in_time);
          const hasCheckedOut = Boolean(log?.check_out_time);

          const hasSubmittedTimesheet =
            submittedTimesheetEmployeeIds.has(employee.id);

          let status = "Not Checked In";

          if (hasCheckedIn) {
            status =
              hasCheckedOut && hasSubmittedTimesheet
                ? "Present"
                : "Pending";
          } else if (hasApprovedLeave) {
            status = "On Leave";
          } else if (rawStatus === "half_day") {
            status = "Half Day";
          } else if (
            rawStatus === "absent" ||
            rawStatus === "leave" ||
            rawStatus === "on_leave"
          ) {
            status = rawStatus === "absent" ? "Absent" : "On Leave";
          } else if (hasApprovedWfh) {
            status = "WFH";
          } else if (selectedDate < today) {
            status = "Absent";
          } else {
            status = "Not Checked In";
          }

          const hours = calculateHours(
            log?.check_in_time,
            log?.check_out_time,
            log?.total_hours
          );

          return {
            id: log?.id || employee.id,
            employeeUuid: employee.id,
            employee:
              employeeName || employee.employee_id || "Unknown employee",
            employeeId: employee.employee_id || "-",
            date: selectedDate,
            checkIn: log?.check_in_time || null,
            checkOut: log?.check_out_time || null,
            checkInFormatted: formatTime(log?.check_in_time),
            checkOutFormatted: formatTime(log?.check_out_time),
            workingHours: hours,
            status,
            workMode: workMode || (hasApprovedWfh ? "WFH" : "WFO"),
            isLate: Boolean(log?.is_late),
            isRegularized: Boolean(log?.is_regularized),
            wfhRequestStatus: wfh?.status || null,
            leaveApproved: hasApprovedLeave,
            timesheetSubmitted: hasSubmittedTimesheet,
          };
        });

        return {
          accessDenied: false as const,
          date: selectedDate,
          weekStartDate,
          teamCount: teamMembers.length,
          attendance,
        };
      }
    );

    if (result.accessDenied) {
      return NextResponse.json(
        {
          success: false,
          error: "You are not authorized as a bench manager.",
        },
        { status: 403 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        date: result.date,
        weekStartDate: result.weekStartDate,
        teamCount: result.teamCount,
        attendance: result.attendance,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (error) {
    console.error("Manager attendance API error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Internal server error.",
      },
      { status: 500 }
    );
  }
}
