import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type TeamMember = {
  id: string;
  user_id: string | null;
  first_name: string | null;
  last_name: string | null;
  employee_id: string | null;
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

function getMonday(dateValue: string) {
  const date = new Date(`${dateValue}T00:00:00.000Z`);

  const day = date.getUTCDay();
  const difference = day === 0 ? -6 : 1 - day;

  date.setUTCDate(date.getUTCDate() + difference);

  return date.toISOString().slice(0, 10);
}

function getWeekDates(weekStartDate: string) {
  const start = new Date(`${weekStartDate}T00:00:00.000Z`);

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

/**
 * Returns the dates actually submitted by an employee.
 *
 * New daily workflow:
 * submittedDates = ["2026-12-01", "2026-12-02"]
 *
 * Alternative daily workflow:
 * statusByWeek = {
 *   "2026-12-01": "submitted",
 *   "2026-12-02": "draft"
 * }
 *
 * Legacy weekly workflow:
 * If no daily submission information exists and the
 * parent record status is submitted, all seven days
 * are treated as submitted.
 */
function getSubmittedDates(record: TimesheetRecord) {
  const submittedDates = new Set<string>();

  const data = record.timesheet_data;

  if (!data) {
    if (record.status?.toLowerCase() === "submitted") {
      return new Set(getWeekDates(record.week_start_date));
    }

    return submittedDates;
  }

  // 1. Read explicitly submitted dates.
  if (Array.isArray(data.submittedDates)) {
    data.submittedDates.forEach((date) => {
      if (
        typeof date === "string" &&
        isValidDate(date)
      ) {
        submittedDates.add(date);
      }
    });
  }

  // 2. Read date-wise status from each timesheet entry.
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
          isSubmittedStatus(status)
        ) {
          submittedDates.add(date);
        }
      }
    );
  });

  // 3. Legacy weekly submission fallback.
  // Do not use this fallback when daily submission
  // information exists, even if no day was submitted.
  if (
    !hasDailyStatusMetadata &&
    record.status?.toLowerCase() === "submitted"
  ) {
    return new Set(getWeekDates(record.week_start_date));
  }

  return submittedDates;
}

