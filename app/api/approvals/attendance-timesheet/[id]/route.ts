import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type ReviewBody = {
  action?: "approve" | "reject";
  rejectionReason?: string;
};

function jsonError(message: string, status = 400) {
  return NextResponse.json(
    { success: false, message, error: message },
    { status }
  );
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const token = request.cookies.get("hrms_access_token")?.value;

    if (!token) {
      return jsonError("Unauthorized. Please log in again.", 401);
    }

    const verified = await verifyCognitoAccessToken(token);
    if (!verified) {
      return jsonError("Your session could not be verified. Please log in again.", 401);
    }

    const { id } = await context.params;
    if (!id || !UUID_REGEX.test(id)) {
      return jsonError("Invalid attendance ticket ID.");
    }

    let body: ReviewBody;
    try {
      body = await request.json();
    } catch {
      return jsonError("Invalid request body.");
    }

    const action = body.action;
    if (action !== "approve" && action !== "reject") {
      return jsonError("Action must be approve or reject.");
    }

    const rejectionReason = String(body.rejectionReason ?? "").trim();

    if (action === "reject" && !rejectionReason) {
      return jsonError("Please provide a rejection reason.");
    }

    if (rejectionReason.length > 2000) {
      return jsonError("Rejection reason cannot exceed 2000 characters.");
    }

    const result = await withCognitoTransaction(
      token,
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
          return {
            status: 404,
            body: { success: false, message: "User profile not found." },
          };
        }

        if (profile.role !== "hr" && profile.role !== "ceo") {
          return {
            status: 403,
            body: {
              success: false,
              message: "Only HR or CEO can review attendance tickets.",
            },
          };
        }

        const ticketResult = await client.query(
          `SELECT id, employee_id, attendance_date, ticket_type,
                  attendance_hours, timesheet_hours, status
           FROM public.attendance_timesheet_tickets
           WHERE id = $1
           FOR UPDATE`,
          [id]
        );

        const ticket = ticketResult.rows[0];

        if (!ticket) {
          return {
            status: 404,
            body: {
              success: false,
              message: "Attendance ticket or employee record not found.",
            },
          };
        }

        if (ticket.ticket_type !== "attendance_missing") {
          return {
            status: 409,
            body: {
              success: false,
              message: "This endpoint only reviews attendance-missing tickets.",
            },
          };
        }

        if (ticket.status !== "pending") {
          return {
            status: 409,
            body: {
              success: false,
              message: "This attendance ticket has already been reviewed.",
            },
          };
        }

        const employeeResult = await client.query(
          `SELECT id
           FROM public.employees
           WHERE id = $1
           LIMIT 1`,
          [ticket.employee_id]
        );

        if (!employeeResult.rows[0]) {
          return {
            status: 404,
            body: {
              success: false,
              message: "Attendance ticket or employee record not found.",
            },
          };
        }

        if (action === "approve") {
          const approvedHours = Number(ticket.timesheet_hours);

          if (!Number.isFinite(approvedHours) ||
              approvedHours <= 0 ||
              approvedHours > 24) {
            return {
              status: 409,
              body: {
                success: false,
                message:
                  "Cannot approve: submitted timesheet hours must be greater than zero and no more than 24.",
              },
            };
          }

          const attendanceResult = await client.query(
            `INSERT INTO public.attendance_logs (
               employee_id,
               attendance_date,
               total_hours,
               status,
               is_regularized,
               hr_decision_by,
               hr_decision_at,
               hr_decision_reason
             )
             VALUES ($1, $2, $3, 'present', TRUE, $4, NOW(),
                     'Approved through attendance-missing ticket')
             ON CONFLICT (employee_id, attendance_date)
             DO UPDATE SET
               total_hours = EXCLUDED.total_hours,
               status = 'present',
               is_regularized = TRUE,
               hr_decision_by = EXCLUDED.hr_decision_by,
               hr_decision_at = EXCLUDED.hr_decision_at,
               hr_decision_reason = EXCLUDED.hr_decision_reason
             WHERE public.attendance_logs.hr_decision_by IS NULL
             RETURNING id, employee_id, attendance_date, check_in_time,
                       check_out_time, total_hours, status, is_regularized`,
            [ticket.employee_id, ticket.attendance_date, approvedHours, actorId]
          );

          if (attendanceResult.rowCount === 0) {
            return {
              status: 409,
              body: {
                success: false,
                message:
                  "Cannot approve: this attendance record already has an HR decision.",
              },
            };
          }

          const updateResult = await client.query(
            `UPDATE public.attendance_timesheet_tickets
             SET status = 'resolved',
                 reviewed_by = $2,
                 reviewed_at = NOW(),
                 rejection_reason = NULL
             WHERE id = $1 AND status = 'pending'
             RETURNING *`,
            [id, actorId]
          );

          if (updateResult.rowCount !== 1) {
            throw new Error("Attendance ticket changed during review.");
          }

          return {
            status: 200,
            body: {
              success: true,
              message: "Attendance approved and regularized successfully.",
              result: {
                ticket: updateResult.rows[0],
                attendance: attendanceResult.rows[0],
              },
            },
          };
        }

        const updateResult = await client.query(
          `UPDATE public.attendance_timesheet_tickets
           SET status = 'rejected',
               rejection_reason = $2,
               reviewed_by = $3,
               reviewed_at = NOW()
           WHERE id = $1 AND status = 'pending'
           RETURNING *`,
          [id, rejectionReason, actorId]
        );

        if (updateResult.rowCount !== 1) {
          throw new Error("Attendance ticket changed during review.");
        }

        return {
          status: 200,
          body: {
            success: true,
            message: "Attendance ticket rejected successfully.",
            result: {
              ticket: updateResult.rows[0],
              rejectionReason: updateResult.rows[0].rejection_reason,
            },
          },
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("POST attendance ticket review error:", error);
    return jsonError("Unable to process attendance review.", 500);
  }
}
