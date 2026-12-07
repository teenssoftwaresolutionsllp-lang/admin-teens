
import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type TicketType =
  | "timesheet_not_submitted"
  | "attendance_missing";

type TicketBody = {
  employeeId?: string;
  attendanceDate?: string;
  ticketType?: TicketType;
  attendanceHours?: number;
  timesheetHours?: number;
};

function jsonError(message: string, status = 400) {
  return NextResponse.json(
    { success: false, message },
    { status }
  );
}

/**
 * Get authenticated reporting manager.
 */
async function getManager() {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      error: "Unauthorized. Please log in again.",
      status: 401,
      manager: null,
      admin: null,
    };
  }

  const admin = await createAdminClient();

  console.log("Logged-in Auth User ID:", user.id);

  // Do not select full_name because it is not required here.
  const { data: manager, error: managerError } = await admin
    .from("employees")
    .select("id, user_id, is_reporting_manager")
    .eq("user_id", user.id)
    .maybeSingle();

  if (managerError) {
    console.error("Manager lookup error:", {
      message: managerError.message,
      details: managerError.details,
      hint: managerError.hint,
      code: managerError.code,
    });

    return {
      error: "Unable to verify reporting manager.",
      status: 500,
      manager: null,
      admin: null,
    };
  }

  if (!manager) {
    console.error(
      "No employee record found for Auth user:",
      user.id
    );

    return {
      error: "Your employee account could not be found.",
      status: 403,
      manager: null,
      admin: null,
    };
  }

  if (manager.is_reporting_manager !== true) {
    return {
      error: "You are not authorized as a reporting manager.",
      status: 403,
      manager: null,
      admin: null,
    };
  }

  return {
    error: null,
    status: 200,
    manager,
    admin,
  };
}

