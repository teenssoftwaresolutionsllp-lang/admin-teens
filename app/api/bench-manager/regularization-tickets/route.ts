import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

function isValidTime(value: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export async function GET() {
  try {
    const cookieStore = await cookies();
    const accessToken = cookieStore.get("hrms_access_token")?.value;

    if (
      !accessToken ||
      !(await verifyCognitoAccessToken(accessToken))
    ) {
      return jsonError("Unauthorized. Please log in again.", 401);
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const managerResult = await client.query(
          `SELECT id, user_id, first_name, last_name,
                  is_bench_manager
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId]
        );

        const manager = managerResult.rows[0];

        if (!manager || manager.is_bench_manager !== true) {
          return { outcome: "forbidden" as const };
        }

        const teamResult = await client.query(
          `SELECT id, employee_id, first_name, last_name
           FROM public.employees
           WHERE reporting_manager_id IS NULL
             AND COALESCE(is_reporting_manager, FALSE) = FALSE
             AND COALESCE(is_manager, FALSE) = FALSE
             AND COALESCE(is_bench_manager, FALSE) = FALSE`
        );

        const team = teamResult.rows;
        const employeeIds = team.map((item: any) => item.id);

        if (employeeIds.length === 0) {
          return {
            outcome: "success" as const,
            tickets: [],
          };
        }

        const ticketResult = await client.query(
          `SELECT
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
           FROM public.attendance_regularizations
           WHERE employee_id = ANY($1::uuid[])
           ORDER BY created_at DESC`,
          [employeeIds]
        );

        const employeeMap = new Map(
          team.map((item: any) => [item.id, item])
        );

        const formattedTickets = ticketResult.rows.map(
          (ticket: any) => {
            const employee: any = employeeMap.get(
              ticket.employee_id
            );

            return {
              ...ticket,
              employeeUuid: ticket.employee_id,
              employeeId: employee?.employee_id || "",
              employee: employee
                ? `${employee.first_name || ""} ${employee.last_name || ""}`.trim()
                : "Unknown Employee",
            };
          }
        );

        return {
          outcome: "success" as const,
          tickets: formattedTickets,
        };
      }
    );

    if (result.outcome === "forbidden") {
      return jsonError(
        "Only bench managers can access these tickets.",
        403
      );
    }

    return NextResponse.json({
      success: true,
      tickets: result.tickets,
    });
  } catch (error) {
    console.error("GET regularization tickets error:", error);
    return jsonError(
      "Unexpected error while fetching tickets.",
      500
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const accessToken = cookieStore.get("hrms_access_token")?.value;

    if (
      !accessToken ||
      !(await verifyCognitoAccessToken(accessToken))
    ) {
      return jsonError("Unauthorized. Please log in again.", 401);
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const managerResult = await client.query(
          `SELECT id, user_id, first_name, last_name,
                  is_bench_manager
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId]
        );

        const manager = managerResult.rows[0];

        if (!manager || manager.is_bench_manager !== true) {
          return {
            outcome: "forbidden" as const,
          };
        }

        let body: TicketBody;

        try {
          body = await request.json();
        } catch {
          return {
            outcome: "invalid" as const,
            message: "Invalid JSON request body.",
            status: 400,
          };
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
          return {
            outcome: "invalid" as const,
            message: "Please provide all required ticket details.",
            status: 400,
          };
        }

        if (!isValidDate(attendanceDate)) {
          return {
            outcome: "invalid" as const,
            message: "Invalid attendance date.",
            status: 400,
          };
        }

        if (
          !isValidTime(proposedCheckIn) ||
          !isValidTime(proposedCheckOut)
        ) {
          return {
            outcome: "invalid" as const,
            message: "Invalid check-in or check-out time.",
            status: 400,
          };
        }

        if (proposedCheckOut <= proposedCheckIn) {
          return {
            outcome: "invalid" as const,
            message: "Check-out time must be later than check-in time.",
            status: 400,
          };
        }

        if (reason.length < 5) {
          return {
            outcome: "invalid" as const,
            message: "Please enter a valid reason.",
            status: 400,
          };
        }

        const employeeResult = await client.query(
          `SELECT id, employee_id, first_name, last_name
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
            message: "Employee does not belong to your team.",
            status: 403,
          };
        }

        const duplicateResult = await client.query(
          `SELECT id, status
           FROM public.attendance_regularizations
           WHERE employee_id = $1
             AND attendance_date = $2
             AND status NOT IN ('rejected', 'resolved')`,
          [employee.id, attendanceDate]
        );

        if (duplicateResult.rows.length > 0) {
          return {
            outcome: "invalid" as const,
            message:
              "An active ticket already exists for this employee and date.",
            status: 409,
          };
        }

        const insertResult = await client.query(
          `INSERT INTO public.attendance_regularizations (
             employee_id,
             submitted_by,
             attendance_date,
             proposed_check_in,
             proposed_check_out,
             reason,
             status
           )
           VALUES ($1, $2, $3, $4, $5, $6, 'pending')
           RETURNING
             id,
             employee_id,
             submitted_by,
             attendance_date,
             proposed_check_in,
             proposed_check_out,
             reason,
             status,
             created_at`,
          [
            employee.id,
            manager.id,
            attendanceDate,
            proposedCheckIn,
            proposedCheckOut,
            reason,
          ]
        );

        const ticket = insertResult.rows[0];

        // Notifications are secondary. Use a savepoint so a notification
        // failure does not roll back the ticket.
        let notificationSent = false;
        let notifiedHR = 0;

        try {
          await client.query("SAVEPOINT hr_notification_savepoint");

          const hrResult = await client.query(
            `SELECT id, full_name
             FROM public.profiles
             WHERE role = 'hr'`
          );

          const hrUsers = hrResult.rows;

          if (hrUsers.length > 0) {
            const employeeName =
              `${employee.first_name || ""} ${employee.last_name || ""}`.trim();

            const managerName =
              `${manager.first_name || ""} ${manager.last_name || ""}`.trim();

            const message =
              `${managerName || "Bench Manager"} submitted an attendance regularization request for ${employeeName || "an employee"} on ${attendanceDate}. ` +
              `Proposed check-in: ${proposedCheckIn}, proposed check-out: ${proposedCheckOut}. Reason: ${reason}`;

            const values: unknown[] = [];
            const valueRows = hrUsers.map((hr: any, index: number) => {
              const offset = index * 6;
              values.push(
                employee.id,
                hr.id,
                "Attendance Regularization Request",
                message,
                "attendance",
                false
              );

              return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6})`;
            });

            await client.query(
              `INSERT INTO public.notifications (
                 employee_id,
                 recipient_user_id,
                 title,
                 message,
                 type,
                 is_read
               )
               VALUES ${valueRows.join(", ")}`,
              values
            );

            notificationSent = true;
            notifiedHR = hrUsers.length;
          }

          await client.query("RELEASE SAVEPOINT hr_notification_savepoint");
        } catch (notificationError) {
          await client.query(
            "ROLLBACK TO SAVEPOINT hr_notification_savepoint"
          );
          await client.query(
            "RELEASE SAVEPOINT hr_notification_savepoint"
          );

          console.error(
            "HR notification insert error:",
            notificationError
          );
        }

        const employeeName =
          `${employee.first_name || ""} ${employee.last_name || ""}`.trim();

        return {
          outcome: "created" as const,
          notificationSent,
          notifiedHR,
          ticket: {
            ...ticket,
            employeeUuid: employee.id,
            employeeId: employee.employee_id || "",
            employee: employeeName,
          },
        };
      }
    );

    if (result.outcome === "forbidden") {
      return jsonError(
        "Only bench managers can access these tickets.",
        403
      );
    }

    if (result.outcome === "invalid") {
      return jsonError(result.message, result.status);
    }

    return NextResponse.json(
      {
        success: true,
        message: result.notificationSent
          ? "Ticket submitted and HR notified successfully."
          : "Ticket saved successfully, but HR notification could not be sent.",
        notificationSent: result.notificationSent,
        ticket: result.ticket,
        notifiedHR: result.notifiedHR,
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
