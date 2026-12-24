import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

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

type TimesheetData = {
  version?: number;
  entries?: TimesheetEntry[];
  comments?: Record<string, string> | string;
  submittedDates?: string[];
  [key: string]: unknown;
};

type TimesheetBody = {
  weekStartDate?: string;
  viewMode?: "day" | "week";
  selectedDate?: string;
  date?: string;
  timesheetData?: TimesheetData;
  action?: "save" | "submit";
};

type EmployeeProfile = {
  id: string;
  user_id: string | null;
  reporting_manager_id: string | null;
  employee_id: string | null;
  first_name: string | null;
  last_name: string | null;
};

function jsonResponse(
  data: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control":
        "no-store, no-cache, must-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    },
  });
}

function jsonError(message: string, status: number) {
  return jsonResponse(
    {
      success: false,
      error: message,
    },
    status
  );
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

function getMonday(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  const day = date.getUTCDay();

  date.setUTCDate(
    date.getUTCDate() + (day === 0 ? -6 : 1 - day)
  );

  return date.toISOString().slice(0, 10);
}

function getWeekDates(weekStartDate: string) {
  const dates: string[] = [];
  const date = new Date(`${weekStartDate}T00:00:00.000Z`);

  for (let index = 0; index < 7; index++) {
    const current = new Date(date);
    current.setUTCDate(date.getUTCDate() + index);
    dates.push(current.toISOString().slice(0, 10));
  }

  return dates;
}

function getTodayIndia() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function getLoggedInEmployee(
  userId: string
): Promise<EmployeeProfile | null> {
  const admin = await createAdminClient();

  const { data, error } = await admin
    .from("employees")
    .select(
      "id, user_id, reporting_manager_id, employee_id, first_name, last_name"
    )
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    console.error(
      "Employee profile lookup failed:",
      error
    );
    throw error;
  }

  return data as EmployeeProfile | null;
}

