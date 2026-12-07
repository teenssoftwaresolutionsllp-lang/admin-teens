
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
  hours?: Record<string, number>;
  statusByWeek?: Record<string, string>;
  [key: string]: unknown;
};

type TimesheetRecord = {
  id: string;
  employee_id: string;
  week_start_date: string;
  timesheet_data: {
    entries?: TimesheetEntry[];
    [key: string]: unknown;
  } | null;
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
      "Cache-Control": "no-store, no-cache, must-revalidate",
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
      return projectId.replace("custom:", "");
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

// GET: Fetch submitted timesheets for the logged-in manager's team.
export async function GET(request: Request) {
  try {
    // 1. Authenticate the logged-in user.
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

    // 2. Find the manager's employee profile.
    const {
      data: manager,
      error: managerError,
    } = await admin
      .from("employees")
      .select("id, user_id, is_reporting_manager")
      .eq("user_id", user.id)
      .maybeSingle();

    if (managerError) {
      console.error("Manager profile query error:", managerError);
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

    // 3. Verify Reporting Manager access.
    if (manager.is_reporting_manager !== true) {
      return jsonResponse(
        {
          success: false,
          error: "You are not authorized as a Reporting Manager.",
          timesheets: [],
        },
        403
      );
    }

    // 4. Read the selected date or week from the request.
    const { searchParams } = new URL(request.url);

    const selectedDate = searchParams.get("date");
    const requestedWeek = searchParams.get("weekStartDate");

    let weekStartDate: string;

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
            error: "Week start date must be a valid Monday.",
            timesheets: [],
          },
          400
        );
      }

      weekStartDate = requestedWeek;
    } else if (selectedDate) {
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

      weekStartDate = getMonday(selectedDate);
    } else {
      // Default to the current week.
      const today = new Date().toISOString().slice(0, 10);
      weekStartDate = getMonday(today);
    }

    // 5. Fetch employees assigned to this manager.
    // employees table uses first_name and last_name, NOT name.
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
      console.error("Manager team query error:", teamError);
      throw teamError;
    }

    if (!teamMembers || teamMembers.length === 0) {
      return jsonResponse({
        success: true,
        managerId: manager.id,
        weekStartDate,
        teamCount: 0,
        timesheetCount: 0,
        dailyEntryCount: 0,
        timesheets: [],
        message: "No employees are assigned to your team.",
      });
    }

    const employees = teamMembers as TeamMember[];

    const employeeIds = employees.map(
      (employee) => employee.id
    );

    // 6. Fetch actual submitted timesheets for this team.
    const {
      data: timesheetRecords,
      error: timesheetError,
    } = await admin
      .from("employee_timesheets")
      .select(
        "id, employee_id, week_start_date, timesheet_data, status, submitted_at, manager_comments, created_at, updated_at"
      )
      .in("employee_id", employeeIds)
      .eq("week_start_date", weekStartDate)
      .eq("status", "submitted")
      .order("submitted_at", { ascending: false });

    if (timesheetError) {
      console.error(
        "Manager timesheet database query error:",
        timesheetError
      );
      throw timesheetError;
    }

    // 7. Create an employee lookup.
    const employeeMap = new Map<string, TeamMember>(
      employees.map((employee) => [
        employee.id,
        employee,
      ])
    );

    // 8. Convert weekly JSON entries into daily table rows.
    const flattenedTimesheets: Record<string, unknown>[] = [];

    for (
      const record of (timesheetRecords ?? []) as TimesheetRecord[]
    ) {
      const employee = employeeMap.get(record.employee_id);

      if (!employee) {
        continue;
      }

      const entries = Array.isArray(
        record.timesheet_data?.entries
      )
        ? record.timesheet_data.entries
        : [];

      entries.forEach((entry, entryIndex) => {
        const dailyHours = entry.hours ?? {};

        Object.entries(dailyHours).forEach(
          ([date, hours]) => {
            if (
              !isValidDate(date) ||
              typeof hours !== "number" ||
              !Number.isFinite(hours) ||
              hours <= 0
            ) {
              return;
            }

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

    // 9. Sort daily records by date and employee.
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

    // 10. Return actual team timesheets.
    return jsonResponse({
      success: true,
      managerId: manager.id,
      weekStartDate,
      teamCount: employees.length,
      timesheetCount: timesheetRecords?.length ?? 0,
      dailyEntryCount: flattenedTimesheets.length,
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
