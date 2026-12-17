import { NextRequest, NextResponse } from "next/server";

import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

type ApiResult = {
  status: number;
  body: Record<string, unknown>;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: NextRequest,
  { params }: RouteContext
) {
  try {
    // 1. Authenticate using the Cognito access token.
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in again." },
        { status: 401 }
      );
    }

    // 2. Validate the WFH request ID.
    const { id } = await params;

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "Invalid WFH request ID." },
        { status: 400 }
      );
    }

    // 3. Validate the manager's decision.
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    if (typeof body !== "object" || body === null) {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const payload = body as {
      status?: unknown;
      rejectionReason?: unknown;
    };

    const newStatus =
      typeof payload.status === "string"
        ? payload.status.trim().toLowerCase()
        : "";

    if (!["approved", "rejected"].includes(newStatus)) {
      return NextResponse.json(
        { error: "Invalid WFH review status." },
        { status: 400 }
      );
    }

    const rejectionReason =
      typeof payload.rejectionReason === "string"
        ? payload.rejectionReason.trim()
        : "";

    if (newStatus === "rejected" && !rejectionReason) {
      return NextResponse.json(
        { error: "Please provide a rejection reason." },
        { status: 400 }
      );
    }

    if (rejectionReason.length > 1000) {
      return NextResponse.json(
        { error: "Rejection reason cannot exceed 1000 characters." },
        { status: 400 }
      );
    }

    // 4. Perform the review using the trusted Cognito identity.
    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId): Promise<ApiResult> => {
        // Resolve the manager from the existing HRMS profile UUID.
        const managerResult = await client.query<{
          id: string;
          user_id: string | null;
          is_reporting_manager: boolean | null;
        }>(
          `SELECT id, user_id, is_reporting_manager
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId]
        );

        const manager = managerResult.rows[0];

        if (!manager || manager.is_reporting_manager !== true) {
          return {
            status: 403,
            body: {
              error: "You are not authorized to review WFH requests.",
            },
          };
        }

        // Lock the request so concurrent reviews cannot both proceed.
        const requestResult = await client.query<{
          id: string;
          employee_id: string;
          request_date: string;
          reason: string | null;
          status: string;
        }>(
          `SELECT id, employee_id, request_date, reason, status
           FROM public.wfh_requests
           WHERE id = $1
           FOR UPDATE`,
          [id]
        );

        const wfhRequest = requestResult.rows[0];

        if (!wfhRequest) {
          return {
            status: 404,
            body: { error: "WFH request not found." },
          };
        }

        // Verify that this manager is assigned to the employee.
        const employeeResult = await client.query<{
          id: string;
          user_id: string | null;
          first_name: string | null;
          last_name: string | null;
          reporting_manager_id: string | null;
        }>(
          `SELECT id, user_id, first_name, last_name, reporting_manager_id
           FROM public.employees
           WHERE id = $1
           LIMIT 1`,
          [wfhRequest.employee_id]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return {
            status: 404,
            body: { error: "Employee record not found." },
          };
        }

        if (employee.reporting_manager_id !== manager.id) {
          return {
            status: 403,
            body: {
              error:
                "You are not the assigned reporting manager for this employee.",
            },
          };
        }

        // Only requests awaiting manager review can be processed.
        if (wfhRequest.status !== "pending_manager") {
          return {
            status: 409,
            body: {
              error:
                "This WFH request has already been reviewed or is no longer pending manager approval.",
            },
          };
        }

        // Manager approval -> pending HR review.
        // Manager rejection -> rejected.
        const nextStatus =
          newStatus === "approved" ? "pending" : "rejected";

        const updateResult = await client.query(
          `UPDATE public.wfh_requests
           SET status = $1
           WHERE id = $2
             AND status = 'pending_manager'
           RETURNING *`,
          [nextStatus, id]
        );

        if (updateResult.rowCount !== 1) {
          return {
            status: 409,
            body: {
              error:
                "This WFH request was already processed. Please refresh the page.",
            },
          };
        }

        const updatedRequest = updateResult.rows[0];

        const employeeName =
          `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim() ||
          "Employee";

        const requestDate = wfhRequest.request_date;

        // 5. Notifications are best-effort.
        // A notification failure must not undo the completed review.
        let notificationMessage = "";

        try {
          await client.query("SAVEPOINT manager_wfh_notifications");

          if (newStatus === "rejected") {
            if (!employee.user_id) {
              notificationMessage =
                "WFH request rejected, but employee notification could not be sent because the employee account is not linked.";
            } else {
              await client.query(
                `INSERT INTO public.notifications (
                   recipient_user_id,
                   employee_id,
                   title,
                   message,
                   type,
                   is_read
                 )
                 VALUES ($1, $2, $3, $4, 'wfh', false)`,
                [
                  employee.user_id,
                  employee.id,
                  "WFH Request Rejected",
                  `Your WFH request for ${requestDate} was rejected by your reporting manager. Reason: ${rejectionReason}`,
                ]
              );

              notificationMessage =
                "WFH request rejected successfully. Employee has been notified.";
            }
          } else {
            // Preserve the existing HR and CEO notification recipients.
            const hrUsersResult = await client.query<{ id: string }>(
              `SELECT id
               FROM public.profiles
               WHERE role IN ('hr', 'ceo')`
            );

            const hrUsers = hrUsersResult.rows;

            if (hrUsers.length === 0) {
              notificationMessage =
                "WFH request moved to HR approval, but no HR users were found for notification.";
            } else {
              for (const hrUser of hrUsers) {
                await client.query(
                  `INSERT INTO public.notifications (
                     recipient_user_id,
                     employee_id,
                     title,
                     message,
                     type,
                     is_read
                   )
                   VALUES ($1, $2, $3, $4, 'wfh', false)`,
                  [
                    hrUser.id,
                    employee.id,
                    "New WFH Request - HR Approval",
                    `${employeeName}'s WFH request for ${requestDate} has been approved by the reporting manager and is waiting for your final approval.`,
                  ]
                );
              }

              notificationMessage =
                "WFH request approved by manager and sent to HR for final approval.";
            }
          }

          await client.query(
            "RELEASE SAVEPOINT manager_wfh_notifications"
          );
        } catch (notificationError) {
          await client.query(
            "ROLLBACK TO SAVEPOINT manager_wfh_notifications"
          );
          await client.query(
            "RELEASE SAVEPOINT manager_wfh_notifications"
          );

          console.error(
            "Manager WFH notification error:",
            notificationError
          );

          notificationMessage =
            newStatus === "rejected"
              ? "WFH request rejected, but the employee notification could not be sent."
              : "WFH request moved to HR approval, but HR notifications could not be prepared.";
        }

        return {
          status: 200,
          body: {
            success: true,
            message: notificationMessage,
            request: updatedRequest,
          },
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Manager WFH PATCH error:", error);

    return NextResponse.json(
      { error: "Internal server error." },
      { status: 500 }
    );
  }
}