function getEmployeeName(employee: EmployeeProfile) {
  const fullName = [
    employee.first_name,
    employee.last_name,
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  return fullName || employee.employee_id || "An employee";
}

function getEntryKey(
  entry: TimesheetEntry,
  index: number
) {
  return entry.id !== undefined && entry.id !== null
    ? String(entry.id)
    : `entry-${index}`;
}

/**
 * Merge daily or weekly entries without overwriting
 * already-submitted dates.
 */
function mergeTimesheetEntries(
  existingEntries: TimesheetEntry[],
  incomingEntries: TimesheetEntry[],
  protectedDates: Set<string>,
  dailyDate?: string
): TimesheetEntry[] {
  const existingMap = new Map<string, TimesheetEntry>();

  existingEntries.forEach((entry, index) => {
    existingMap.set(getEntryKey(entry, index), entry);
  });

  const incomingKeys = new Set<string>();

  const mergedEntries = incomingEntries.map(
    (incoming, index) => {
      const key = getEntryKey(incoming, index);
      incomingKeys.add(key);

      const existing = existingMap.get(key);

      const existingHours = existing?.hours ?? {};
      const incomingHours = incoming.hours ?? {};

      const mergedHours: Record<string, number> = {
        ...(dailyDate ? existingHours : incomingHours),
      };

      if (dailyDate) {
        if (incomingHours[dailyDate] !== undefined) {
          mergedHours[dailyDate] =
            incomingHours[dailyDate];
        } else {
          delete mergedHours[dailyDate];
        }
      } else {
        protectedDates.forEach((date) => {
          if (existingHours[date] !== undefined) {
            mergedHours[date] = existingHours[date];
          } else {
            delete mergedHours[date];
          }
        });
      }

      return {
        ...existing,
        ...incoming,
        hours: mergedHours,
      };
    }
  );

  existingEntries.forEach((existing, index) => {
    const key = getEntryKey(existing, index);

    if (incomingKeys.has(key)) return;

    const preservedHours: Record<string, number> = {};

    Object.entries(existing.hours ?? {}).forEach(
      ([date, hours]) => {
        if (
          dailyDate
            ? date !== dailyDate
            : protectedDates.has(date)
        ) {
          preservedHours[date] = hours;
        }
      }
    );

    if (Object.keys(preservedHours).length > 0) {
      mergedEntries.push({
        ...existing,
        hours: preservedHours,
      });
    }
  });

  return mergedEntries;
}

function calculateHours(
  entries: TimesheetEntry[],
  selectedDate?: string
) {
  return entries.reduce((total, entry) => {
    const hours = entry.hours ?? {};

    if (selectedDate) {
      return total + Number(hours[selectedDate] ?? 0);
    }

    return (
      total +
      Object.values(hours).reduce(
        (sum, value) => sum + Number(value || 0),
        0
      )
    );
  }, 0);
}

/**
 * Resolve pending manager reminders after successful
 * employee timesheet submission.
 */
async function resolveTimesheetReminderTickets(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  employeeId: string,
  submittedDates: string[]
): Promise<{
  resolvedCount: number;
  warning: string | null;
}> {
  const validDates = [
    ...new Set(
      submittedDates.filter(
        (date) => typeof date === "string" && isValidDate(date)
      )
    ),
  ];

  if (validDates.length === 0) {
    return {
      resolvedCount: 0,
      warning: null,
    };
  }

  try {
    const { data, error } = await admin
      .from("attendance_timesheet_tickets")
      .update({
        status: "resolved",
      })
      .eq("employee_id", employeeId)
      .eq("ticket_type", "timesheet_not_submitted")
      .eq("status", "pending")
      .in("attendance_date", validDates)
      .select("id");

    if (error) {
      console.error(
        "Timesheet reminder ticket resolution failed:",
        error
      );

      return {
        resolvedCount: 0,
        warning:
          "Timesheet submitted successfully, but the manager reminder ticket could not be updated.",
      };
    }

    return {
      resolvedCount: data?.length ?? 0,
      warning: null,
    };
  } catch (error) {
    console.error(
      "Unexpected timesheet reminder resolution error:",
      error
    );

    return {
      resolvedCount: 0,
      warning:
        "Timesheet submitted successfully, but the manager reminder ticket could not be updated.",
    };
  }
}

/**
 * Notify the employee's reporting manager after submission.
 */
async function notifyReportingManager(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  employee: EmployeeProfile,
  isDaily: boolean,
  selectedDate: string | undefined,
  weekStartDate: string,
  now: string
): Promise<{
  sent: boolean;
  warning: string | null;
}> {
  try {
    if (!employee.reporting_manager_id) {
      return {
        sent: false,
        warning:
          "No reporting manager is assigned to your employee profile.",
      };
    }

    const { data: manager, error: managerError } = await admin
      .from("employees")
      .select("id, user_id, is_reporting_manager")
      .eq("id", employee.reporting_manager_id)
      .maybeSingle();

    if (managerError) {
      throw managerError;
    }

    if (!manager) {
      return {
        sent: false,
        warning: "The assigned reporting manager was not found.",
      };
    }

    if (!manager.user_id) {
      return {
        sent: false,
        warning:
          "The reporting manager has no linked user account.",
      };
    }

    if (manager.is_reporting_manager !== true) {
      return {
        sent: false,
        warning:
          "The assigned employee is not marked as a reporting manager.",
      };
    }

    const employeeName = getEmployeeName(employee);

    const message = isDaily
      ? `${employeeName} submitted the daily timesheet for ${selectedDate}.`
      : `${employeeName} submitted the weekly timesheet for the week starting ${weekStartDate}.`;

    const { error: notificationError } = await admin
      .from("notifications")
      .insert({
        recipient_user_id: manager.user_id,
        employee_id: employee.id,
        title: isDaily
          ? "Daily Timesheet Submitted"
          : "Weekly Timesheet Submitted",
        message,
        type: "timesheet_submitted",
        is_read: false,
        created_at: now,
      });

    if (notificationError) {
      throw notificationError;
    }

    return {
      sent: true,
      warning: null,
    };
  } catch (error) {
    console.error(
      "Manager timesheet notification error:",
      error
    );

    return {
      sent: false,
      warning:
        "Timesheet was submitted, but the manager notification could not be sent.",
    };
  }
}

// =====================================================
// GET: Fetch employee weekly timesheet.
// =====================================================

export async function GET(request: Request) {
  try {
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return jsonError(
        "Unauthorized. Please log in again.",
        401
      );
    }

    const { searchParams } = new URL(request.url);
    const weekStartDate = searchParams.get("weekStartDate");

    if (
      !weekStartDate ||
      !isValidDate(weekStartDate) ||
      !isMonday(weekStartDate)
    ) {
      return jsonError(
        "Invalid week start date. The date must be a Monday.",
        400
      );
    }

    const employee = await getLoggedInEmployee(user.id);

    if (!employee) {
      return jsonError(
        "Employee profile not found.",
        404
      );
    }

    const admin = await createAdminClient();

    const { data, error } = await admin
      .from("employee_timesheets")
      .select(
        "id, employee_id, week_start_date, timesheet_data, status, submitted_at, manager_comments, reviewed_by, created_at, updated_at"
      )
      .eq("employee_id", employee.id)
      .eq("week_start_date", weekStartDate)
      .maybeSingle();

    if (error) {
      console.error("Timesheet GET database error:", error);
      throw error;
    }

    const timesheetData =
      (data?.timesheet_data as TimesheetData) ?? {};

    let submittedDates = Array.isArray(
      timesheetData.submittedDates
    )
      ? timesheetData.submittedDates.filter(
          (date): date is string =>
            typeof date === "string" && isValidDate(date)
        )
      : [];

    const today = getTodayIndia();

    // Backward compatibility for old weekly submissions.
    if (
      data?.status === "submitted" &&
      submittedDates.length === 0
    ) {
      submittedDates = getWeekDates(weekStartDate).filter(
        (date) => date <= today
      );
    }

    const { data: benchTasks } = await admin
      .from("bench_tasks")
      .select("id, title, task_type, status")
      .eq("employee_id", employee.id)
      .not("status", "in", '("Completed","Cancelled")')
      .order("created_at", { ascending: false });

    return jsonResponse({
      success: true,
      benchTasks: benchTasks || [],
      timesheet: data
        ? {
            ...data,
            timesheet_data: {
              ...timesheetData,
              submittedDates,
            },
          }
        : null,
      submittedDates,
      weekDates: getWeekDates(weekStartDate),
    });
  } catch (error: unknown) {
    console.error(
      "Employee timesheet GET error:",
      error
    );

    return jsonError(
      error instanceof Error
        ? error.message
        : "Unable to fetch timesheet.",
      500
    );
  }
}

