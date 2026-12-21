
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

type ManagerAuthResult =
  | {
      success: true;
      manager: {
        id: string;
        user_id: string;
      };
      admin: Awaited<ReturnType<typeof createAdminClient>>;
    }
  | {
      success: false;
      message: string;
      status: number;
    };

function jsonError(message: string, status = 400) {
  return NextResponse.json(
    {
      success: false,
      message,
      error: message,
    },
    { status }
  );
}

function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }

  const [year, month, day] = date.split("-").map(Number);

  const parsedDate = new Date(
    Date.UTC(year, month - 1, day)
  );

  return (
    parsedDate.getUTCFullYear() === year &&
    parsedDate.getUTCMonth() === month - 1 &&
    parsedDate.getUTCDate() === day
  );
}

// ======================================================
// AUTHENTICATE REPORTING MANAGER
// ======================================================

async function getManager(): Promise<ManagerAuthResult> {
  const supabase = await createClient();
  const admin = await createAdminClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      success: false,
      message: "Unauthorized. Please log in again.",
      status: 401,
    };
  }

  const { data: profile, error: profileError } =
    await admin
      .from("profiles")
      .select("id, role")
      .eq("id", user.id)
      .maybeSingle();

  if (profileError) {
    console.error(
      "Manager profile lookup failed:",
      profileError
    );

    return {
      success: false,
      message: "Unable to verify your account.",
      status: 500,
    };
  }

  if (!profile) {
    return {
      success: false,
      message: "User profile not found.",
      status: 404,
    };
  }

  if (String(profile.role).toLowerCase() !== "employee") {
    return {
      success: false,
      message: "Only reporting managers can create these tickets.",
      status: 403,
    };
  }

  const { data: manager, error: managerError } =
    await admin
      .from("employees")
      .select("id, user_id, is_reporting_manager")
      .eq("user_id", user.id)
      .maybeSingle();

  if (managerError) {
    console.error(
      "Manager employee lookup failed:",
      managerError
    );

    return {
      success: false,
      message: "Unable to verify reporting manager.",
      status: 500,
    };
  }

  if (!manager) {
    return {
      success: false,
      message: "Employee profile not found.",
      status: 404,
    };
  }

  if (manager.is_reporting_manager !== true) {
    return {
      success: false,
      message: "You are not authorized as a reporting manager.",
      status: 403,
    };
  }

  return {
    success: true,
    manager: {
      id: manager.id,
      user_id: user.id,
    },
    admin,
  };
}

// ======================================================
// GET TICKETS
// ONLY PROJECT-ASSIGNED EMPLOYEES
// ======================================================

export async function GET(request: NextRequest) {
  try {
    const auth = await getManager();

    if (!auth.success) {
      return jsonError(auth.message, auth.status);
    }

    const date = request.nextUrl.searchParams.get("date");

    if (date && !isValidDate(date)) {
      return jsonError("Invalid attendance date.");
    }

    // Fetch only this manager's employees with projects.
    const { data: team, error: teamError } = await auth.admin
      .from("employees")
      .select("id")
      .eq("reporting_manager_id", auth.manager.id)
      .not("project_id", "is", null);

    if (teamError) {
      console.error(
        "Project-assigned team lookup failed:",
        teamError
      );

      return jsonError(
        "Unable to fetch project-assigned team members.",
        500
      );
    }

    const employeeIds = (team || []).map(
      (employee) => employee.id
    );

    // No project-assigned employees means no tickets.
    if (employeeIds.length === 0) {
      return NextResponse.json({
        success: true,
        tickets: [],
      });
    }

    let query = auth.admin
      .from("attendance_timesheet_tickets")
      .select("*")
      .eq("manager_id", auth.manager.id)
      .in("employee_id", employeeIds)
      .order("created_at", { ascending: false });

    if (date) {
      query = query.eq("attendance_date", date);
    }

    const { data: tickets, error } = await query;

    if (error) {
      console.error(
        "Fetch attendance-timesheet tickets failed:",
        error
      );

      return jsonError(
        "Unable to fetch attendance-timesheet tickets.",
        500
      );
    }

    return NextResponse.json({
      success: true,
      tickets: tickets ?? [],
    });
  } catch (error) {
    console.error(
      "GET attendance-timesheet tickets error:",
      error
    );

    return jsonError("Internal server error.", 500);
  }
}

// ======================================================
// POST CREATE TICKET
// ONLY PROJECT-ASSIGNED EMPLOYEES
// ======================================================