// =====================================================
// GET TEAM TIMESHEETS
//
// ?date=2026-12-04
// Returns submitted entries for that date.
//
// ?weekStartDate=2026-11-30
// Returns submitted entries for the entire week.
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
          timesheets: [],
        },
        401
      );
    }

    const admin = await createAdminClient();

    // 2. Get manager profile.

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
          timesheets: [],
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
          timesheets: [],
        },
        403
      );
    }

    // 4. Read selected date/week.

    const { searchParams } = new URL(request.url);

    const selectedDate = searchParams.get("date");
    const requestedWeek = searchParams.get("weekStartDate");

    let weekStartDate: string;
    let dailyFilter: string | null = null;

    if (selectedDate) {
      if (!isValidDate(selectedDate)) {
        return jsonResponse(
          {
            success: false,
            error: "Invalid selected date.",
            timesheets: [],
          },
          400
        );
      }

      dailyFilter = selectedDate;
      weekStartDate = getMonday(selectedDate);

      if (requestedWeek) {
        if (
          !isValidDate(requestedWeek) ||
          new Date(
            `${requestedWeek}T00:00:00.000Z`
          ).getUTCDay() !== 1
        ) {
          return jsonResponse(
            {
              success: false,
              error:
                "Week start date must be a valid Monday.",
              timesheets: [],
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
              timesheets: [],
            },
            400
          );
        }
      }
    } else if (requestedWeek) {
      if (
        !isValidDate(requestedWeek) ||
        new Date(
          `${requestedWeek}T00:00:00.000Z`
        ).getUTCDay() !== 1
      ) {
        return jsonResponse(
          {
            success: false,
            error:
              "Week start date must be a valid Monday.",
            timesheets: [],
          },
          400
        );
      }

      weekStartDate = requestedWeek;
    } else {
      weekStartDate = getMonday(getTodayIndia());
    }

    // 5. Fetch employees assigned to this manager.

    const {
      data: teamMembers,
      error: teamError,
    } = await admin
      .from("employees")
      .select(
        "id, user_id, first_name, last_name, employee_id"
      )
      .eq("reporting_manager_id", manager.id);

    if (teamError) {
      console.error(
        "Manager team query error:",
        teamError
      );

      throw teamError;
    }

    if (!teamMembers || teamMembers.length === 0) {
      return jsonResponse({
        success: true,
        managerId: manager.id,
        weekStartDate,
        selectedDate: dailyFilter,
        view: dailyFilter ? "day" : "week",
        teamCount: 0,
        timesheetCount: 0,
        dailyEntryCount: 0,
        totalHours: 0,
        timesheets: [],
        message: "No employees are assigned to your team.",
      });
    }

    const employees = teamMembers as TeamMember[];

    const employeeIds = employees.map(
      (employee) => employee.id
    );

    // 6. Fetch weekly records.
    //
    // Do not filter by parent status = submitted.
    // A weekly record can be draft while individual
    // days inside that record have been submitted.

    const {
      data: timesheetRecords,
      error: timesheetError,
    } = await admin
      .from("employee_timesheets")
      .select(
        `
          id,
          employee_id,
          week_start_date,
          timesheet_data,
          status,
          submitted_at,
          manager_comments,
          created_at,
          updated_at
        `
      )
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

    // 7. Employee lookup.

    const employeeMap = new Map<string, TeamMember>(
      employees.map((employee) => [
        employee.id,
        employee,
      ])
    );

    // 8. Convert weekly JSON into submitted daily records.

    const flattenedTimesheets: Record<
      string,
      unknown
    >[] = [];

    const submittedEmployeeIds = new Set<string>();

    for (const record of (timesheetRecords ??
      []) as TimesheetRecord[]) {
      const employee = employeeMap.get(record.employee_id);

      if (!employee) continue;

      const submittedDates = getSubmittedDates(record);

      const entries = Array.isArray(
        record.timesheet_data?.entries
      )
        ? record.timesheet_data.entries
        : [];

      entries.forEach((entry, entryIndex) => {
        const dailyHours = entry.hours ?? {};

        Object.entries(dailyHours).forEach(
          ([date, rawHours]) => {
            if (!isValidDate(date)) return;

            const hours = Number(rawHours);

            if (
              !Number.isFinite(hours) ||
              hours <= 0 ||
              hours > 24
            ) {
              return;
            }

            // Only include dates actually submitted.

            if (!submittedDates.has(date)) {
              return;
            }

            // Daily view: selected date only.

            if (dailyFilter && date !== dailyFilter) {
              return;
            }

            submittedEmployeeIds.add(record.employee_id);

            flattenedTimesheets.push({
              id: `${record.id}-${entry.id ?? entryIndex}-${date}`,

              timesheetId: record.id,

              employee: getEmployeeName(employee),

              employeeId:
                employee.employee_id || employee.id,

              employeeUuid: employee.id,

              date,

              weekStartDate: record.week_start_date,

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

    // 9. Sort by date and employee.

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

    // 10. Calculate total submitted hours.

    const totalHours = flattenedTimesheets.reduce(
      (total, item) => total + Number(item.hours || 0),
      0
    );

    // 11. Return response.

    return jsonResponse({
      success: true,

      managerId: manager.id,

      weekStartDate,

      selectedDate: dailyFilter,

      view: dailyFilter ? "day" : "week",

      teamCount: employees.length,

      timesheetCount: submittedEmployeeIds.size,

      dailyEntryCount: flattenedTimesheets.length,

      totalHours,

      timesheets: flattenedTimesheets,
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
        timesheets: [],
      },
      500
    );
  }
}