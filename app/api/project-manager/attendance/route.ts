
import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type AdminClient = Awaited<ReturnType<typeof createAdminClient>>;

type EmployeeRecord = {
  id: string;
  employee_id: string | null;
  first_name: string | null;
  last_name: string | null;
  status: string | null;
  is_reporting_manager: boolean | null;
  is_bench_manager: boolean | null;
  exit_date: string | null;
  planned_last_working_date: string | null;
};

type ProjectAssignment = {
  project_id: string;
  reporting_manager_employee_id: string;
};

type ProjectRecord = {
  id: string;
  name: string | null;
};

type AttendanceRecord = {
  id: string;
  employee_id: string;
  attendance_date: string;
  check_in_time: string | null;
  check_out_time: string | null;
  total_hours: number | null;
  status: string | null;
  is_late: boolean | null;
  is_regularized: boolean | null;
  work_mode: string | null;
};

type WfhRecord = {
  employee_id: string;
  request_date: string;
  status: string | null;
};

type LeaveRecord = {
  employee_id: string;
  start_date: string;
  end_date: string;
  status: string | null;
};

type TimesheetRecord = {
  employee_id: string;
  week_start_date: string;
  status: string | null;
  submitted_at: string | null;
};

function getTodayIndia(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function getWeekStart(date: string): string {
  const parsed = new Date(`${date}T00:00:00`);
  const day = parsed.getDay();
  const difference = day === 0 ? -6 : 1 - day;

  parsed.setDate(parsed.getDate() + difference);

  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const dayOfMonth = String(parsed.getDate()).padStart(2, "0");

  return `${year}-${month}-${dayOfMonth}`;
}

function getFullName(employee: EmployeeRecord): string {
  return (
    `${employee.first_name || ""} ${employee.last_name || ""}`.trim() ||
    "Unknown"
  );
}

function isActiveOnDate(
  employee: EmployeeRecord,
  selectedDate: string
): boolean {
  const status = employee.status?.toLowerCase().trim() || "";

  if (
    [
      "terminated",
      "inactive",
      "laid_off",
      "resigned",
      "terminated_member",
      "resigned_member",
    ].includes(status)
  ) {
    return false;
  }

  const lastWorkingDate =
    employee.planned_last_working_date || employee.exit_date;

  if (lastWorkingDate && lastWorkingDate < selectedDate) {
    return false;
  }

  return true;
}

function isApproved(status: string | null): boolean {
  return [
    "approved",
    "hr_approved",
    "fully_approved",
  ].includes(status?.toLowerCase().trim() || "");
}

function formatTime(value: string | null): string | null {
  if (!value) return null;

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;

  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }

  return String(error);
}

