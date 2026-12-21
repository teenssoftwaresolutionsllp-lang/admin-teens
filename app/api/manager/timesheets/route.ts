
import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type TeamMember = {
  id: string;
  user_id?: string | null;
  first_name: string | null;
  last_name: string | null;
  employee_id: string | null;
  project_id: string;
};

type ProjectRecord = {
  id: string;
  name: string;
  status?: string | null;
};

type ProjectSummary = {
  projectId: string;
  projectName: string;
  employeeCount: number;
};

type TimesheetEntry = {
  id?: string | number;
  task?: string;
  description?: string;
  projectId?: string | number;
  project?: string;
  projectName?: string;
  billable?: boolean;
  hours?: Record<string, number | string>;
  statusByWeek?: Record<string, string>;
  [key: string]: unknown;
};

type TimesheetData = {
  entries?: TimesheetEntry[];
  submittedDates?: string[];
  [key: string]: unknown;
};

type TimesheetRecord = {
  id: string;
  employee_id: string;
  week_start_date: string;
  timesheet_data: TimesheetData | null;
  status: string;
  submitted_at: string | null;
  manager_comments?: string | null;
  created_at?: string;
  updated_at?: string;
};

type DailySubmissionStatus = {
  date: string;
  submitted: boolean;
  hours: number;
};

type EmployeeSubmissionStatus = {
  employeeUuid: string;
  employeeId: string;
  employee: string;
  projectId: string;
  projectName: string;
  timesheetId: string | null;
  status: "Submitted" | "Not Submitted";
  submitted: boolean;
  submittedDates: string[];
  submittedHours: number;
  dailyStatuses: DailySubmissionStatus[];
};

function jsonResponse(
  data: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control":
        "no-store, no-cache, must-revalidate, proxy-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    },
  });
}

// =====================================================
// DATE HELPERS
// =====================================================

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

function isMonday(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  return date.getUTCDay() === 1;
}

function getMonday(dateValue: string) {
  const date = new Date(`${dateValue}T00:00:00.000Z`);

  const day = date.getUTCDay();
  const difference = day === 0 ? -6 : 1 - day;

  date.setUTCDate(date.getUTCDate() + difference);

  return date.toISOString().slice(0, 10);
}

function getWeekDates(weekStartDate: string) {
  const start = new Date(
    `${weekStartDate}T00:00:00.000Z`
  );

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(date.getUTCDate() + index);

    return date.toISOString().slice(0, 10);
  });
}

function getTodayIndia() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// =====================================================
// EMPLOYEE HELPERS
// =====================================================

