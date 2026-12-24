import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";
import { getBenchEffectiveDates } from "@/lib/bench-manager";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// ======================================================
// DATE HELPERS
// ======================================================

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

// ======================================================
// ATTENDANCE HELPERS
// ======================================================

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

  const end = checkOut
    ? new Date(checkOut).getTime()
    : Date.now();

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end < start
  ) {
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

// ======================================================
// EMPLOYEE ELIGIBILITY
// ======================================================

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
    employee.planned_last_working_date ||
    employee.exit_date;

  if (
    lastWorkingDate &&
    selectedDate > String(lastWorkingDate).slice(0, 10)
  ) {
    return false;
  }

  return true;
}

// ======================================================
// APPROVED LEAVE CHECK
// ======================================================

function isFullyApprovedLeave(status?: string | null) {
  const value = normalizeStatus(status);

  return [
    "approved",
    "hr_approved",
    "fully_approved",
  ].includes(value);
}

// ======================================================
// GET MANAGER ATTENDANCE
// ======================================================

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const admin = await createAdminClient();

    // AUTHENTICATION
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        {
          success: false,
          error: "Unauthorized. Please log in again.",
        },
        { status: 401 }
      );
    }

    // MANAGER DETAILS
    const { data: manager, error: managerError } = await admin
      .from("employees")
      .select("id, user_id, is_bench_manager")
      .eq("user_id", user.id)
      .maybeSingle();


    if (managerError) {
      console.error("Manager lookup error:", managerError);

      return NextResponse.json(
        {
          success: false,
          error: "Unable to find manager profile.",
        },
        { status: 500 }
      );
    }

    if (!manager || manager.is_bench_manager !== true) {
      return NextResponse.json(
        {
          success: false,
          error: "You are not authorized as a bench manager.",
        },
        { status: 403 }
      );
    }

    // SELECTED DATE
    const requestedDate =
      request.nextUrl.searchParams.get("date");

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

    // MONDAY OF SELECTED WEEK
    const weekStartDate = getWeekStartDate(selectedDate);

    // ==================================================
    // FETCH DIRECT TEAM
    // ==================================================

    const { data: rawTeam, error: teamError } = await admin
      .from("employees")
      .select(`
        id,
        user_id,
        employee_id,
        first_name,
        last_name,
        status,
        exit_date,
        planned_last_working_date,
        joining_date,
        created_at
      `)
      .is("reporting_manager_id", null)
      .or("is_reporting_manager.is.null,is_reporting_manager.eq.false")
      .or("is_manager.is.null,is_manager.eq.false")
      .or("is_bench_manager.is.null,is_bench_manager.eq.false");

    const benchStartMap = await getBenchEffectiveDates(
      admin,
      (rawTeam || []).map((e) => e.id)
    );

    const team = (rawTeam || []).filter((emp) => {
      const benchStart = benchStartMap.get(emp.id);
      if (benchStart) {
        return selectedDate >= benchStart;
      }
      const joinedOn =
        emp.joining_date ||
        (emp.created_at
          ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
              new Date(emp.created_at)
            )
          : null);
      return Boolean(joinedOn && selectedDate >= joinedOn);
    });

    if (teamError) {
      console.error("Manager team lookup error:", teamError);

      return NextResponse.json(
        {
          success: false,
          error: "Unable to fetch assigned team members.",
        },
        { status: 500 }
      );
    }

    const teamMembers = (team || []).filter((employee) =>
      isEligibleEmployee(employee, selectedDate)
    );

    const employeeIds = teamMembers.map(
      (employee) => employee.id
    );

    if (employeeIds.length === 0) {
      return NextResponse.json(
        {
          success: true,
          date: selectedDate,
          teamCount: 0,
          attendance: [],
        },
        {
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate",
          },
        }
      );
    }

    // ==================================================
    // FETCH ATTENDANCE LOGS
    // ==================================================

    const {
      data: attendanceLogs,
      error: attendanceError,
    } = await admin
      .from("attendance_logs")
      .select(`
        id,
        employee_id,
        attendance_date,
        check_in_time,
        check_out_time,
        total_hours,
        status,
        is_late,
        is_regularized,
        work_mode
      `)
      .in("employee_id", employeeIds)
      .eq("attendance_date", selectedDate);

    if (attendanceError) {
      console.error("Attendance query error:", attendanceError);

      return NextResponse.json(
        {
          success: false,
          error: "Unable to fetch attendance records.",
        },
        { status: 500 }
      );
    }

    // ==================================================
    // FETCH WFH REQUESTS
    // ==================================================

    const {
      data: wfhRequests,
      error: wfhError,
    } = await admin
      .from("wfh_requests")
      .select("id, employee_id, request_date, status")
      .in("employee_id", employeeIds)
      .eq("request_date", selectedDate);

    if (wfhError) {
      console.error("WFH query error:", wfhError);

      return NextResponse.json(
        {
          success: false,
          error: "Unable to fetch WFH requests.",
        },
        { status: 500 }
      );
    }

    // ==================================================
    // FETCH APPROVED LEAVES
    // ==================================================

    const {
      data: leaveRequests,
      error: leaveError,
    } = await admin
      .from("leave_requests")
      .select(`
        id,
        employee_id,
        start_date,
        end_date,
        status
      `)
      .in("employee_id", employeeIds)
      .lte("start_date", selectedDate)
      .gte("end_date", selectedDate);

    if (leaveError) {
      console.error("Manager leave query error:", leaveError);

      return NextResponse.json(
        {
          success: false,
          error: "Unable to fetch approved leave records.",
        },
        { status: 500 }
      );
    }

    // ==================================================
    // FETCH SUBMITTED WEEKLY TIMESHEETS
    // ==================================================

    const {
      data: submittedTimesheets,
      error: timesheetError,
    } = await admin
      .from("employee_timesheets")
      .select(`
        id,
        employee_id,
        week_start_date,
        status,
        submitted_at
      `)
      .in("employee_id", employeeIds)
      .eq("week_start_date", weekStartDate)
      .eq("status", "submitted");

    if (timesheetError) {
      console.error(
        "Manager timesheet query error:",
        timesheetError
      );

      return NextResponse.json(
        {
          success: false,
          error: "Unable to fetch submitted timesheets.",
        },
        { status: 500 }
      );
    }

    // ==================================================
    // CREATE LOOKUP MAPS
    // ==================================================

    const attendanceByEmployee = new Map<
      string,
      NonNullable<typeof attendanceLogs>[number]
    >();

    for (const log of attendanceLogs || []) {
      attendanceByEmployee.set(log.employee_id, log);
    }

    const wfhByEmployee = new Map<
      string,
      NonNullable<typeof wfhRequests>[number]
    >();

    for (const request of wfhRequests || []) {
      wfhByEmployee.set(request.employee_id, request);
    }

    const approvedLeaveEmployeeIds = new Set<string>();

    for (const leave of leaveRequests || []) {
      if (isFullyApprovedLeave(leave.status)) {
        approvedLeaveEmployeeIds.add(leave.employee_id);
      }
    }

    const submittedTimesheetEmployeeIds = new Set<string>();

    for (const timesheet of submittedTimesheets || []) {
      submittedTimesheetEmployeeIds.add(timesheet.employee_id);
    }

    // ==================================================
    // BUILD TEAM ATTENDANCE
    // ==================================================

    const today = getIndiaDate();

    const attendance = teamMembers.map((employee) => {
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

      // ----------------------------------------------
      // 1. Employee logged in
      // ----------------------------------------------

      if (hasCheckedIn) {
        // Present only after checkout AND timesheet submission.
        if (hasCheckedOut && hasSubmittedTimesheet) {
          status = "Present";
        } else {
          status = "Pending";
        }
      }

      // ----------------------------------------------
      // 2. Approved leave, no attendance login
      // ----------------------------------------------

      else if (hasApprovedLeave) {
        status = "On Leave";
      }

      // ----------------------------------------------
      // 3. Existing attendance statuses
      // ----------------------------------------------

      else if (rawStatus === "half_day") {
        status = "Half Day";
      } else if (
        rawStatus === "absent" ||
        rawStatus === "leave" ||
        rawStatus === "on_leave"
      ) {
        status =
          rawStatus === "absent" ? "Absent" : "On Leave";
      }

      // ----------------------------------------------
      // 4. Approved WFH
      // ----------------------------------------------

      else if (hasApprovedWfh) {
        status = "WFH";
      }

      // ----------------------------------------------
      // 5. Past date with no attendance
      // ----------------------------------------------

      else if (selectedDate < today) {
        status = "Absent";
      }

      // ----------------------------------------------
      // 6. Today or future date
      // ----------------------------------------------

      else {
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
          employeeName ||
          employee.employee_id ||
          "Unknown employee",

        employeeId: employee.employee_id || "-",

        date: selectedDate,

        checkIn: log?.check_in_time || null,

        checkOut: log?.check_out_time || null,

        checkInFormatted: formatTime(log?.check_in_time),

        checkOutFormatted: formatTime(log?.check_out_time),

        workingHours: hours,

        status,

        workMode:
          workMode || (hasApprovedWfh ? "WFH" : "WFO"),

        isLate: Boolean(log?.is_late),

        isRegularized: Boolean(log?.is_regularized),

        wfhRequestStatus: wfh?.status || null,

        leaveApproved: hasApprovedLeave,

        timesheetSubmitted: hasSubmittedTimesheet,
      };
    });

    // ==================================================
    // RESPONSE
    // ==================================================

    return NextResponse.json(
      {
        success: true,
        date: selectedDate,
        weekStartDate,
        teamCount: teamMembers.length,
        attendance,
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