async function verifyProjectManager(
  userId: string,
  admin: AdminClient
) {
  const { data, error } = await admin
    .from("employees")
    .select("id, user_id, is_manager")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;

  return data;
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { success: false, message: "Unauthorized access." },
        { status: 401 }
      );
    }

    const admin = await createAdminClient();

    const currentEmployee = await verifyProjectManager(user.id, admin);

    if (!currentEmployee || currentEmployee.is_manager !== true) {
      return NextResponse.json(
        {
          success: false,
          message: "Project Manager access required.",
        },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);

    const date = searchParams.get("date") || getTodayIndia();
    const selectedProjectId = searchParams.get("projectId") || "";

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json(
        { success: false, message: "Invalid attendance date." },
        { status: 400 }
      );
    }

    // 1. Get active Reporting Manager project assignments.
    const { data: assignmentData, error: assignmentError } = await admin
      .from("project_reporting_managers")
      .select("project_id, reporting_manager_employee_id")
      .eq("is_active", true);

    if (assignmentError) throw assignmentError;

    const assignments = (assignmentData || []) as ProjectAssignment[];

    const assignedProjectIds = [
      ...new Set(assignments.map((item) => item.project_id)),
    ];

    // 2. Get projects assigned to Reporting Managers.
    let projects: ProjectRecord[] = [];

    if (assignedProjectIds.length > 0) {
      const { data, error } = await admin
        .from("projects")
        .select("id, name")
        .in("id", assignedProjectIds)
        .order("name", { ascending: true });

      if (error) throw error;

      projects = (data || []) as ProjectRecord[];
    }

    const projectOptions = projects.map((project) => ({
      id: project.id,
      name: project.name || "Untitled Project",
    }));

    const validProjectIds = new Set(projects.map((item) => item.id));

    const filteredAssignments = assignments.filter(
      (item) =>
        validProjectIds.has(item.project_id) &&
        (!selectedProjectId || item.project_id === selectedProjectId)
    );

    const managerIds = [
      ...new Set(
        filteredAssignments.map(
          (item) => item.reporting_manager_employee_id
        )
      ),
    ];

    // 3. Fetch active Reporting Managers.
    let reportingManagers: EmployeeRecord[] = [];

    if (managerIds.length > 0) {
      const { data, error } = await admin
        .from("employees")
        .select(
          "id, employee_id, first_name, last_name, status, is_reporting_manager, is_bench_manager, exit_date, planned_last_working_date"
        )
        .in("id", managerIds)
        .eq("is_reporting_manager", true);

      if (error) throw error;

      reportingManagers = ((data || []) as EmployeeRecord[]).filter(
        (employee) => isActiveOnDate(employee, date)
      );
    }

    // 4. Fetch active Bench Managers.
    // Bench Managers are employees too, so include their own attendance.
    // They do not need a project assignment to appear here.
    const { data: benchManagerData, error: benchManagerError } = await admin
      .from("employees")
      .select(
        "id, employee_id, first_name, last_name, status, is_reporting_manager, is_bench_manager, exit_date, planned_last_working_date"
      )
      .eq("is_bench_manager", true);

    if (benchManagerError) throw benchManagerError;

    const benchManagers = ((benchManagerData || []) as EmployeeRecord[]).filter(
      (employee) => isActiveOnDate(employee, date)
    );

    // 5. Combine both employee groups without duplicate employee IDs.
    const employeeMap = new Map<string, EmployeeRecord>();

    for (const employee of reportingManagers) {
      employeeMap.set(employee.id, employee);
    }

    for (const employee of benchManagers) {
      const existing = employeeMap.get(employee.id);

      employeeMap.set(employee.id, {
        ...(existing || employee),
        ...employee,
        is_reporting_manager:
          existing?.is_reporting_manager || employee.is_reporting_manager,
        is_bench_manager:
          existing?.is_bench_manager || employee.is_bench_manager,
      });
    }

    const attendanceEmployees = [...employeeMap.values()];
    const employeeIds = attendanceEmployees.map((item) => item.id);

    // 6. Map projects to Reporting Managers.
    const projectByManager = new Map<string, ProjectRecord[]>();

    const activeManagerIds = new Set(
      reportingManagers.map((item) => item.id)
    );

    const visibleAssignments = filteredAssignments.filter((item) =>
      activeManagerIds.has(item.reporting_manager_employee_id)
    );

    for (const assignment of visibleAssignments) {
      const project = projects.find(
        (item) => item.id === assignment.project_id
      );

      if (!project) continue;

      const current =
        projectByManager.get(assignment.reporting_manager_employee_id) || [];

      if (!current.some((item) => item.id === project.id)) {
        current.push(project);
      }

      projectByManager.set(
        assignment.reporting_manager_employee_id,
        current
      );
    }

    // 7. Fetch attendance for Reporting Managers and Bench Managers.
    let attendanceRecords: AttendanceRecord[] = [];

    if (employeeIds.length > 0) {
      const { data, error } = await admin
        .from("attendance_logs")
        .select(
          "id, employee_id, attendance_date, check_in_time, check_out_time, total_hours, status, is_late, is_regularized, work_mode"
        )
        .in("employee_id", employeeIds)
        .eq("attendance_date", date);

      if (error) throw error;

      attendanceRecords = (data || []) as AttendanceRecord[];
    }

    // 8. Fetch WFH requests.
    let wfhRecords: WfhRecord[] = [];

    if (employeeIds.length > 0) {
      const { data, error } = await admin
        .from("wfh_requests")
        .select("employee_id, request_date, status")
        .in("employee_id", employeeIds)
        .eq("request_date", date);

      if (error) throw error;

      wfhRecords = (data || []) as WfhRecord[];
    }

    // 9. Fetch leave requests covering the selected date.
    let leaveRecords: LeaveRecord[] = [];

    if (employeeIds.length > 0) {
      const { data, error } = await admin
        .from("leave_requests")
        .select("employee_id, start_date, end_date, status")
        .in("employee_id", employeeIds)
        .lte("start_date", date)
        .gte("end_date", date);

      if (error) throw error;

      leaveRecords = (data || []) as LeaveRecord[];
    }

    // 10. Fetch submitted weekly timesheets.
    let timesheetRecords: TimesheetRecord[] = [];

    if (employeeIds.length > 0) {
      const { data, error } = await admin
        .from("employee_timesheets")
        .select("employee_id, week_start_date, status, submitted_at")
        .in("employee_id", employeeIds)
        .eq("week_start_date", getWeekStart(date))
        .eq("status", "submitted");

      if (error) throw error;

      timesheetRecords = (data || []) as TimesheetRecord[];
    }

    // 11. Build attendance rows for both employee groups.
    const attendance = attendanceEmployees
      .map((employee) => {
        const log = attendanceRecords.find(
          (item) => item.employee_id === employee.id
        );

        const wfh = wfhRecords.find(
          (item) => item.employee_id === employee.id
        );

        const leave = leaveRecords.find(
          (item) =>
            item.employee_id === employee.id && isApproved(item.status)
        );

        const approvedWfh = wfh ? isApproved(wfh.status) : false;

        let status = "Absent";

        if (leave) {
          status = "Leave";
        } else if (log) {
          status =
            log.is_late || log.status?.toLowerCase() === "late"
              ? "Late"
              : "Present";
        } else if (approvedWfh) {
          status = "WFH";
        } else if (wfh) {
          status = "WFH Pending";
        }

        const employeeProjects = projectByManager.get(employee.id) || [];

        const submittedTimesheet = timesheetRecords.some(
          (item) => item.employee_id === employee.id
        );

        const isBenchManager = employee.is_bench_manager === true;
        const isReportingManager = employee.is_reporting_manager === true;

        return {
          id: employee.id,
          employeeUuid: employee.id,
          employee: getFullName(employee),
          employeeId: employee.employee_id || "Not Set",
          employeeType:
            isBenchManager && isReportingManager
              ? "Reporting Manager / Bench Manager"
              : isBenchManager
                ? "Bench Manager"
                : "Reporting Manager",
          isBenchManager,
          isReportingManager,
          date,
          projectId: employeeProjects[0]?.id || null,
          projectName:
            employeeProjects
              .map((item) => item.name || "Untitled Project")
              .join(", ") ||
            (isBenchManager ? "Bench Management" : "Not Assigned"),
          projects: employeeProjects.map((item) => ({
            id: item.id,
            name: item.name || "Untitled Project",
          })),
          checkIn: log?.check_in_time || null,
          checkOut: log?.check_out_time || null,
          checkInFormatted: formatTime(log?.check_in_time || null),
          checkOutFormatted: formatTime(log?.check_out_time || null),
          workingHours: log?.total_hours ?? 0,
          status,
          workMode: log?.work_mode || (approvedWfh ? "WFH" : "WFO"),
          isLate: Boolean(log?.is_late),
          isRegularized: Boolean(log?.is_regularized),
          wfhRequestStatus: wfh?.status || null,
          leaveApproved: Boolean(leave),
          timesheetSubmitted: submittedTimesheet,
        };
      })
      .sort((a, b) => a.employee.localeCompare(b.employee));

    return NextResponse.json({
      success: true,
      date,
      weekStartDate: getWeekStart(date),
      selectedProjectId,
      projects: projectOptions,
      totalReportingManagers: attendance.filter(
        (item) => item.isReportingManager
      ).length,
      totalBenchManagers: attendance.filter(
        (item) => item.isBenchManager
      ).length,
      totalEmployees: attendance.length,
      presentCount: attendance.filter(
        (item) => item.status === "Present"
      ).length,
      lateCount: attendance.filter(
        (item) => item.status === "Late"
      ).length,
      absentCount: attendance.filter(
        (item) => item.status === "Absent"
      ).length,
      leaveCount: attendance.filter(
        (item) => item.status === "Leave"
      ).length,
      wfhCount: attendance.filter(
        (item) => item.status === "WFH"
      ).length,
      pendingWfhCount: attendance.filter(
        (item) => item.status === "WFH Pending"
      ).length,
      attendance,
    });
  } catch (error: unknown) {
    console.error("Project Manager Attendance API Error:", error);

    return NextResponse.json(
      {
        success: false,
        message: getErrorMessage(error),
      },
      { status: 500 }
    );
  }
}