/**
 * GET
 * Fetch tickets created by the logged-in manager.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await getManager();

    if (auth.error || !auth.manager || !auth.admin) {
      return jsonError(
        auth.error || "Unauthorized.",
        auth.status
      );
    }

    const date = request.nextUrl.searchParams.get("date");

    let query = auth.admin
      .from("attendance_timesheet_tickets")
      .select("*")
      .eq("manager_id", auth.manager.id)
      .order("created_at", { ascending: false });

    if (date) {
      query = query.eq("attendance_date", date);
    }

    const { data, error } = await query;

    if (error) {
      console.error("Fetch tickets error:", error);

      return jsonError(
        "Unable to fetch attendance-timesheet tickets.",
        500
      );
    }

    return NextResponse.json({
      success: true,
      tickets: data || [],
    });
  } catch (error) {
    console.error("GET tickets error:", error);

    return jsonError("Internal server error.", 500);
  }
}

/**
 * POST
 * Create a ticket and send a notification.
 *
 * timesheet_not_submitted -> Employee
 * attendance_missing      -> HR
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await getManager();

    if (auth.error || !auth.manager || !auth.admin) {
      return jsonError(
        auth.error || "Unauthorized.",
        auth.status
      );
    }

    const body = (await request.json()) as TicketBody;

    const {
      employeeId,
      attendanceDate,
      ticketType,
    } = body;

    const attendanceHours = Number(
      body.attendanceHours ?? 0
    );

    const timesheetHours = Number(
      body.timesheetHours ?? 0
    );

    // Validate required fields.
    if (!employeeId || !attendanceDate || !ticketType) {
      return jsonError(
        "Employee, attendance date, and ticket type are required."
      );
    }

    if (
      ticketType !== "timesheet_not_submitted" &&
      ticketType !== "attendance_missing"
    ) {
      return jsonError("Invalid ticket type.");
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(attendanceDate)) {
      return jsonError("Invalid attendance date.");
    }

    if (
      !Number.isFinite(attendanceHours) ||
      !Number.isFinite(timesheetHours) ||
      attendanceHours < 0 ||
      timesheetHours < 0
    ) {
      return jsonError("Invalid attendance or timesheet hours.");
    }

    // Verify that the employee belongs to this manager.
    const { data: employee, error: employeeError } =
      await auth.admin
        .from("employees")
        .select("id, user_id")
        .eq("id", employeeId)
        .eq("reporting_manager_id", auth.manager.id)
        .maybeSingle();

    if (employeeError) {
      console.error("Employee lookup error:", employeeError);

      return jsonError(
        "Unable to verify employee.",
        500
      );
    }

    if (!employee) {
      return jsonError(
        "This employee is not assigned to your team.",
        403
      );
    }

    // Check for an existing pending ticket.
    const { data: existingTicket, error: existingError } =
      await auth.admin
        .from("attendance_timesheet_tickets")
        .select("id, status")
        .eq("employee_id", employee.id)
        .eq("attendance_date", attendanceDate)
        .eq("ticket_type", ticketType)
        .eq("status", "pending")
        .maybeSingle();

    if (existingError) {
      console.error("Duplicate ticket lookup error:", existingError);

      return jsonError(
        "Unable to verify existing tickets.",
        500
      );
    }

    if (existingTicket) {
      return NextResponse.json(
        {
          success: false,
          duplicate: true,
          message:
            "A pending ticket already exists for this employee and date.",
          ticket: existingTicket,
        },
        { status: 409 }
      );
    }

    // Notification recipients.
    let recipients: string[] = [];
    let recipientType: "employee" | "hr";
    let title: string;
    let message: string;

    if (ticketType === "timesheet_not_submitted") {
      recipientType = "employee";

      if (!employee.user_id) {
        return jsonError(
          "This employee does not have a linked user account."
        );
      }

      recipients = [employee.user_id];

      title = "Timesheet Submission Reminder";

      message =
        `Your attendance has been recorded for ${attendanceDate}, ` +
        "but your timesheet is not submitted yet. " +
        "Please fill and submit your timesheet as soon as possible.";

    } else {
      recipientType = "hr";

      const { data: hrUsers, error: hrError } =
        await auth.admin
          .from("profiles")
          .select("id")
          .eq("role", "hr");

      if (hrError) {
        console.error("HR users lookup error:", hrError);

        return jsonError(
          "Unable to find HR notification recipients.",
          500
        );
      }

      recipients = (hrUsers || [])
        .map((profile) => profile.id)
        .filter(Boolean);

      if (recipients.length === 0) {
        return jsonError(
          "No HR users were found to receive this ticket.",
          400
        );
      }

      title = "Attendance Missing - HR Review Required";

      message =
        `Attendance login or logout is missing for an employee ` +
        `on ${attendanceDate}. The employee has submitted their timesheet. ` +
        "Please review the attendance.";
    }

    // Create ticket.
    const { data: ticket, error: insertError } =
      await auth.admin
        .from("attendance_timesheet_tickets")
        .insert({
          employee_id: employee.id,
          manager_id: auth.manager.id,
          attendance_date: attendanceDate,
          ticket_type: ticketType,
          recipient_type: recipientType,
          attendance_hours: attendanceHours,
          timesheet_hours: timesheetHours,
          status: "pending",
        })
        .select("*")
        .single();

    if (insertError) {
      console.error("Ticket creation error:", insertError);

      if (insertError.code === "23505") {
        return NextResponse.json(
          {
            success: false,
            duplicate: true,
            message:
              "A pending ticket already exists for this employee and date.",
          },
          { status: 409 }
        );
      }

      return jsonError(
        "Unable to create attendance-timesheet ticket.",
        500
      );
    }

    // Insert notifications.
    const notifications = recipients.map(
      (recipientUserId) => ({
        employee_id: employee.id,
        recipient_user_id: recipientUserId,
        title,
        message,
        type: "attendance",
        is_read: false,
      })
    );

    const { error: notificationError } =
      await auth.admin
        .from("notifications")
        .insert(notifications);

    if (notificationError) {
      console.error(
        "Notification insertion error:",
        notificationError
      );

      // Remove ticket if notification insertion fails.
      const { error: deleteError } = await auth.admin
        .from("attendance_timesheet_tickets")
        .delete()
        .eq("id", ticket.id);

      if (deleteError) {
        console.error("Ticket rollback error:", deleteError);
      }

      return jsonError(
        "Ticket could not be completed because notification delivery failed.",
        500
      );
    }

    return NextResponse.json(
      {
        success: true,
        message:
          recipientType === "employee"
            ? "Timesheet reminder notification sent to employee successfully."
            : "Attendance ticket sent to HR successfully.",
        ticket,
      },
      { status: 201 }
    );

  } catch (error) {
    console.error("POST attendance-timesheet tickets error:", error);

    return jsonError("Internal server error.", 500);
  }
}
