import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";
import { getBenchEffectiveDates } from "@/lib/bench-manager";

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
    .select("id, user_id, first_name, last_name, is_bench_manager")
    .eq("user_id", user.id)
    .maybeSingle();


  if (error) {
    console.error("Manager lookup error:", error);
    return {
      response: jsonError("Unable to verify manager account.", 500),
    };
  }

  if (!manager || manager.is_bench_manager !== true) {
    return {
      response: jsonError(
        "Only bench managers can access these tickets.",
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
      .is("reporting_manager_id", null)
      .or("is_reporting_manager.is.null,is_reporting_manager.eq.false")
      .or("is_manager.is.null,is_manager.eq.false")
      .or("is_bench_manager.is.null,is_bench_manager.eq.false");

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
      .is("reporting_manager_id", null)
      .or("is_reporting_manager.is.null,is_reporting_manager.eq.false")
      .or("is_manager.is.null,is_manager.eq.false")
      .or("is_bench_manager.is.null,is_bench_manager.eq.false")
      .maybeSingle();

    if (employeeError) {
      console.error("Employee verification error:", employeeError);
      return jsonError("Unable to verify employee.", 500);
    }

    if (!employee) {
      return jsonError("Employee does not belong to your team.", 403);
    }

    // Find HR users. profiles.id must match the authenticated user UUID.

    // Find HR users. Notification failure must not prevent ticket creation.
    const { data: hrUsers, error: hrError } = await admin
      .from("profiles")
      .select("id, full_name")
      .eq("role", "hr");

    if (hrError) {
      console.error("HR users lookup error:", hrError);
    }

    const benchStartMap = await getBenchEffectiveDates(admin, [employee.id]);
    const benchStart = benchStartMap.get(employee.id);
    if (benchStart && attendanceDate < benchStart) {
      return jsonError(
        `Cannot raise a regularization ticket for ${attendanceDate} because the employee joined the Bench on ${benchStart}.`,
        403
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

    // Create regularization ticket FIRST.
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

    // Notifications are secondary. Never delete a saved ticket if they fail.
    let notificationSent = false;

    const validHrUsers = hrUsers || [];

    if (!hrError && validHrUsers.length > 0) {
      const employeeName =
        `${employee.first_name || ""} ${employee.last_name || ""}`.trim();

      const managerName =
        `${manager.first_name || ""} ${manager.last_name || ""}`.trim();

      const notificationRows = validHrUsers.map((hr) => ({
        employee_id: employee.id,
        recipient_user_id: hr.id,
        title: "Attendance Regularization Request",
        message:
          `${managerName || "Bench Manager"} submitted an attendance regularization request for ${employeeName || "an employee"} on ${attendanceDate}. ` +
          `Proposed check-in: ${proposedCheckIn}, proposed check-out: ${proposedCheckOut}. Reason: ${reason}`,
        type: "attendance",
        is_read: false,
      }));

      const { error: notificationError } = await admin
        .from("notifications")
        .insert(notificationRows);

      if (notificationError) {
        console.error("HR notification insert error:", notificationError);
      } else {
        notificationSent = true;
      }
    } else {
      console.error(
        "Regularization ticket saved, but no HR notifications could be sent.",
        hrError
      );
    }

    const employeeName =
      `${employee.first_name || ""} ${employee.last_name || ""}`.trim();

    return NextResponse.json(
      {
        success: true,
        message: notificationSent
          ? "Ticket submitted and HR notified successfully."
          : "Ticket saved successfully, but HR notification could not be sent.",
        notificationSent,
        ticket: {
          ...ticket,
          employeeUuid: employee.id,
          employeeId: employee.employee_id || "",
          employee: employeeName,
        },
        notifiedHR: notificationSent ? validHrUsers.length : 0,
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
