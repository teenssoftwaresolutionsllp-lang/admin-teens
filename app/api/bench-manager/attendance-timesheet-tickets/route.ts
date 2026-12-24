import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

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
    { success: false, message, error: message },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;

  const [year, month, day] = date.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

async function getAccessToken() {
  const cookieStore = await cookies();
  const token = cookieStore.get("hrms_access_token")?.value;

  if (!token || !(await verifyCognitoAccessToken(token))) {
    return null;
  }

  return token;
}

export async function GET(request: NextRequest) {
  try {
    const accessToken = await getAccessToken();

    if (!accessToken) {
      return jsonError("Unauthorized. Please log in again.", 401);
    }

    const date = request.nextUrl.searchParams.get("date");

    if (date && !isValidDate(date)) {
      return jsonError("Invalid attendance date.");
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query(
          `SELECT id, role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const profile = profileResult.rows[0];

        if (!profile) {
          return { outcome: "profile_missing" as const };
        }

        if (profile.role !== "employee") {
          return { outcome: "forbidden" as const };
        }

        const managerResult = await client.query(
          `SELECT id, user_id, is_bench_manager
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId]
        );

        const manager = managerResult.rows[0];

        if (!manager) {
          return { outcome: "employee_missing" as const };
        }

        if (manager.is_bench_manager !== true) {
          return { outcome: "forbidden" as const };
        }

        const values: unknown[] = [manager.id];
        let dateCondition = "";

        if (date) {
          values.push(date);
          dateCondition = "AND attendance_date = $2";
        }

        const ticketResult = await client.query(
          `SELECT *
           FROM public.attendance_timesheet_tickets
           WHERE manager_id = $1
           ${dateCondition}
           ORDER BY created_at DESC`,
          values
        );

        return {
          outcome: "success" as const,
          tickets: ticketResult.rows,
        };
      }
    );

    if (result.outcome === "profile_missing") {
      return jsonError("User profile not found.", 404);
    }

    if (result.outcome === "employee_missing") {
      return jsonError("Employee profile not found.", 404);
    }

    if (result.outcome === "forbidden") {
      return jsonError(
        "You are not authorized as a Bench Manager.",
        403
      );
    }

    return NextResponse.json({
      success: true,
      tickets: result.tickets,
    });
  } catch (error) {
    console.error("GET attendance-timesheet tickets error:", error);
    return jsonError("Internal server error.", 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const accessToken = await getAccessToken();

    if (!accessToken) {
      return jsonError("Unauthorized. Please log in again.", 401);
    }

    let body: TicketBody;

    try {
      body = await request.json();
    } catch {
      return jsonError("Invalid request body.");
    }

    const { employeeId, attendanceDate, ticketType } = body;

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

    if (
      ticketType !== "timesheet_not_submitted" &&
      ticketType !== "attendance_missing"
    ) {
      return jsonError("Invalid ticket type.");
    }

    if (!isValidDate(attendanceDate)) {
      return jsonError("Invalid attendance date.");
    }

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

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query(
          `SELECT id, role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const profile = profileResult.rows[0];

        if (!profile) {
          return { outcome: "profile_missing" as const };
        }

        if (profile.role !== "employee") {
          return { outcome: "forbidden" as const };
        }

        const managerResult = await client.query(
          `SELECT id, user_id, is_bench_manager
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId]
        );

        const manager = managerResult.rows[0];

        if (!manager) {
          return { outcome: "employee_missing" as const };
        }

        if (manager.is_bench_manager !== true) {
          return { outcome: "forbidden" as const };
        }

        const employeeResult = await client.query(
          `SELECT id, user_id, employee_id, first_name, last_name
           FROM public.employees
           WHERE id = $1
             AND reporting_manager_id IS NULL
             AND COALESCE(is_reporting_manager, FALSE) = FALSE
             AND COALESCE(is_manager, FALSE) = FALSE
             AND COALESCE(is_bench_manager, FALSE) = FALSE
           LIMIT 1`,
          [employeeId]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return {
            outcome: "invalid" as const,
            message: "This employee is not assigned to your team.",
            status: 403,
          };
        }

        const existingResult = await client.query(
          `SELECT id, status, ticket_type
           FROM public.attendance_timesheet_tickets
           WHERE employee_id = $1
             AND manager_id = $2
             AND attendance_date = $3
             AND ticket_type = $4
             AND status = 'pending'
           LIMIT 1`,
          [employee.id, manager.id, attendanceDate, ticketType]
        );

        if (existingResult.rows.length > 0) {
          return {
            outcome: "duplicate" as const,
            ticket: existingResult.rows[0],
          };
        }

        const employeeName =
          [employee.first_name, employee.last_name]
            .filter(Boolean)
            .join(" ") || "Employee";

        let recipients: string[] = [];
        let recipientType: "employee" | "hr";
        let title: string;
        let message: string;

        if (ticketType === "timesheet_not_submitted") {
          recipientType = "employee";

          if (!employee.user_id) {
            return {
              outcome: "invalid" as const,
              message:
                "This employee does not have a linked user account.",
              status: 400,
            };
          }

          recipients = [employee.user_id];
          title = "Timesheet Submission Reminder";
          message =
            `Hello ${employeeName}, your attendance has been recorded for ${attendanceDate}, ` +
            "but your daily timesheet has not been submitted. " +
            "Please complete and submit your timesheet.";
        } else {
          recipientType = "hr";

          const hrResult = await client.query(
            `SELECT id
             FROM public.profiles
             WHERE role = 'hr'`
          );

          recipients = Array.from(
            new Set(
              hrResult.rows
                .map((row: { id: string }) => row.id)
                .filter(Boolean)
            )
          );

          if (recipients.length === 0) {
            return {
              outcome: "invalid" as const,
              message:
                "No HR users were found to receive this ticket.",
              status: 400,
            };
          }

          title = "Attendance Missing - HR Review Required";
          message =
            `Attendance login or logout is missing for ${employeeName} ` +
            `on ${attendanceDate}, but the employee has submitted their timesheet. ` +
            "Please review and take the necessary action.";
        }

        const insertResult = await client.query(
          `INSERT INTO public.attendance_timesheet_tickets (
             employee_id,
             manager_id,
             attendance_date,
             ticket_type,
             recipient_type,
             attendance_hours,
             timesheet_hours,
             status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
           RETURNING *`,
          [
            employee.id,
            manager.id,
            attendanceDate,
            ticketType,
            recipientType,
            attendanceHours,
            timesheetHours,
          ]
        );

        const ticket = insertResult.rows[0];

        await client.query(
          "SAVEPOINT attendance_ticket_notifications"
        );

        try {
          const values: unknown[] = [];
          const placeholders = recipients.map(
            (recipientUserId, index) => {
              const offset = index * 6;

              values.push(
                employee.id,
                recipientUserId,
                title,
                message,
                "attendance",
                false
              );

              return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6})`;
            }
          );

          const notificationResult = await client.query(
            `INSERT INTO public.notifications (
               employee_id,
               recipient_user_id,
               title,
               message,
               type,
               is_read
             )
             VALUES ${placeholders.join(", ")}
             RETURNING id, employee_id, recipient_user_id, title, created_at`,
            values
          );

          await client.query(
            "RELEASE SAVEPOINT attendance_ticket_notifications"
          );

          return {
            outcome: "success" as const,
            recipientType,
            recipientsCount: recipients.length,
            ticket,
            insertedNotifications: notificationResult.rows,
          };
        } catch (notificationError) {
          await client.query(
            "ROLLBACK TO SAVEPOINT attendance_ticket_notifications"
          );
          await client.query(
            "RELEASE SAVEPOINT attendance_ticket_notifications"
          );

          console.error(
            "Ticket notification insertion failed:",
            notificationError
          );

          await client.query(
            `DELETE FROM public.attendance_timesheet_tickets
             WHERE id = $1`,
            [ticket.id]
          );

          return {
            outcome: "notification_failed" as const,
          };
        }
      }
    );

    if (result.outcome === "profile_missing") {
      return jsonError("User profile not found.", 404);
    }

    if (result.outcome === "employee_missing") {
      return jsonError("Employee profile not found.", 404);
    }

    if (result.outcome === "forbidden") {
      return jsonError(
        "You are not authorized as a Bench Manager.",
        403
      );
    }

    if (result.outcome === "invalid") {
      return jsonError(result.message, result.status);
    }

    if (result.outcome === "duplicate") {
      return NextResponse.json(
        {
          success: false,
          duplicate: true,
          message:
            "A pending ticket already exists for this employee and date.",
          ticket: result.ticket,
        },
        { status: 409 }
      );
    }

    if (result.outcome === "notification_failed") {
      return jsonError(
        "Ticket could not be completed because notification creation failed.",
        500
      );
    }

    return NextResponse.json(
      {
        success: true,
        message:
          result.recipientType === "employee"
            ? "Timesheet reminder notification sent to employee successfully."
            : "Attendance ticket sent to HR successfully.",
        ticket: result.ticket,
        notificationSent: true,
        notificationsSent: result.recipientsCount,
        insertedNotifications: result.insertedNotifications,
      },
      { status: 201 }
    );
  } catch (error: any) {
    if (error?.code === "23505") {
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

    console.error(
      "POST attendance-timesheet tickets error:",
      error
    );

    return jsonError("Internal server error.", 500);
  }
}