export async function POST(request: NextRequest) {
  try {
    // 1. Authenticate manager.
    const auth = await getManager();

    if (!auth.success) {
      return jsonError(auth.message, auth.status);
    }

    const { manager, admin } = auth;

    // 2. Read request body.
    let body: TicketBody;

    try {
      body = await request.json();
    } catch {
      return jsonError("Invalid request body.");
    }

    const {
      employeeId,
      attendanceDate,
      ticketType,
    } = body;

    if (
      !employeeId ||
      typeof employeeId !== "string" ||
      !attendanceDate ||
      typeof attendanceDate !== "string" ||
      !ticketType
    ) {
      return jsonError(
        "Employee, attendance date, and ticket type are required."
      );
    }

    // 3. Validate ticket type.
    if (
      ticketType !== "timesheet_not_submitted" &&
      ticketType !== "attendance_missing"
    ) {
      return jsonError("Invalid ticket type.");
    }

    // 4. Validate date.
    if (!isValidDate(attendanceDate)) {
      return jsonError("Invalid attendance date.");
    }

    // 5. Validate hours.
    const attendanceHours = Number(body.attendanceHours ?? 0);
    const timesheetHours = Number(body.timesheetHours ?? 0);

    if (
      !Number.isFinite(attendanceHours) ||
      !Number.isFinite(timesheetHours) ||
      attendanceHours < 0 ||
      attendanceHours > 24 ||
      timesheetHours < 0 ||
      timesheetHours > 24
    ) {
      return jsonError(
        "Attendance and timesheet hours must be between 0 and 24."
      );
    }

    // 6. Verify employee belongs to manager
    // AND already has an assigned project.
    const { data: employee, error: employeeError } =
      await admin
        .from("employees")
        .select(`
          id,
          user_id,
          employee_id,
          first_name,
          last_name,
          project_id
        `)
        .eq("id", employeeId)
        .eq("reporting_manager_id", manager.id)
        .not("project_id", "is", null)
        .maybeSingle();

    if (employeeError) {
      console.error(
        "Employee lookup failed:",
        employeeError
      );

      return jsonError(
        "Unable to verify employee.",
        500
      );
    }

    if (!employee) {
      return jsonError(
        "This employee is not assigned to your project team.",
        403
      );
    }

    // 7. Check existing pending ticket.
    const { data: existingTicket, error: existingError } =
      await admin
        .from("attendance_timesheet_tickets")
        .select("id, status, ticket_type")
        .eq("employee_id", employee.id)
        .eq("manager_id", manager.id)
        .eq("attendance_date", attendanceDate)
        .eq("ticket_type", ticketType)
        .eq("status", "pending")
        .maybeSingle();

    if (existingError) {
      console.error(
        "Existing ticket lookup failed:",
        existingError
      );

      return jsonError(
        "Unable to check existing tickets.",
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

    // 8. Prepare notification recipients.
    let recipients: string[] = [];
    let recipientType: "employee" | "hr";
    let title: string;
    let message: string;

    const employeeName =
      [employee.first_name, employee.last_name]
        .filter(Boolean)
        .join(" ") || "Employee";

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
        `Hello ${employeeName}, your attendance has been recorded for ${attendanceDate}, ` +
        "but your daily timesheet has not been submitted. " +
        "Please complete and submit your timesheet.";
    } else {
      recipientType = "hr";

      const { data: hrUsers, error: hrError } =
        await admin
          .from("profiles")
          .select("id")
          .eq("role", "hr");

      if (hrError) {
        console.error(
          "HR recipient lookup failed:",
          hrError
        );

        return jsonError(
          "Unable to find HR notification recipients.",
          500
        );
      }

      recipients = Array.from(
        new Set(
          (hrUsers ?? [])
            .map((profile: { id: string }) => profile.id)
            .filter(Boolean)
        )
      );

      if (recipients.length === 0) {
        return jsonError(
          "No HR users were found to receive this ticket."
        );
      }

      title = "Attendance Missing - HR Review Required";

      message =
        `Attendance login or logout is missing for ${employeeName} ` +
        `on ${attendanceDate}, but the employee has submitted their timesheet. ` +
        "Please review and take the necessary action.";
    }

    // 9. Insert ticket.
    const { data: ticket, error: insertError } =
      await admin
        .from("attendance_timesheet_tickets")
        .insert({
          employee_id: employee.id,
          manager_id: manager.id,
          attendance_date: attendanceDate,
          ticket_type: ticketType,
          recipient_type: recipientType,
          attendance_hours: attendanceHours,
          timesheet_hours: timesheetHours,
          status: "pending",
        })
        .select("*")
        .single();

    if (insertError || !ticket) {
      console.error(
        "Ticket insertion failed:",
        insertError
      );

      if (insertError?.code === "23505") {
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

    // 10. Insert notifications.
    const now = new Date().toISOString();

    const notifications = recipients.map(
      (recipientUserId) => ({
        employee_id: employee.id,
        recipient_user_id: recipientUserId,
        ticket_id: recipientType === "hr" ? ticket.id : null,
        title,
        message,
        type: "attendance",
        is_read: false,
        created_at: now,
      })
    );

    const {
      data: insertedNotifications,
      error: notificationError,
    } = await admin
      .from("notifications")
      .insert(notifications)
      .select(
        "id, employee_id, recipient_user_id, title, created_at"
      );

    if (notificationError) {
      console.error(
        "Ticket notification insertion failed:",
        notificationError
      );

      // Roll back ticket if notification insertion fails.
      const { error: deleteError } = await admin
        .from("attendance_timesheet_tickets")
        .delete()
        .eq("id", ticket.id);

      if (deleteError) {
        console.error(
          "Ticket rollback failed:",
          deleteError
        );
      }

      return jsonError(
        "Ticket could not be completed because notification creation failed.",
        500
      );
    }

    // 11. Return success.
    return NextResponse.json(
      {
        success: true,
        message:
          recipientType === "employee"
            ? "Timesheet reminder notification sent to employee successfully."
            : "Attendance ticket sent to HR successfully.",
        ticket,
        notificationSent: true,
        notificationsSent: recipients.length,
        insertedNotifications,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error(
      "POST attendance-timesheet tickets error:",
      error
    );

    return jsonError("Internal server error.", 500);
  }
}
