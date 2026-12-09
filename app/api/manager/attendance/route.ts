
import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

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

// Check whether an employee is eligible for attendance.
function isEligibleEmployee(
  employee: {
    status?: string | null;
    planned_last_working_date?: string | null;
    exit_date?: string | null;
  },
  selectedDate: string
) {
  const employeeStatus = normalizeStatus(employee.status);

  // Exclude employees whose employment has ended.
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

  // Use planned last working date first.
  // Fall back to exit date when planned date is not available.
  const lastWorkingDate =
    employee.planned_last_working_date ||
    employee.exit_date;

  // Keep employee through the last working date.
  // Exclude employee from the following day.
  if (
    lastWorkingDate &&
    selectedDate > lastWorkingDate
  ) {
    return false;
  }

  return true;
}

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const admin = await createAdminClient();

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

    // Find reporting manager profile.
    const { data: manager, error: managerError } = await admin
      .from("employees")
      .select("id, user_id, is_reporting_manager")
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

    if (!manager || manager.is_reporting_manager !== true) {
      return NextResponse.json(
        {
          success: false,
          error: "You are not authorized as a reporting manager.",
        },
        { status: 403 }
      );
    }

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

    // Fetch only this manager's direct team.
    const { data: team, error: teamError } = await admin
      .from("employees")
      .select(`
        id,
        user_id,
        employee_id,
        first_name,
        last_name,
        status,
        exit_date,
        planned_last_working_date
      `)
      .eq("reporting_manager_id", manager.id);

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

    // Exclude terminated, resigned and employees
    // whose last working date has passed.
    const teamMembers = (team || []).filter((employee) =>
      isEligibleEmployee(employee, selectedDate)
    );

    const employeeIds = teamMembers.map(
      (employee) => employee.id
    );

    // Return empty result when no eligible employees exist.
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
            "Cache-Control":
              "no-store, no-cache, must-revalidate",
          },
        }
      );
    }

    // Fetch attendance records for eligible employees only.
    const { data: attendanceLogs, error: attendanceError } =
      await admin
        .from("attendance_logs")
        .select(
          `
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
        `
        )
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

    // Fetch WFH requests for eligible employees only.
    const { data: wfhRequests, error: wfhError } =
      await admin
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

    // Create attendance lookup.
    const attendanceByEmployee = new Map<
      string,
      NonNullable<typeof attendanceLogs>[number]
    >();

    for (const log of attendanceLogs || []) {
      attendanceByEmployee.set(log.employee_id, log);
    }

    // Create WFH lookup.
    const wfhByEmployee = new Map<
      string,
      NonNullable<typeof wfhRequests>[number]
    >();

    for (const request of wfhRequests || []) {
      wfhByEmployee.set(request.employee_id, request);
    }

    const today = getIndiaDate();

    // Build attendance response for eligible employees only.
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

      const isApprovedWfh = [
        "approved",
        "hr_approved",
      ].includes(wfhStatus);

      let status = "Not Checked In";

      if (
        rawStatus === "leave" ||
        rawStatus === "on_leave"
      ) {
        status = "Leave";
      } else if (rawStatus === "absent") {
        status = "Absent";
      } else if (rawStatus === "half_day") {
        status = "Half Day";
      } else if (
        workMode?.toLowerCase() === "wfh" ||
        (isApprovedWfh && !log?.check_in_time)
      ) {
        status = "WFH";
      } else if (log?.check_in_time) {
        status = "Present";
      } else if (isApprovedWfh) {
        status = "WFH";
      } else if (selectedDate < today) {
        status = "Absent";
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
          workMode || (isApprovedWfh ? "WFH" : "WFO"),
        isLate: Boolean(log?.is_late),
        isRegularized: Boolean(log?.is_regularized),
        wfhRequestStatus: wfh?.status || null,
      };
    });

    return NextResponse.json(
      {
        success: true,
        date: selectedDate,
        teamCount: teamMembers.length,
        attendance,
      },
      {
        headers: {
          "Cache-Control":
            "no-store, no-cache, must-revalidate",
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
