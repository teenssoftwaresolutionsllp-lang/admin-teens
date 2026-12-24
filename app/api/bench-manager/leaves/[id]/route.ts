import { NextRequest, NextResponse } from "next/server";

import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

type ManagerRow = {
  id: string;
  user_id: string | null;
  first_name: string;
  last_name: string;
  is_bench_manager: boolean | null;
};

type LeaveRequestRow = {
  id: string;
  employee_id: string;
  leave_type_id: string | null;
  start_date: string;
  end_date: string;
  status: string;
};

type EmployeeRow = {
  id: string;
  user_id: string | null;
  first_name: string;
  last_name: string;
  reporting_manager_id: string | null;
};

type HrProfileRow = {
  id: string;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: NextRequest,
  { params }: RouteContext
) {
  try {
    // 1. Authenticate the Cognito user.
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in again." },
        { status: 401 }
      );
    }

    // 2. Validate the leave request ID.
    const { id } = await params;

    if (!id || !UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "Invalid leave request ID." },
        { status: 400 }
      );
    }

    // 3. Read and validate the manager's action.
    let body: {
      status?: string;
      rejectionReason?: string;
    };

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const newStatus = body.status?.trim().toLowerCase();

    if (newStatus !== "approved" && newStatus !== "rejected") {
      return NextResponse.json(
        { error: "Invalid leave review status." },
        { status: 400 }
      );
    }

    const rejectionReason =
      typeof body.rejectionReason === "string"
        ? body.rejectionReason.trim()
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

    // 4. Resolve the authenticated profile and perform the review
    //    inside the signed Cognito database transaction.
    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        // Find the employee record belonging to this profile.
        const managerResult = await client.query<ManagerRow>(
          `SELECT id, user_id, first_name, last_name, is_bench_manager
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId]
        );

        const manager = managerResult.rows[0];

        if (!manager) {
          return {
            status: 403,
            body: { error: "Manager employee record not found." },
          };
        }

        if (manager.is_bench_manager !== true) {
          return {
            status: 403,
            body: {
              error: "You are not authorized as a bench manager to review leave requests.",
            },
          };
        }

        // Lock the request so two simultaneous reviews cannot both proceed.
        const leaveResult = await client.query<LeaveRequestRow>(
          `SELECT id, employee_id, leave_type_id, start_date, end_date, status
           FROM public.leave_requests
           WHERE id = $1
           FOR UPDATE`,
          [id]
        );

        const leaveRequest = leaveResult.rows[0];

        if (!leaveRequest) {
          return {
            status: 404,
            body: { error: "Leave request not found." },
          };
        }

        if (!leaveRequest.employee_id) {
          return {
            status: 400,
            body: { error: "Leave request has no employee assigned." },
          };
        }

        // employee_id references employees.id, while user_id references
        // the employee's profile UUID.
        const employeeResult = await client.query<EmployeeRow>(
          `SELECT id, user_id, first_name, last_name, reporting_manager_id
           FROM public.employees
           WHERE id = $1
             AND reporting_manager_id IS NULL
             AND COALESCE(is_reporting_manager, FALSE) = FALSE
             AND COALESCE(is_manager, FALSE) = FALSE
             AND COALESCE(is_bench_manager, FALSE) = FALSE
           LIMIT 1`,
          [leaveRequest.employee_id]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return {
            status: 404,
            body: { error: "Employee record not found." },
          };
        }

        if (
          employee.reporting_manager_id !== null
        ) {
          return {
            status: 403,
            body: {
              error: "This employee is not part of the Bench Manager team.",
            },
          };
        }

        if (leaveRequest.status !== "pending_manager") {
          return {
            status: 409,
            body: {
              error:
                "This leave request has already been reviewed or is no longer pending manager approval.",
            },
          };
        }

        // Manager approval sends the request to HR.
        // Manager rejection sends it back as rejected.
        const nextStatus =
          newStatus === "approved" ? "pending" : "rejected";

        const updateResult = await client.query<{
          id: string;
          status: string;
        }>(
          `UPDATE public.leave_requests
           SET status = $1,
               manager_reviewed_by = $2,
               manager_reviewed_at = NOW(),
               manager_rejection_reason = $3
           WHERE id = $4
             AND status = 'pending_manager'
           RETURNING id, status`,
          [
            nextStatus,
            actorId,
            newStatus === "rejected" ? rejectionReason : null,
            id,
          ]
        );

        const updatedRequest = updateResult.rows[0];

        if (!updatedRequest) {
          return {
            status: 409,
            body: {
              error:
                "This leave request was already reviewed. Please refresh the page.",
            },
          };
        }

        // Notifications are best-effort. A notification failure must not
        // undo the manager's successfully saved review.
        await client.query("SAVEPOINT manager_leave_notifications");

        try {
          if (newStatus === "approved") {
            // Notify HR for final approval.
            const hrResult = await client.query<HrProfileRow>(
              `SELECT id
               FROM public.profiles
               WHERE LOWER(role) = 'hr'`
            );

            for (const hrProfile of hrResult.rows) {
              await client.query(
                `INSERT INTO public.notifications
                   (employee_id, recipient_user_id, title, message, type, is_read)
                 VALUES ($1, $2, $3, $4, $5, FALSE)`,
                [
                  employee.id,
                  hrProfile.id,
                  "Leave request awaiting HR approval",
                  `${employee.first_name} ${employee.last_name}'s leave request has been approved by the bench manager and is awaiting your final review.`,
                  "leave",
                ]
              );
            }
          } else if (employee.user_id) {
            // Notify the employee when the manager rejects the request.
            await client.query(
              `INSERT INTO public.notifications
                 (employee_id, recipient_user_id, title, message, type, is_read)
               VALUES ($1, $2, $3, $4, $5, FALSE)`,
              [
                employee.id,
                employee.user_id,
                "Leave request rejected",
                `Your leave request was rejected by your bench manager. Reason: ${rejectionReason}`,
                "leave",
              ]
            );
          }

          await client.query("RELEASE SAVEPOINT manager_leave_notifications");
        } catch (notificationError) {
          await client.query(
            "ROLLBACK TO SAVEPOINT manager_leave_notifications"
          );
          await client.query(
            "RELEASE SAVEPOINT manager_leave_notifications"
          );

          console.error(
            "Manager leave notification error:",
            notificationError
          );
        }

        return {
          status: 200,
          body: {
            success: true,
            message:
              newStatus === "approved"
                ? "Leave approved by manager and sent to HR for final approval."
                : "Leave request rejected successfully.",
            leaveRequest: updatedRequest,
          },
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Manager leave review API error:", error);

    return NextResponse.json(
      { error: "Unable to process the manager leave review." },
      { status: 500 }
    );
  }
}
