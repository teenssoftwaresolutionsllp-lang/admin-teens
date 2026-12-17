import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type TimesheetEntry = {
  id?: string;
  task?: string;
  description?: string;
  projectId?: string;
  project?: string;
  projectName?: string;
  billable?: boolean;
  hours?: Record<string, number>;
  statusByWeek?: Record<string, string>;
  [key: string]: unknown;
};

type TimesheetData = {
  version?: number;
  entries: TimesheetEntry[];
  comments?: Record<string, unknown> | string;
  submittedDates?: string[];
  [key: string]: unknown;
};

function jsonError(message: string, status = 400) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
}

function isMonday(value: string): boolean {
  return new Date(`${value}T00:00:00.000Z`).getUTCDay() === 1;
}

function getWeekDates(weekStart: string): string[] {
  const start = new Date(`${weekStart}T00:00:00.000Z`);

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    return date.toISOString().slice(0, 10);
  });
}

function getTodayIndia(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function parseTimesheetData(value: unknown): TimesheetData {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { version: 1, entries: [], comments: {}, submittedDates: [] };
  }

  const data = value as Record<string, unknown>;

  return {
    ...data,
    version: typeof data.version === "number" ? data.version : 1,
    entries: Array.isArray(data.entries)
      ? data.entries.filter(
          (entry): entry is TimesheetEntry =>
            !!entry && typeof entry === "object" && !Array.isArray(entry)
        )
      : [],
    comments:
      data.comments &&
      (typeof data.comments === "object" || typeof data.comments === "string")
        ? (data.comments as Record<string, unknown> | string)
        : {},
    submittedDates: Array.isArray(data.submittedDates)
      ? data.submittedDates.filter(isValidDate)
      : [],
  };
}

function getSubmittedDates(
  data: TimesheetData,
  status: string,
  weekDates: string[]
): string[] {
  const dates = [...new Set((data.submittedDates ?? []).filter(isValidDate))];

  // Older records may only have status = submitted.
  if (status === "submitted" && dates.length === 0) {
    const today = getTodayIndia();
    return weekDates.filter((date) => date <= today);
  }

  return dates.filter((date) => weekDates.includes(date)).sort();
}

function mergeComments(
  existing: TimesheetData["comments"],
  incoming: TimesheetData["comments"]
): TimesheetData["comments"] {
  if (incoming === undefined) return existing ?? {};
  if (typeof incoming === "string") return incoming;
  if (typeof existing === "string" || !existing) return incoming;

  return { ...existing, ...incoming };
}

function hasHours(entry: TimesheetEntry): boolean {
  return Object.values(entry.hours ?? {}).some(
    (value) => typeof value === "number" && value > 0
  );
}

function mergeEntries(
  existingEntries: TimesheetEntry[],
  incomingEntries: TimesheetEntry[],
  weekDates: string[],
  protectedDates: Set<string>,
  dailyDate?: string
): TimesheetEntry[] {
  const existingById = new Map<string, TimesheetEntry>();
  const incomingById = new Map<string, TimesheetEntry>();

  existingEntries.forEach((entry, index) => {
    const key = entry.id ? `id:${entry.id}` : `index:${index}`;
    existingById.set(key, entry);
  });

  incomingEntries.forEach((entry, index) => {
    const key = entry.id ? `id:${entry.id}` : `index:${index}`;
    incomingById.set(key, entry);
  });

  const keys = new Set([
    ...existingById.keys(),
    ...incomingById.keys(),
  ]);

  const merged: TimesheetEntry[] = [];

  for (const key of keys) {
    const oldEntry = existingById.get(key);
    const newEntry = incomingById.get(key);

    const base = newEntry ?? oldEntry;
    if (!base) continue;

    const hours: Record<string, number> = {
      ...(oldEntry?.hours ?? {}),
      ...(newEntry?.hours ?? {}),
    };

    if (dailyDate) {
      // A daily save changes only the selected date.
      const value = newEntry?.hours?.[dailyDate];

      if (typeof value === "number" && value > 0) {
        hours[dailyDate] = value;
      } else {
        delete hours[dailyDate];
      }

      // Preserve all other dates exactly as they were.
      for (const date of Object.keys(oldEntry?.hours ?? {})) {
        if (date !== dailyDate) {
          hours[date] = oldEntry!.hours![date];
        }
      }
    } else {
      // Weekly saves cannot change dates already submitted.
      for (const date of weekDates) {
        if (protectedDates.has(date)) {
          const oldValue = oldEntry?.hours?.[date];

          if (typeof oldValue === "number") {
            hours[date] = oldValue;
          } else {
            delete hours[date];
          }
        } else {
          const newValue = newEntry?.hours?.[date];

          if (typeof newValue === "number" && newValue > 0) {
            hours[date] = newValue;
          } else {
            delete hours[date];
          }
        }
      }

      // Preserve hours outside the week being edited.
      for (const [date, value] of Object.entries(oldEntry?.hours ?? {})) {
        if (!weekDates.includes(date)) {
          hours[date] = value;
        }
      }
    }

    const statusByWeek = {
      ...(oldEntry?.statusByWeek ?? {}),
      ...(newEntry?.statusByWeek ?? {}),
    };

    const entry: TimesheetEntry = {
      ...base,
      hours,
      statusByWeek,
    };

    // Keep entries with hours or with protected submitted dates.
    const hasProtectedHours = [...protectedDates].some(
      (date) => typeof hours[date] === "number" && hours[date] > 0
    );

    if (hasHours(entry) || hasProtectedHours) {
      merged.push(entry);
    }
  }

  return merged;
}