// =====================================================
// POST: Save or submit daily/weekly timesheet.
// =====================================================

export async function POST(request: Request) {
  try {
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return jsonError(
        "Unauthorized. Please log in again.",
        401
      );
    }

    let body: TimesheetBody;

    try {
      body = await request.json();
    } catch {
      return jsonError(
        "Invalid JSON request body.",
        400
      );
    }

    const {
      weekStartDate,
      timesheetData,
      action,
    } = body;

    const viewMode = body.viewMode ?? "week";
    const selectedDate =
      body.selectedDate ?? body.date;

    if (
      !weekStartDate ||
      !isValidDate(weekStartDate) ||
      !timesheetData ||
      !Array.isArray(timesheetData.entries) ||
      !["save", "submit"].includes(action ?? "") ||
      !["day", "week"].includes(viewMode)
    ) {
      return jsonError(
        "Invalid timesheet details.",
        400
      );
    }

    if (!isMonday(weekStartDate)) {
      return jsonError(
        "Week start date must be a Monday.",
        400
      );
    }

    const isDaily = viewMode === "day";

    if (isDaily) {
      if (
        !selectedDate ||
        !isValidDate(selectedDate) ||
        getMonday(selectedDate) !== weekStartDate
      ) {
        return jsonError(
          "A valid selected date belonging to this week is required.",
          400
        );
      }
    }

    const employee = await getLoggedInEmployee(user.id);

    if (!employee) {
      return jsonError(
        "Employee profile not found.",
        404
      );
    }

    const weekDates = getWeekDates(weekStartDate);

    // Validate incoming timesheet hours.
    for (const entry of timesheetData.entries) {
      const hours = entry.hours ?? {};

      for (const [date, value] of Object.entries(hours)) {
        if (
          !isValidDate(date) ||
          getMonday(date) !== weekStartDate
        ) {
          return jsonError(
            "Timesheet entries must belong to the selected week.",
            400
          );
        }

        if (
          typeof value !== "number" ||
          !Number.isFinite(value) ||
          value < 0 ||
          value > 24
        ) {
          return jsonError(
            "Daily hours must be between 0 and 24.",
            400
          );
        }
      }
    }

    const admin = await createAdminClient();

    // Find existing weekly timesheet record.
    const {
      data: existing,
      error: lookupError,
    } = await admin
      .from("employee_timesheets")
      .select(
        "id, status, timesheet_data, submitted_at, manager_comments, reviewed_by"
      )
      .eq("employee_id", employee.id)
      .eq("week_start_date", weekStartDate)
      .maybeSingle();

    if (lookupError) {
      console.error(
        "Existing timesheet lookup error:",
        lookupError
      );
      throw lookupError;
    }

    const existingData =
      (existing?.timesheet_data as TimesheetData) ?? {};

    const existingEntries = Array.isArray(
      existingData.entries
    )
      ? existingData.entries
      : [];

    let submittedDates = Array.isArray(
      existingData.submittedDates
    )
      ? existingData.submittedDates.filter(
          (date): date is string =>
            typeof date === "string" && isValidDate(date)
        )
      : [];

    const today = getTodayIndia();

    // Backward compatibility for old weekly submissions.
    if (
      existing?.status === "submitted" &&
      submittedDates.length === 0
    ) {
      submittedDates = weekDates.filter(
        (date) => date <= today
      );
    }

    // Do not allow changes to a fully submitted record.
    if (
      existing?.status === "submitted" &&
      weekDates.every((date) =>
        submittedDates.includes(date)
      )
    ) {
      return jsonError(
        "This timesheet has already been submitted.",
        409
      );
    }

    // Do not allow changes to reviewed records.
    if (
      existing &&
      !["draft", "rejected", "submitted"].includes(
        existing.status
      )
    ) {
      return jsonError(
        "This timesheet has already been reviewed.",
        409
      );
    }

    // Daily operations can only edit their selected date.
    if (
      isDaily &&
      submittedDates.includes(selectedDate!)
    ) {
      return jsonResponse(
        {
          success: false,
          error:
            "This day has already been submitted and cannot be edited.",
          submittedDates,
        },
        409
      );
    }

    // Protect already-submitted dates.
    const protectedDates = new Set<string>(
      submittedDates
    );

    if (isDaily) {
      weekDates.forEach((date) => {
        if (date !== selectedDate) {
          protectedDates.add(date);
        }
      });
    }

    // Merge entries without overwriting protected dates.
    const mergedEntries = mergeTimesheetEntries(
      existingEntries,
      timesheetData.entries,
      protectedDates,
      isDaily ? selectedDate : undefined
    );

    const totalHours = calculateHours(
      mergedEntries,
      isDaily ? selectedDate : undefined
    );

    if (action === "submit" && totalHours <= 0) {
      return jsonError(
        isDaily
          ? "Add working hours for this day before submitting."
          : "Add working hours before submitting your weekly timesheet.",
        400
      );
    }

    // Add submitted dates only after a submit action.
    if (action === "submit") {
      if (isDaily) {
        if (!submittedDates.includes(selectedDate!)) {
          submittedDates.push(selectedDate!);
        }
      } else {
        submittedDates = [...weekDates];
      }
    }

    submittedDates = [
      ...new Set(submittedDates),
    ].sort();

    // Weekly status is submitted only when all seven dates
    // have been submitted.
    const allDaysSubmitted = weekDates.every(
      (date) => submittedDates.includes(date)
    );

    const newStatus = allDaysSubmitted
      ? "submitted"
      : "draft";

    const now = new Date().toISOString();

    const finalTimesheetData: TimesheetData = {
      ...existingData,
      ...timesheetData,
      version: timesheetData.version ?? 1,
      entries: mergedEntries,
      comments:
        timesheetData.comments ??
        existingData.comments ??
        {},
      submittedDates,
    };

    const payload = {
      employee_id: employee.id,
      week_start_date: weekStartDate,
      timesheet_data: finalTimesheetData,
      status: newStatus,
      submitted_at:
        action === "submit"
          ? now
          : existing?.submitted_at ?? null,
      manager_comments:
        existing?.manager_comments ?? null,
      reviewed_by:
        existing?.status === "rejected"
          ? null
          : existing?.reviewed_by ?? null,
      updated_at: now,
    };

    // Save or update the weekly database record.
    let savedTimesheet;
    let saveError;

    if (existing?.id) {
      const result = await admin
        .from("employee_timesheets")
        .update(payload)
        .eq("id", existing.id)
        .select("*")
        .single();

      savedTimesheet = result.data;
      saveError = result.error;
    } else {
      const result = await admin
        .from("employee_timesheets")
        .insert({
          ...payload,
          created_at: now,
        })
        .select("*")
        .single();

      savedTimesheet = result.data;
      saveError = result.error;
    }

    if (saveError) {
      console.error(
        "Timesheet save database error:",
        saveError
      );
      throw saveError;
    }

    // Resolve manager reminder tickets after submission.
    let resolvedReminderTickets = 0;
    let ticketResolutionWarning: string | null = null;

    if (action === "submit") {
      const datesToResolve = isDaily
        ? [selectedDate!]
        : weekDates;

      const resolutionResult =
        await resolveTimesheetReminderTickets(
          admin,
          employee.id,
          datesToResolve
        );

      resolvedReminderTickets =
        resolutionResult.resolvedCount;

      ticketResolutionWarning =
        resolutionResult.warning;
    }

    // Notify reporting manager after submission.
    let managerNotificationSent = false;
    let notificationWarning: string | null = null;

    if (action === "submit") {
      const notificationResult =
        await notifyReportingManager(
          admin,
          employee,
          isDaily,
          selectedDate,
          weekStartDate,
          now
        );

      managerNotificationSent =
        notificationResult.sent;

      notificationWarning =
        notificationResult.warning;
    }

    const { data: benchTasks } = await admin
      .from("bench_tasks")
      .select("id, title, task_type, status")
      .eq("employee_id", employee.id)
      .not("status", "in", '("Completed","Cancelled")')
      .order("created_at", { ascending: false });

    return jsonResponse({
      success: true,
      benchTasks: benchTasks || [],

      message:
        action === "submit"
          ? isDaily
            ? "Daily timesheet submitted successfully."
            : "Weekly timesheet submitted successfully."
          : isDaily
            ? "Daily timesheet draft saved successfully."
            : "Weekly timesheet draft saved successfully.",

      timesheet: savedTimesheet,

      view: isDaily ? "day" : "week",

      selectedDate: isDaily ? selectedDate : null,

      weekStartDate,

      status: newStatus,

      submittedDates,

      isSubmitted: allDaysSubmitted,

      managerNotificationSent,

      notificationWarning,

      resolvedReminderTickets,

      ticketResolutionWarning,
    });
  } catch (error: unknown) {
    console.error(
      "Employee timesheet POST error:",
      error
    );

    return jsonError(
      error instanceof Error
        ? error.message
        : "Unable to save timesheet.",
      500
    );
  }
}
