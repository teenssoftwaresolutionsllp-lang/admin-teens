import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type TeamMember = {
  id: string;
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

type DailySubmissionStatus = {
  date: string;
  submitted: boolean;
  hours: number;
};

type EmployeeSubmissionStatus = {
  employeeUuid: string;
  employeeId: string;
  employee: string;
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

function getSubmittedDates(record: TimesheetRecord) {
  const submittedDates = new Set<string>();
  const data = record.timesheet_data;

  if (!data) {
    if (record.status?.toLowerCase() === "submitted") {
      return new Set(getWeekDates(record.week_start_date));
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
    return new Set(getWeekDates(record.week_start_date));
  }

  return submittedDates;
}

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

export async function GET(request: Request) {
  try {
    const cookieStore = await cookies();
    const accessToken = cookieStore.get("hrms_access_token")?.value;

    if (
      !accessToken ||
      !(await verifyCognitoAccessToken(accessToken))
    ) {
      return jsonResponse(
        {
          success: false,
          error: "Unauthorized. Please log in again.",
          timesheets: [],
          employeeStatuses: [],
          dailySubmissionStatuses: [],
        },
        401
      );
    }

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
              error: "Week start date must be a valid Monday.",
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
            error: "Week start date must be a valid Monday.",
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

        if (!manager) {
          return { outcome: "not_found" as const };
        }

        if (manager.is_bench_manager !== true) {
          return { outcome: "forbidden" as const };
        }

        const teamResult = await client.query(
          `SELECT id, user_id, first_name, last_name, employee_id
           FROM public.employees
           WHERE reporting_manager_id IS NULL
             AND COALESCE(is_reporting_manager, FALSE) = FALSE
             AND COALESCE(is_manager, FALSE) = FALSE
             AND COALESCE(is_bench_manager, FALSE) = FALSE`
        );

        const employees = teamResult.rows as TeamMember[];

        if (employees.length === 0) {
          return {
            outcome: "success" as const,
            response: {
              success: true,
              managerId: manager.id,
              weekStartDate,
              selectedDate: dailyFilter,
              view: dailyFilter ? "day" : "week",
              teamCount: 0,
              timesheetCount: 0,
              notSubmittedCount: 0,
              dailyEntryCount: 0,
              totalHours: 0,
              timesheets: [],
              employeeStatuses: [],
              dailySubmissionStatuses: [],
              message: "No employees are assigned to your team.",
            },
          };
        }

        const employeeIds = employees.map(
          (employee) => employee.id
        );

        const timesheetResult = await client.query(
          `SELECT
             id,
             employee_id,
             week_start_date,
             timesheet_data,
             status,
             submitted_at,
             manager_comments,
             created_at,
             updated_at
           FROM public.employee_timesheets
           WHERE employee_id = ANY($1::uuid[])
             AND week_start_date = $2
           ORDER BY updated_at DESC`,
          [employeeIds, weekStartDate]
        );

        const timesheetRecords =
          timesheetResult.rows as TimesheetRecord[];

        const employeeMap = new Map<string, TeamMember>(
          employees.map((employee) => [
            employee.id,
            employee,
          ])
        );

        const employeeStatusMap = new Map<
          string,
          EmployeeSubmissionStatus
        >();

        employees.forEach((employee) => {
          employeeStatusMap.set(employee.id, {
            employeeUuid: employee.id,
            employeeId: employee.employee_id || employee.id,
            employee: getEmployeeName(employee),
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

        const flattenedTimesheets: Record<string, unknown>[] = [];
        const submittedEmployeeIds = new Set<string>();

        for (const record of timesheetRecords) {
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

            if (!employeeStatus.submittedDates.includes(date)) {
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

            Object.entries(dailyHours).forEach(([date]) => {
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
                employeeId: employee.employee_id || employee.id,
                employeeUuid: employee.id,
                date,
                weekStartDate: record.week_start_date,
                project: getDisplayProject(entry),
                task: getDisplayTask(entry),
                hours,
                status: "Submitted",
                submittedAt: record.submitted_at,
                managerComments: record.manager_comments ?? "",
                billable: entry.billable ?? false,
              });
            });
          });
        }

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

          employeeStatus.submitted = hasSubmittedRelevantDate;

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

        const employeeStatuses = Array.from(
          employeeStatusMap.values()
        ).sort((a, b) =>
          a.employee.localeCompare(b.employee)
        );

        const totalHours = flattenedTimesheets.reduce(
          (total, item) =>
            total + Number(item.hours || 0),
          0
        );

        return {
          outcome: "success" as const,
          response: {
            success: true,
            managerId: manager.id,
            weekStartDate,
            selectedDate: dailyFilter,
            view: dailyFilter ? "day" : "week",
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
          },
        };
      }
    );

    if (result.outcome === "not_found") {
      return jsonResponse(
        {
          success: false,
          error: "Manager employee profile not found.",
          timesheets: [],
          employeeStatuses: [],
          dailySubmissionStatuses: [],
        },
        404
      );
    }

    if (result.outcome === "forbidden") {
      return jsonResponse(
        {
          success: false,
          error: "You are not authorized as a Reporting Manager.",
          timesheets: [],
          employeeStatuses: [],
          dailySubmissionStatuses: [],
        },
        403
      );
    }

    return jsonResponse(result.response);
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
        employeeStatuses: [],
        dailySubmissionStatuses: [],
      },
      500
    );
  }
}
