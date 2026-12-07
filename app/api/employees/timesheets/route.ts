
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

type TimesheetBody = {
  weekStartDate?: string;
  timesheetData?: {
    version?: number;
    entries?: TimesheetEntry[];
    comments?: Record<string, string>;
    [key: string]: unknown;
  };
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
      "Cache-Control": "no-store, no-cache, must-revalidate",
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
    console.error("Employee profile lookup failed:", error);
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

  return (
    fullName ||
    employee.employee_id ||
    "An employee"
  );
}

// GET: Fetch the logged-in employee's weekly timesheet.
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
    const weekStartDate =
      searchParams.get("weekStartDate");

    if (
      !weekStartDate ||
      !isValidDate(weekStartDate)
    ) {
      return jsonError(
        "Invalid week start date.",
        400
      );
    }

    if (!isMonday(weekStartDate)) {
      return jsonError(
        "Week start date must be a Monday.",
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

    return jsonResponse({
      success: true,
      timesheet: data,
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

// POST: Save a draft or submit the weekly timesheet.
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

    if (
      !weekStartDate ||
      !isValidDate(weekStartDate) ||
      !timesheetData ||
      !Array.isArray(timesheetData.entries) ||
      !["save", "submit"].includes(action ?? "")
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

    const employee = await getLoggedInEmployee(user.id);

    if (!employee) {
      return jsonError(
        "Employee profile not found.",
        404
      );
    }

    // Validate all daily working hours.
    let totalHours = 0;

    for (const entry of timesheetData.entries) {
      const hours = entry.hours ?? {};

      for (const [date, value] of Object.entries(hours)) {
        if (!isValidDate(date)) {
          return jsonError(
            "Invalid timesheet entry date.",
            400
          );
        }

        // Entries must belong to the selected Monday-Sunday week.
        const entryDate = new Date(
          `${date}T00:00:00.000Z`
        );

        const weekStart = new Date(
          `${weekStartDate}T00:00:00.000Z`
        );

        const weekEnd = new Date(weekStart);
        weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);

        if (
          entryDate < weekStart ||
          entryDate > weekEnd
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

        totalHours += value;
      }
    }

    if (action === "submit" && totalHours <= 0) {
      return jsonError(
        "Add working hours before submitting your timesheet.",
        400
      );
    }

    const admin = await createAdminClient();

    // Find an existing weekly timesheet.
    const {
      data: existing,
      error: lookupError,
    } = await admin
      .from("employee_timesheets")
      .select("id, status")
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

    // Prevent changes to already submitted or reviewed records.
    if (
      existing &&
      !["draft", "rejected"].includes(existing.status)
    ) {
      return jsonError(
        "This timesheet has already been submitted or reviewed.",
        409
      );
    }

    const newStatus =
      action === "submit" ? "submitted" : "draft";

    const now = new Date().toISOString();

    const payload = {
      employee_id: employee.id,
      week_start_date: weekStartDate,
      timesheet_data: timesheetData,
      status: newStatus,
      submitted_at:
        newStatus === "submitted" ? now : null,
      updated_at: now,
    };

    let savedTimesheet;
    let saveError;

    if (existing) {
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

    // Notify the reporting manager after successful submission.
    let managerNotificationSent = false;
    let notificationWarning: string | null = null;

    if (action === "submit") {
      try {
        if (!employee.reporting_manager_id) {
          notificationWarning =
            "No reporting manager is assigned to your employee profile.";
        } else {
          const {
            data: manager,
            error: managerError,
          } = await admin
            .from("employees")
            .select(
              "id, user_id, is_reporting_manager"
            )
            .eq("id", employee.reporting_manager_id)
            .maybeSingle();

          if (managerError) {
            throw managerError;
          }

          if (!manager) {
            notificationWarning =
              "The assigned reporting manager was not found.";
          } else if (!manager.user_id) {
            notificationWarning =
              "The reporting manager has no linked user account.";
          } else if (
            manager.is_reporting_manager !== true
          ) {
            notificationWarning =
              "The assigned employee is not marked as a reporting manager.";
          } else {
            const employeeName =
              getEmployeeName(employee);

            const {
              error: notificationError,
            } = await admin
              .from("notifications")
              .insert({
                recipient_user_id: manager.user_id,
                employee_id: employee.id,
                title: "Timesheet Submitted",
                message: `${employeeName} submitted a timesheet for the week starting ${weekStartDate}.`,
                type: "timesheet_submitted",
                is_read: false,
                created_at: now,
              });

            if (notificationError) {
              throw notificationError;
            }

            managerNotificationSent = true;
          }
        }
      } catch (notificationError) {
        console.error(
          "Manager timesheet notification error:",
          notificationError
        );

        notificationWarning =
          "Timesheet was submitted, but the manager notification could not be sent.";
      }
    }

    return jsonResponse({
      success: true,
      message:
        newStatus === "submitted"
          ? managerNotificationSent
            ? "Timesheet submitted and reporting manager notified successfully."
            : "Timesheet submitted successfully."
          : "Timesheet draft saved successfully.",
      timesheet: savedTimesheet,
      managerNotificationSent,
      notificationWarning,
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
