
import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type TicketBody = {
  employeeId?: string;
  attendanceDate?: string;
  proposedCheckIn?: string;
  proposedCheckOut?: string;
  reason?: string;
};

function jsonError(message: string, status = 400) {
  return NextResponse.json(
    { success: false, message },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

function isValidDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isValidTime(value: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

async function getManagerContext() {
  const supabase = await createClient();
  const admin = await createAdminClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      response: jsonError("Unauthorized. Please log in again.", 401),
    };
  }

  const { data: manager, error } = await admin
    .from("employees")
    .select("id, user_id, first_name, last_name, is_reporting_manager")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Manager lookup error:", error);
    return {
      response: jsonError("Unable to verify manager account.", 500),
    };
  }

  if (!manager || manager.is_reporting_manager !== true) {
    return {
      response: jsonError(
        "Only reporting managers can access these tickets.",
        403
      ),
    };
  }

  return { admin, manager };
}

// GET: Fetch tickets belonging to the manager's team.
export async function GET() {
  try {
    const context = await getManagerContext();

    if ("response" in context) {
      return context.response;
    }

    const { admin, manager } = context;

    const { data: team, error: teamError } = await admin
      .from("employees")
      .select("id, employee_id, first_name, last_name")
      .eq("reporting_manager_id", manager.id);

    if (teamError) {
      console.error("Team lookup error:", teamError);
      return jsonError("Unable to fetch team members.", 500);
    }

    const employeeIds = (team || []).map((item) => item.id);

    if (employeeIds.length === 0) {
      return NextResponse.json({
        success: true,
        tickets: [],
      });
    }

    const { data: tickets, error: ticketError } = await admin
      .from("attendance_regularizations")
      .select(`
        id,
        employee_id,
        attendance_date,
        proposed_check_in,
        proposed_check_out,
        reason,
        status,
        rejection_reason,
        reviewed_by,
        reviewed_at,
        created_at
      `)
      .in("employee_id", employeeIds)
      .order("created_at", { ascending: false });

    if (ticketError) {
      console.error("Ticket fetch error:", ticketError);
      return jsonError("Unable to fetch regularization tickets.", 500);
    }

    const employeeMap = new Map(
      (team || []).map((item) => [item.id, item])
    );

    const formattedTickets = (tickets || []).map((ticket) => {
      const employee = employeeMap.get(ticket.employee_id);

      return {
        ...ticket,
        employeeUuid: ticket.employee_id,
        employeeId: employee?.employee_id || "",
        employee: employee
          ? `${employee.first_name || ""} ${employee.last_name || ""}`.trim()
          : "Unknown Employee",
      };
    });

    return NextResponse.json({
      success: true,
      tickets: formattedTickets,
    });
  } catch (error) {
    console.error("GET regularization tickets error:", error);
    return jsonError("Unexpected error while fetching tickets.", 500);
  }
}

