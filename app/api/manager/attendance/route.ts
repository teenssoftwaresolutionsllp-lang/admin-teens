
import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type TeamMember = {
  id: string;
  user_id: string | null;
  employee_id: string | null;
  first_name: string | null;
  last_name: string | null;
  status: string | null;
  exit_date: string | null;
  planned_last_working_date: string | null;
  project_id: string;
};

type ProjectRecord = {
  id: string;
  name: string;
};

type ProjectSummary = {
  projectId: string;
  projectName: string;
  employeeCount: number;
};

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
      "laid_off",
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
// GET EMPLOYEE NAME
// ======================================================

function getEmployeeName(employee: TeamMember) {
  const name = [
    employee.first_name,
    employee.last_name,
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  return name || employee.employee_id || "Unknown employee";
}

// ======================================================
// GET MANAGER ATTENDANCE
// ======================================================

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const admin = await createAdminClient();

    // ==================================================
    // 1. AUTHENTICATION
    // ==================================================

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        {
          success: false,
          error: "Unauthorized. Please log in again.",
          projects: [],
          attendance: [],
        },
        { status: 401 }
      );
    }

    // ==================================================
    // 2. MANAGER DETAILS
    // ==================================================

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
          projects: [],
          attendance: [],
        },
        { status: 500 }
      );
    }

    if (!manager || manager.is_reporting_manager !== true) {
      return NextResponse.json(
        {
          success: false,
          error: "You are not authorized as a reporting manager.",
          projects: [],
          attendance: [],
        },
        { status: 403 }
      );
    }

    // ==================================================
    // 3. SELECTED DATE AND PROJECT
    // ==================================================

    const requestedDate =
      request.nextUrl.searchParams.get("date");

    const selectedProjectId =
      request.nextUrl.searchParams.get("projectId");

    const selectedDate = requestedDate || getIndiaDate();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid date. Use YYYY-MM-DD.",
          projects: [],
          attendance: [],
        },
        { status: 400 }
      );
    }

    const parsedDate = new Date(
      `${selectedDate}T00:00:00.000Z`
    );

    if (
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== selectedDate
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid calendar date.",
          projects: [],
          attendance: [],
        },
        { status: 400 }
      );
    }

    const weekStartDate = getWeekStartDate(selectedDate);

    // ==================================================
    // 4. FETCH DIRECT TEAM MEMBERS WITH PROJECT ASSIGNMENT
    // ==================================================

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
        planned_last_working_date,
        project_id
      `)
      .eq("reporting_manager_id", manager.id)
      .not("project_id", "is", null);

    if (teamError) {
      console.error("Manager team lookup error:", teamError);

      return NextResponse.json(
        {
          success: false,
          error: "Unable to fetch assigned team members.",
          projects: [],
          attendance: [],
        },
        { status: 500 }
      );
    }

    // Keep only eligible employees.
    const eligibleTeamMembers = (
      (team || []) as TeamMember[]
    ).filter((employee) =>
      isEligibleEmployee(employee, selectedDate)
    );

    // ==================================================
    // 5. FETCH PROJECT NAMES
    // ==================================================

    const projectIds = Array.from(
      new Set(
        eligibleTeamMembers
          .map((employee) => employee.project_id)
          .filter(Boolean)
      )
    );

    let projectRecords: ProjectRecord[] = [];

    if (projectIds.length > 0) {
      const {
        data: projectsData,
        error: projectsError,
      } = await admin
        .from("projects")
        .select("id, name")
        .in("id", projectIds);

      if (projectsError) {
        console.error(
          "Project lookup error:",
          projectsError
        );

        return NextResponse.json(
          {
            success: false,
            error: "Unable to fetch project details.",
            projects: [],
            attendance: [],
          },
          { status: 500 }
        );
      }

      projectRecords = (projectsData || []) as ProjectRecord[];
    }

    const projectMap = new Map<string, ProjectRecord>(
      projectRecords.map((project) => [
        project.id,
        project,
      ])
    );

    // ==================================================
    // 6. BUILD PROJECT-WISE EMPLOYEE COUNTS
    // ==================================================

    const projectCountMap = new Map<
      string,
      ProjectSummary
    >();

    eligibleTeamMembers.forEach((employee) => {
      const projectId = employee.project_id;
      const project = projectMap.get(projectId);

      const projectName =
        project?.name?.trim() || "Unknown Project";

      const existing = projectCountMap.get(projectId);

      if (existing) {
        existing.employeeCount += 1;
      } else {
        projectCountMap.set(projectId, {
          projectId,
          projectName,
          employeeCount: 1,
        });
      }
    });

    const projects = Array.from(
      projectCountMap.values()
    ).sort((a, b) =>
      a.projectName.localeCompare(b.projectName)
    );

    // ==================================================
    // 7. FILTER EMPLOYEES BY SELECTED PROJECT
    // ==================================================

    const teamMembers = selectedProjectId
      ? eligibleTeamMembers.filter(
          (employee) =>
            employee.project_id === selectedProjectId
        )
      : eligibleTeamMembers;

    const employeeIds = teamMembers.map(
      (employee) => employee.id
    );

    // ==================================================
    // 8. EMPTY TEAM RESPONSE
    // ==================================================

    if (employeeIds.length === 0) {
      return NextResponse.json(
        {
          success: true,
          date: selectedDate,
          weekStartDate,
          selectedProjectId,
          projects,
          totalProjectCount: projects.length,
          totalAssignedEmployeeCount:
            eligibleTeamMembers.length,
          teamCount: 0,
          attendance: [],
          presentCount: 0,
          pendingCount: 0,
          absentCount: 0,
          leaveCount: 0,
          wfhCount: 0,
        },
        {
          headers: {
            "Cache-Control":
              "no-store, no-cache, must-revalidate",
          },
        }
      );
    }

    // ==================================================
    // 9. FETCH ATTENDANCE LOGS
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
          projects,
          attendance: [],
        },
        { status: 500 }
      );
    }

    // ==================================================
    // 10. FETCH WFH REQUESTS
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
          projects,
          attendance: [],
        },
        { status: 500 }
      );
    }

    // ==================================================
    // 11. FETCH APPROVED LEAVES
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
          projects,
          attendance: [],
        },
        { status: 500 }
      );
    }

    // ==================================================
    // 12. FETCH SUBMITTED WEEKLY TIMESHEETS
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
          projects,
          attendance: [],
        },
        { status: 500 }
      );
    }

    // ==================================================
    // 13. CREATE LOOKUP MAPS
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
    // 14. BUILD TEAM ATTENDANCE
    // ==================================================

    const today = getIndiaDate();

    const attendance = teamMembers.map((employee) => {
      const log = attendanceByEmployee.get(employee.id);
      const wfh = wfhByEmployee.get(employee.id);

      const employeeName = getEmployeeName(employee);

      const rawStatus = normalizeStatus(log?.status);
      const wfhStatus = normalizeStatus(wfh?.status);

      const workMode = log?.work_mode || null;

      const project = projectMap.get(employee.project_id);

      const projectName =
        project?.name?.trim() || "Unknown Project";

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

      // 1. EMPLOYEE LOGGED IN
      if (hasCheckedIn) {
        if (hasCheckedOut && hasSubmittedTimesheet) {
          status = "Present";
        } else {
          status = "Pending";
        }
      }

      // 2. APPROVED LEAVE
      else if (hasApprovedLeave) {
        status = "On Leave";
      }

      // 3. EXISTING ATTENDANCE STATUSES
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

      // 4. APPROVED WFH
      else if (hasApprovedWfh) {
        status = "WFH";
      }

      // 5. PAST DATE WITH NO ATTENDANCE
      else if (selectedDate < today) {
        status = "Absent";
      }

      // 6. TODAY OR FUTURE DATE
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

        employee: employeeName,

        employeeId: employee.employee_id || "-",

        // Assigned project information.
        projectId: employee.project_id,
        projectName,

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
    // 15. CALCULATE ATTENDANCE COUNTS
    // ==================================================

    const presentCount = attendance.filter(
      (item) => item.status === "Present"
    ).length;

    const pendingCount = attendance.filter(
      (item) =>
        item.status === "Pending" ||
        item.status === "Not Checked In"
    ).length;

    const absentCount = attendance.filter(
      (item) => item.status === "Absent"
    ).length;

    const leaveCount = attendance.filter(
      (item) => item.status === "On Leave"
    ).length;

    const wfhCount = attendance.filter(
      (item) => item.status === "WFH"
    ).length;

    // ==================================================
    // 16. RESPONSE
    // ==================================================

    return NextResponse.json(
      {
        success: true,
        date: selectedDate,
        weekStartDate,

        selectedProjectId,

        // All project counts, regardless of selected filter.
        projects,
        totalProjectCount: projects.length,
        totalAssignedEmployeeCount:
          eligibleTeamMembers.length,

        // Attendance for selected project or all projects.
        teamCount: teamMembers.length,

        presentCount,
        pendingCount,
        absentCount,
        leaveCount,
        wfhCount,

        attendance,
      },
      {
        headers: {
          "Cache-Control":
            "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (error: unknown) {
    console.error("Manager attendance API error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Internal server error.",
        projects: [],
        attendance: [],
      },
      { status: 500 }
    );
  }
}