function getEmployeeName(employee: TeamMember) {
  const fullName = [
    employee.first_name,
    employee.last_name,
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  return fullName || employee.employee_id || "Employee";
}

// =====================================================
// TIMESHEET DISPLAY HELPERS
// =====================================================

function getDisplayProject(entry: TimesheetEntry) {
  if (
    typeof entry.projectName === "string" &&
    entry.projectName.trim()
  ) {
    return entry.projectName.trim();
  }

  if (
    typeof entry.project === "string" &&
    entry.project.trim()
  ) {
    return entry.project.trim();
  }

  if (
    entry.projectId !== undefined &&
    entry.projectId !== null
  ) {
    const projectId = String(entry.projectId);

    if (projectId.startsWith("custom:")) {
      return projectId.slice("custom:".length);
    }

    return projectId;
  }

  return "Not specified";
}

function getDisplayTask(entry: TimesheetEntry) {
  if (
    typeof entry.task === "string" &&
    entry.task.trim()
  ) {
    return entry.task.trim();
  }

  if (
    typeof entry.description === "string" &&
    entry.description.trim()
  ) {
    return entry.description.trim();
  }

  return "No task description";
}

function isSubmittedStatus(status: unknown) {
  if (typeof status !== "string") {
    return false;
  }

  return [
    "submitted",
    "pending",
    "approved",
    "completed",
  ].includes(status.trim().toLowerCase());
}

// =====================================================
// SUBMITTED DATE HELPERS
// =====================================================

function getSubmittedDates(record: TimesheetRecord) {
  const submittedDates = new Set<string>();
  const data = record.timesheet_data;

  if (!data) {
    if (record.status?.toLowerCase() === "submitted") {
      return new Set(
        getWeekDates(record.week_start_date)
      );
    }

    return submittedDates;
  }

  if (Array.isArray(data.submittedDates)) {
    data.submittedDates.forEach((date) => {
      if (
        typeof date === "string" &&
        isValidDate(date) &&
        getMonday(date) === record.week_start_date
      ) {
        submittedDates.add(date);
      }
    });
  }

  const entries = Array.isArray(data.entries)
    ? data.entries
    : [];

  let hasDailyStatusMetadata = Array.isArray(
    data.submittedDates
  );

  entries.forEach((entry) => {
    const statusByWeek = entry.statusByWeek;

    if (
      !statusByWeek ||
      typeof statusByWeek !== "object"
    ) {
      return;
    }

    hasDailyStatusMetadata = true;

    Object.entries(statusByWeek).forEach(
      ([date, status]) => {
        if (
          isValidDate(date) &&
          getMonday(date) === record.week_start_date &&
          isSubmittedStatus(status)
        ) {
          submittedDates.add(date);
        }
      }
    );
  });

  if (
    !hasDailyStatusMetadata &&
    record.status?.toLowerCase() === "submitted"
  ) {
    return new Set(
      getWeekDates(record.week_start_date)
    );
  }

  return submittedDates;
}

// =====================================================
// HOURS HELPERS
// =====================================================

function getEntryHours(
  entry: TimesheetEntry,
  date: string
) {
  const rawHours = entry.hours?.[date];
  const hours = Number(rawHours ?? 0);

  if (
    !Number.isFinite(hours) ||
    hours <= 0 ||
    hours > 24
  ) {
    return 0;
  }

  return hours;
}

// =====================================================
// GET TEAM TIMESHEETS
// =====================================================

export async function GET(request: Request) {
  try {
    // 1. Authenticate user.

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return jsonResponse(
        {
          success: false,
          error: "Unauthorized. Please log in again.",
          projects: [],
          timesheets: [],
          employeeStatuses: [],
          dailySubmissionStatuses: [],
        },
        401
      );
    }

    const admin = await createAdminClient();

    // 2. Get reporting manager.

    const {
      data: manager,
      error: managerError,
    } = await admin
      .from("employees")
      .select("id, user_id, is_reporting_manager")
      .eq("user_id", user.id)
      .maybeSingle();

    if (managerError) {
      console.error(
        "Manager profile query error:",
        managerError
      );
      throw managerError;
    }

    if (!manager) {
      return jsonResponse(
        {
          success: false,
          error: "Manager employee profile not found.",
          projects: [],
          timesheets: [],
          employeeStatuses: [],
          dailySubmissionStatuses: [],
        },
        404
      );
    }

    // 3. Verify reporting manager access.

    if (manager.is_reporting_manager !== true) {
      return jsonResponse(
        {
          success: false,
          error:
            "You are not authorized as a Reporting Manager.",
          projects: [],
          timesheets: [],
          employeeStatuses: [],
          dailySubmissionStatuses: [],
        },
        403
      );
    }

    // 4. Read selected date, week and project filter.

    const { searchParams } = new URL(request.url);

    const selectedDate = searchParams.get("date");
    const requestedWeek = searchParams.get("weekStartDate");
    const selectedProjectId =
      searchParams.get("projectId");

    let weekStartDate: string;
    let dailyFilter: string | null = null;

    if (selectedDate) {
      if (!isValidDate(selectedDate)) {
        return jsonResponse(
          {
            success: false,
            error: "Invalid selected date.",
            projects: [],
            timesheets: [],
            employeeStatuses: [],
            dailySubmissionStatuses: [],
          },
          400
        );
      }

      dailyFilter = selectedDate;
      weekStartDate = getMonday(selectedDate);

      if (requestedWeek) {
        if (
          !isValidDate(requestedWeek) ||
          !isMonday(requestedWeek)
        ) {
          return jsonResponse(
            {
              success: false,
              error:
                "Week start date must be a valid Monday.",
              projects: [],
              timesheets: [],
              employeeStatuses: [],
              dailySubmissionStatuses: [],
            },
            400
          );
        }

        if (requestedWeek !== weekStartDate) {
          return jsonResponse(
            {
              success: false,
              error:
                "Selected date does not belong to the requested week.",
              projects: [],
              timesheets: [],
              employeeStatuses: [],
              dailySubmissionStatuses: [],
            },
            400
          );
        }
      }
    } else if (requestedWeek) {
      if (
        !isValidDate(requestedWeek) ||
        !isMonday(requestedWeek)
      ) {
        return jsonResponse(
          {
            success: false,
            error:
              "Week start date must be a valid Monday.",
            projects: [],
            timesheets: [],
            employeeStatuses: [],
            dailySubmissionStatuses: [],
          },
          400
        );
      }

      weekStartDate = requestedWeek;
    } else {
      weekStartDate = getMonday(getTodayIndia());
    }

    const weekDates = getWeekDates(weekStartDate);

    // =================================================
    // 5. FETCH ALL PROJECT-ASSIGNED TEAM MEMBERS
    // =================================================

    const {
      data: teamMembers,
      error: teamError,
    } = await admin
      .from("employees")
      .select(
        "id, user_id, first_name, last_name, employee_id, project_id"
      )
      .eq("reporting_manager_id", manager.id)
      .not("project_id", "is", null)
      .order("first_name", { ascending: true });

    if (teamError) {
      console.error(
        "Manager team query error:",
        teamError
      );
      throw teamError;
    }

    const allEmployees = (teamMembers ?? []) as TeamMember[];

    // =================================================
    // 6. FETCH PROJECT NAMES
    // =================================================

    const projectIds = Array.from(
      new Set(
        allEmployees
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
        .select("id, name, status")
        .in("id", projectIds);

      if (projectsError) {
        console.error(
          "Project lookup error:",
          projectsError
        );
        throw projectsError;
      }

      projectRecords = (projectsData ?? []) as ProjectRecord[];
    }

    const projectMap = new Map<string, ProjectRecord>(
      projectRecords.map((project) => [
        project.id,
        project,
      ])
    );

    // =================================================
    // 7. BUILD PROJECT EMPLOYEE COUNTS
    // =================================================

    const projectCountMap = new Map<
      string,
      ProjectSummary
    >();

    allEmployees.forEach((employee) => {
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

    // =================================================
    // 8. FILTER EMPLOYEES BY SELECTED PROJECT
    // =================================================

    const employees = selectedProjectId
      ? allEmployees.filter(
          (employee) =>
            employee.project_id === selectedProjectId
        )
      : allEmployees;

    // =================================================
    // 9. EMPTY RESPONSE
    // =================================================

    if (employees.length === 0) {
      return jsonResponse({
        success: true,
        managerId: manager.id,
        weekStartDate,
        selectedDate: dailyFilter,
        selectedProjectId,
        view: dailyFilter ? "day" : "week",
        projects,
        totalProjectCount: projects.length,
        totalAssignedEmployeeCount: allEmployees.length,
        teamCount: 0,
        timesheetCount: 0,
        notSubmittedCount: 0,
        dailyEntryCount: 0,
        totalHours: 0,
        timesheets: [],
        employeeStatuses: [],
        dailySubmissionStatuses: [],
        message: selectedProjectId
          ? "No employees are assigned to this project under your team."
          : "No project-assigned employees are available in your team.",
      });
    }

    const employeeIds = employees.map(
      (employee) => employee.id
    );

    // =================================================
    // 10. FETCH WEEKLY TIMESHEET RECORDS
    // =================================================

    const {
      data: timesheetRecords,
      error: timesheetError,
    } = await admin
      .from("employee_timesheets")
      .select(`
        id,
        employee_id,
        week_start_date,
        timesheet_data,
        status,
        submitted_at,
        manager_comments,
        created_at,
        updated_at
      `)
      .in("employee_id", employeeIds)
      .eq("week_start_date", weekStartDate)
      .order("updated_at", {
        ascending: false,
      });

    if (timesheetError) {
      console.error(
        "Manager timesheet database query error:",
        timesheetError
      );
      throw timesheetError;
    }

    // =================================================
    // 11. CREATE EMPLOYEE LOOKUP
    // =================================================

    const employeeMap = new Map<string, TeamMember>(
      employees.map((employee) => [
        employee.id,
        employee,
      ])
    );

    // =================================================
    // 12. PREPARE EMPLOYEE SUBMISSION STATUS
    // =================================================

    const employeeStatusMap = new Map<
      string,
      EmployeeSubmissionStatus
    >();

    employees.forEach((employee) => {
      const project = projectMap.get(employee.project_id);

      employeeStatusMap.set(employee.id, {
        employeeUuid: employee.id,
        employeeId:
          employee.employee_id || employee.id,
        employee: getEmployeeName(employee),
        projectId: employee.project_id,
        projectName:
          project?.name?.trim() || "Unknown Project",
        timesheetId: null,
        status: "Not Submitted",
        submitted: false,
        submittedDates: [],
        submittedHours: 0,
        dailyStatuses: weekDates.map((date) => ({
          date,
          submitted: false,
          hours: 0,
        })),
      });
    });

    // =================================================
    // 13. FLATTEN SUBMITTED DAILY ENTRIES
    // =================================================

    const flattenedTimesheets: Record<
      string,
      unknown
    >[] = [];

    const submittedEmployeeIds = new Set<string>();

    for (const record of (timesheetRecords ??
      []) as TimesheetRecord[]) {
      const employee = employeeMap.get(record.employee_id);

      if (!employee) continue;

      const employeeStatus = employeeStatusMap.get(
        record.employee_id
      );

      if (!employeeStatus) continue;

      const submittedDates = getSubmittedDates(record);

      employeeStatus.timesheetId = record.id;

      submittedDates.forEach((date) => {
        if (!weekDates.includes(date)) return;

        if (
          !employeeStatus.submittedDates.includes(date)
        ) {
          employeeStatus.submittedDates.push(date);
        }
      });

      const entries = Array.isArray(
        record.timesheet_data?.entries
      )
        ? record.timesheet_data.entries
        : [];

      entries.forEach((entry, entryIndex) => {
        const dailyHours = entry.hours ?? {};

        Object.entries(dailyHours).forEach(
          ([date]) => {
            if (!isValidDate(date)) return;
            if (!weekDates.includes(date)) return;
            if (!submittedDates.has(date)) return;

            if (dailyFilter && date !== dailyFilter) {
              return;
            }

            const hours = getEntryHours(entry, date);

            if (hours <= 0) return;

            const dailyStatus =
              employeeStatus.dailyStatuses.find(
                (item) => item.date === date
              );

            if (dailyStatus) {
              dailyStatus.hours += hours;
            }

            flattenedTimesheets.push({
              id: `${record.id}-${entry.id ?? entryIndex}-${date}`,
              timesheetId: record.id,
              employee: getEmployeeName(employee),
              employeeId:
                employee.employee_id || employee.id,
              employeeUuid: employee.id,

              // Actual assigned project from employees table.
              assignedProjectId: employee.project_id,
              assignedProjectName:
                employeeStatus.projectName,

              date,
              weekStartDate: record.week_start_date,

              // Project/task entered in the timesheet.
              project: getDisplayProject(entry),
              task: getDisplayTask(entry),

              hours,
              status: "Submitted",
              submittedAt: record.submitted_at,
              managerComments:
                record.manager_comments ?? "",
              billable: entry.billable ?? false,
            });
          }
        );
      });
    }

    // =================================================
    // 14. FINALIZE EMPLOYEE-LEVEL STATUS
    // =================================================

    employeeStatusMap.forEach((employeeStatus) => {
      employeeStatus.submittedDates.sort();

      employeeStatus.dailyStatuses.forEach(
        (dailyStatus) => {
          dailyStatus.submitted =
            employeeStatus.submittedDates.includes(
              dailyStatus.date
            );
        }
      );

      const relevantDates = dailyFilter
        ? [dailyFilter]
        : weekDates;

      const hasSubmittedRelevantDate =
        relevantDates.some((date) =>
          employeeStatus.submittedDates.includes(date)
        );

      employeeStatus.submitted =
        hasSubmittedRelevantDate;

      employeeStatus.status = hasSubmittedRelevantDate
        ? "Submitted"
        : "Not Submitted";

      employeeStatus.submittedHours =
        employeeStatus.dailyStatuses.reduce(
          (total, dailyStatus) => {
            if (
              dailyFilter &&
              dailyStatus.date !== dailyFilter
            ) {
              return total;
            }

            return total + dailyStatus.hours;
          },
          0
        );

      if (hasSubmittedRelevantDate) {
        submittedEmployeeIds.add(
          employeeStatus.employeeUuid
        );
      }
    });

    // =================================================
    // 15. SORT TIMESHEET ENTRIES
    // =================================================

    flattenedTimesheets.sort((a, b) => {
      const dateCompare = String(a.date).localeCompare(
        String(b.date)
      );

      if (dateCompare !== 0) {
        return dateCompare;
      }

      return String(a.employee).localeCompare(
        String(b.employee)
      );
    });

    // =================================================
    // 16. SORT EMPLOYEE STATUSES
    // =================================================

    const employeeStatuses = Array.from(
      employeeStatusMap.values()
    ).sort((a, b) =>
      a.employee.localeCompare(b.employee)
    );

    // =================================================
    // 17. CALCULATE TOTAL HOURS
    // =================================================

    const totalHours = flattenedTimesheets.reduce(
      (total, item) =>
        total + Number(item.hours || 0),
      0
    );

    // =================================================
    // 18. RETURN RESPONSE
    // =================================================

    return jsonResponse({
      success: true,
      managerId: manager.id,
      weekStartDate,
      selectedDate: dailyFilter,
      selectedProjectId,
      view: dailyFilter ? "day" : "week",

      // All project assignments and counts.
      projects,
      totalProjectCount: projects.length,
      totalAssignedEmployeeCount: allEmployees.length,

      // Counts for the selected project, or all projects.
      teamCount: employees.length,
      timesheetCount: submittedEmployeeIds.size,
      notSubmittedCount:
        employees.length - submittedEmployeeIds.size,

      dailyEntryCount: flattenedTimesheets.length,
      totalHours,

      timesheets: flattenedTimesheets,
      employeeStatuses,

      dailySubmissionStatuses: employeeStatuses.map(
        (employee) => {
          const selectedDailyStatus = dailyFilter
            ? employee.dailyStatuses.find(
                (item) => item.date === dailyFilter
              )
            : undefined;

          const submitted = dailyFilter
            ? employee.submittedDates.includes(dailyFilter)
            : employee.submitted;

          return {
            employeeUuid: employee.employeeUuid,
            employeeId: employee.employeeId,
            employee: employee.employee,

            projectId: employee.projectId,
            projectName: employee.projectName,

            date: dailyFilter,
            submitted,
            status: submitted
              ? "Submitted"
              : "Not Submitted",

            submittedHours: dailyFilter
              ? selectedDailyStatus?.hours ?? 0
              : employee.submittedHours,
          };
        }
      ),
    });
  } catch (error: unknown) {
    console.error(
      "GET /api/manager/timesheets failed:",
      error
    );

    return jsonResponse(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to fetch team timesheets.",
        projects: [],
        timesheets: [],
        employeeStatuses: [],
        dailySubmissionStatuses: [],
      },
      500
    );
  }
}