// POST: Create ticket and notify all HR users.
export async function POST(request: NextRequest) {
  try {
    const context = await getManagerContext();

    if ("response" in context) {
      return context.response;
    }

    const { admin, manager } = context;

    let body: TicketBody;

    try {
      body = await request.json();
    } catch {
      return jsonError("Invalid JSON request body.");
    }

    const employeeId = body.employeeId?.trim();
    const attendanceDate = body.attendanceDate?.trim();
    const proposedCheckIn = body.proposedCheckIn?.trim();
    const proposedCheckOut = body.proposedCheckOut?.trim();
    const reason = body.reason?.trim();

    if (
      !employeeId ||
      !attendanceDate ||
      !proposedCheckIn ||
      !proposedCheckOut ||
      !reason
    ) {
      return jsonError("Please provide all required ticket details.");
    }

    if (!isValidDate(attendanceDate)) {
      return jsonError("Invalid attendance date.");
    }

    if (
      !isValidTime(proposedCheckIn) ||
      !isValidTime(proposedCheckOut)
    ) {
      return jsonError("Invalid check-in or check-out time.");
    }

    if (proposedCheckOut <= proposedCheckIn) {
      return jsonError("Check-out time must be later than check-in time.");
    }

    if (reason.length < 5) {
      return jsonError("Please enter a valid reason.");
    }

    // Verify employee belongs to this reporting manager.
    const { data: employee, error: employeeError } = await admin
      .from("employees")
      .select("id, employee_id, first_name, last_name")
      .eq("id", employeeId)
      .eq("reporting_manager_id", manager.id)
      .maybeSingle();

    if (employeeError) {
      console.error("Employee verification error:", employeeError);
      return jsonError("Unable to verify employee.", 500);
    }

    if (!employee) {
      return jsonError("Employee does not belong to your team.", 403);
    }

    // Find HR users. profiles.id must match the authenticated user UUID.
    const { data: hrUsers, error: hrError } = await admin
      .from("profiles")
      .select("id, full_name")
      .eq("role", "hr");

    if (hrError) {
      console.error("HR users lookup error:", hrError);
      return jsonError("Unable to find HR users.", 500);
    }

    if (!hrUsers || hrUsers.length === 0) {
      return jsonError(
        "Ticket not submitted: no HR users were found.",
        404
      );
    }

    // Prevent duplicate active tickets.
    const { data: existingTickets, error: duplicateError } = await admin
      .from("attendance_regularizations")
      .select("id, status")
      .eq("employee_id", employee.id)
      .eq("attendance_date", attendanceDate)
      .not("status", "in", '("rejected","resolved")');

    if (duplicateError) {
      console.error("Duplicate check error:", duplicateError);
      return jsonError("Unable to check existing tickets.", 500);
    }

    if (existingTickets && existingTickets.length > 0) {
      return jsonError(
        "An active ticket already exists for this employee and date.",
        409
      );
    }

    // Create regularization ticket.
    const { data: ticket, error: insertError } = await admin
      .from("attendance_regularizations")
      .insert({
        employee_id: employee.id,
        submitted_by: manager.id,
        attendance_date: attendanceDate,
        proposed_check_in: proposedCheckIn,
        proposed_check_out: proposedCheckOut,
        reason,
        status: "pending",
      })
      .select(`
        id,
        employee_id,
        submitted_by,
        attendance_date,
        proposed_check_in,
        proposed_check_out,
        reason,
        status,
        created_at
      `)
      .single();

    if (insertError) {
      console.error("Ticket insert error:", insertError);
      return jsonError(
        `Unable to create ticket: ${insertError.message}`,
        500
      );
    }

    // Prepare a notification for every HR user.
    const employeeName =
      `${employee.first_name || ""} ${employee.last_name || ""}`.trim();

    const managerName =
      `${manager.first_name || ""} ${manager.last_name || ""}`.trim();

    const notificationRows = hrUsers.map((hr) => ({
      employee_id: employee.id,
      recipient_user_id: hr.id,
      title: "Attendance Regularization Request",
      message:
        `${managerName || "Reporting Manager"} submitted an attendance regularization request for ${employeeName || "an employee"} on ${attendanceDate}. ` +
        `Proposed check-in: ${proposedCheckIn}, proposed check-out: ${proposedCheckOut}. Reason: ${reason}`,
      type: "attendance",
      is_read: false,
    }));

    const { error: notificationError } = await admin
      .from("notifications")
      .insert(notificationRows);

    if (notificationError) {
      console.error("HR notification insert error:", notificationError);

      // Remove the ticket if notification creation fails,
      // so the manager can safely retry submission.
      const { error: rollbackError } = await admin
        .from("attendance_regularizations")
        .delete()
        .eq("id", ticket.id);

      if (rollbackError) {
        console.error("Ticket rollback error:", rollbackError);
      }

      return jsonError(
        `Ticket notification failed: ${notificationError.message}`,
        500
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: "Ticket submitted and HR notified successfully.",
        ticket: {
          ...ticket,
          employeeUuid: employee.id,
          employeeId: employee.employee_id || "",
          employee: employeeName,
        },
        notifiedHR: hrUsers.length,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST regularization ticket error:", error);

    return jsonError(
      error instanceof Error
        ? error.message
        : "Unexpected server error.",
      500
    );
  }
}