export async function GET(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return jsonError(
        "Your session has expired. Please log in again.",
        401
      );
    }

    const weekStartDate =
      request.nextUrl.searchParams.get("weekStartDate") ?? "";

    if (!isValidDate(weekStartDate) || !isMonday(weekStartDate)) {
      return jsonError("A valid Monday weekStartDate is required.");
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const employeeResult = await client.query(
          `
            SELECT id
            FROM public.employees
            WHERE user_id = $1
            LIMIT 1
          `,
          [actorId]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return {
            status: 404,
            body: { error: "Employee profile not found." },
          };
        }

        const timesheetResult = await client.query(
          `
            SELECT
              id,
              employee_id,
              week_start_date,
              timesheet_data,
              status,
              manager_comments,
              submitted_at,
              reviewed_by,
              created_at,
              updated_at
            FROM public.employee_timesheets
            WHERE employee_id = $1
              AND week_start_date = $2
            LIMIT 1
          `,
          [employee.id, weekStartDate]
        );

        const row = timesheetResult.rows[0];
        const weekDates = getWeekDates(weekStartDate);

        if (!row) {
          return {
            status: 200,
            body: {
              timesheet: null,
              submittedDates: [],
              weekDates,
            },
          };
        }

        const data = parseTimesheetData(row.timesheet_data);
        const submittedDates = getSubmittedDates(
          data,
          row.status,
          weekDates
        );

        return {
          status: 200,
          body: {
            timesheet: {
              ...row,
              timesheet_data: {
                ...data,
                submittedDates,
              },
            },
            submittedDates,
            weekDates,
          },
        };
      }
    );

    return jsonResponse(result.body, result.status);
  } catch (error) {
    console.error("Employee timesheets GET error:", error);
    return jsonError("Unable to fetch timesheets.", 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return jsonError(
        "Your session has expired. Please log in again.",
        401
      );
    }

    let body: Record<string, unknown>;

    try {
      const parsed = await request.json();

      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return jsonError("Invalid request body.");
      }

      body = parsed as Record<string, unknown>;
    } catch {
      return jsonError("Invalid request body.");
    }

    const weekStartDate =
      typeof body.weekStartDate === "string"
        ? body.weekStartDate.trim()
        : "";

    const viewMode = body.viewMode;
    const action = body.action;
    const selectedDate =
      typeof body.selectedDate === "string"
        ? body.selectedDate.trim()
        : "";

    if (!isValidDate(weekStartDate) || !isMonday(weekStartDate)) {
      return jsonError("A valid Monday weekStartDate is required.");
    }

    if (viewMode !== "day" && viewMode !== "week") {
      return jsonError("Invalid timesheet view mode.");
    }

    if (action !== "save" && action !== "submit") {
      return jsonError("Invalid timesheet action.");
    }

    const weekDates = getWeekDates(weekStartDate);

    if (
      viewMode === "day" &&
      (!isValidDate(selectedDate) || !weekDates.includes(selectedDate))
    ) {
      return jsonError("A valid date within the selected week is required.");
    }

    const incomingData = parseTimesheetData(body.timesheetData);

    if (!Array.isArray(incomingData.entries)) {
      return jsonError("Timesheet entries must be an array.");
    }

    // Validate all submitted hours and ensure they belong to this week.
    for (const entry of incomingData.entries) {
      for (const [date, hours] of Object.entries(entry.hours ?? {})) {
        if (
          !isValidDate(date) ||
          !weekDates.includes(date) ||
          typeof hours !== "number" ||
          !Number.isFinite(hours) ||
          hours < 0 ||
          hours > 24
        ) {
          return jsonError("Timesheet contains invalid hours or dates.");
        }
      }
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const employeeResult = await client.query(
          `
            SELECT
              id,
              user_id,
              reporting_manager_id,
              employee_id,
              first_name,
              last_name
            FROM public.employees
            WHERE user_id = $1
            LIMIT 1
          `,
          [actorId]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return {
            status: 404,
            body: { error: "Employee profile not found." },
          };
        }

        // Lock this employee's existing weekly record before updating it.
        const existingResult = await client.query(
          `
            SELECT *
            FROM public.employee_timesheets
            WHERE employee_id = $1
              AND week_start_date = $2
            FOR UPDATE
          `,
          [employee.id, weekStartDate]
        );

        const existingRow = existingResult.rows[0];
        const existingData = parseTimesheetData(
          existingRow?.timesheet_data
        );

        const submittedDates = getSubmittedDates(
          existingData,
          existingRow?.status ?? "draft",
          weekDates
        );

        if (submittedDates.length === 7) {
          return {
            status: 409,
            body: { error: "This week's timesheet has already been submitted." },
          };
        }

        if (
          existingRow &&
          !["draft", "rejected", "submitted"].includes(existingRow.status)
        ) {
          return {
            status: 409,
            body: { error: "This timesheet cannot currently be edited." },
          };
        }

        if (
          viewMode === "day" &&
          submittedDates.includes(selectedDate)
        ) {
          return {
            status: 409,
            body: { error: "This date has already been submitted." },
          };
        }

        const protectedDates = new Set(
          viewMode === "day"
            ? weekDates.filter((date) => date !== selectedDate)
            : submittedDates
        );

        const mergedEntries = mergeEntries(
          existingData.entries,
          incomingData.entries,
          weekDates,
          protectedDates,
          viewMode === "day" ? selectedDate : undefined
        );

        const targetDates =
          viewMode === "day" ? [selectedDate] : weekDates;

        const totalHours = mergedEntries.reduce((total, entry) => {
          return (
            total +
            targetDates.reduce(
              (sum, date) => sum + (entry.hours?.[date] ?? 0),
              0
            )
          );
        }, 0);

        if (action === "submit" && totalHours <= 0) {
          return {
            status: 400,
            body: {
              error: "Add at least one hour entry before submitting.",
            },
          };
        }

        const nextSubmittedDates =
          action === "submit"
            ? [...new Set([...submittedDates, ...targetDates])].sort()
            : submittedDates;

        const newStatus =
          nextSubmittedDates.length === 7 ? "submitted" : "draft";

        const finalData: TimesheetData = {
          ...existingData,
          ...incomingData,
          version: incomingData.version ?? existingData.version ?? 1,
          entries: mergedEntries,
          comments: mergeComments(
            existingData.comments,
            incomingData.comments
          ),
          submittedDates: nextSubmittedDates,
        };

        const now = new Date().toISOString();

        const saveResult = await client.query(
          `
            INSERT INTO public.employee_timesheets (
              employee_id,
              week_start_date,
              timesheet_data,
              status,
              submitted_at,
              manager_comments,
              reviewed_by,
              created_at,
              updated_at
            )
            VALUES (
              $1,
              $2,
              $3::jsonb,
              $4,
              $5,
              $6,
              $7,
              NOW(),
              NOW()
            )
            ON CONFLICT (employee_id, week_start_date)
            DO UPDATE SET
              timesheet_data = EXCLUDED.timesheet_data,
              status = EXCLUDED.status,
              submitted_at = EXCLUDED.submitted_at,
              manager_comments = EXCLUDED.manager_comments,
              reviewed_by = EXCLUDED.reviewed_by,
              updated_at = NOW()
            RETURNING *
          `,
          [
            employee.id,
            weekStartDate,
            JSON.stringify(finalData),
            newStatus,
            action === "submit"
              ? now
              : existingRow?.submitted_at ?? null,
            existingRow?.manager_comments ?? null,
            existingRow?.status === "rejected"
              ? null
              : existingRow?.reviewed_by ?? null,
          ]
        );

        const savedTimesheet = saveResult.rows[0];

        let resolvedReminderTickets = 0;
        let ticketResolutionWarning: string | null = null;
        let managerNotificationSent = false;
        let notificationWarning: string | null = null;

        if (action === "submit") {
          // Optional ticket resolution must not undo the timesheet save.
          await client.query("SAVEPOINT timesheet_ticket_resolution");

          try {
            const ticketResult = await client.query(
              `
                UPDATE public.attendance_timesheet_tickets
                SET status = 'resolved'
                WHERE employee_id = $1
                  AND ticket_type = 'timesheet_not_submitted'
                  AND status = 'pending'
                  AND attendance_date = ANY($2::date[])
              `,
              [employee.id, targetDates]
            );

            resolvedReminderTickets = ticketResult.rowCount ?? 0;
            await client.query("RELEASE SAVEPOINT timesheet_ticket_resolution");
          } catch (error) {
            await client.query(
              "ROLLBACK TO SAVEPOINT timesheet_ticket_resolution"
            );
            await client.query(
              "RELEASE SAVEPOINT timesheet_ticket_resolution"
            );
            ticketResolutionWarning =
              error instanceof Error
                ? error.message
                : "Unable to resolve reminder tickets.";
            console.error("Timesheet ticket resolution error:", error);
          }

          // Notify the reporting manager, if one is configured.
          await client.query("SAVEPOINT timesheet_manager_notification");

          try {
            if (employee.reporting_manager_id) {
              const managerResult = await client.query(
                `
                  SELECT id, user_id
                  FROM public.employees
                  WHERE id = $1
                    AND is_reporting_manager = TRUE
                  LIMIT 1
                `,
                [employee.reporting_manager_id]
              );

              const manager = managerResult.rows[0];

              if (manager?.user_id) {
                const employeeName = [
                  employee.first_name,
                  employee.last_name,
                ]
                  .filter(Boolean)
                  .join(" ") || employee.employee_id || "An employee";

                const title =
                  viewMode === "day"
                    ? "Daily timesheet submitted"
                    : "Weekly timesheet submitted";

                const message =
                  viewMode === "day"
                    ? `${employeeName} submitted a timesheet for ${selectedDate}.`
                    : `${employeeName} submitted a timesheet for the week starting ${weekStartDate}.`;

                await client.query(
                  `
                    INSERT INTO public.notifications (
                      recipient_user_id,
                      employee_id,
                      title,
                      message,
                      type,
                      is_read,
                      created_at
                    )
                    VALUES ($1, $2, $3, $4, 'timesheet_submitted', FALSE, NOW())
                  `,
                  [
                    manager.user_id,
                    employee.id,
                    title,
                    message,
                  ]
                );

                managerNotificationSent = true;
              }
            }

            await client.query(
              "RELEASE SAVEPOINT timesheet_manager_notification"
            );
          } catch (error) {
            await client.query(
              "ROLLBACK TO SAVEPOINT timesheet_manager_notification"
            );
            await client.query(
              "RELEASE SAVEPOINT timesheet_manager_notification"
            );
            notificationWarning =
              error instanceof Error
                ? error.message
                : "Unable to notify the reporting manager.";
            console.error("Timesheet manager notification error:", error);
          }
        }

        return {
          status: 200,
          body: {
            success: true,
            message:
              action === "submit"
                ? "Timesheet submitted successfully."
                : "Timesheet saved successfully.",
            timesheet: savedTimesheet,
            view: viewMode,
            selectedDate: viewMode === "day" ? selectedDate : null,
            weekStartDate,
            status: newStatus,
            submittedDates: nextSubmittedDates,
            isSubmitted: newStatus === "submitted",
            managerNotificationSent,
            notificationWarning,
            resolvedReminderTickets,
            ticketResolutionWarning,
          },
        };
      }
    );

    return jsonResponse(result.body, result.status);
  } catch (error) {
    console.error("Employee timesheets POST error:", error);
    return jsonError("Unable to save timesheet.", 500);
  }
}
