import { NextRequest, NextResponse } from "next/server";

import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function getIndiaDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value
  );
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const accessToken =
      request.cookies.get("hrms_access_token")?.value;

    if (
      !accessToken ||
      !(await verifyCognitoAccessToken(accessToken))
    ) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const { id } = await params;

    if (!isValidUuid(id)) {
      return NextResponse.json(
        { success: false, error: "Invalid leave request ID." },
        { status: 400 }
      );
    }

    let body: Record<string, unknown>;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid request body." },
        { status: 400 }
      );
    }

    const status = body.status;
    const rejectionReason =
      typeof body.rejectionReason === "string"
        ? body.rejectionReason.trim()
        : "";

    if (status !== "approved" && status !== "rejected") {
      return NextResponse.json(
        {
          success: false,
          error: "Status must be approved or rejected.",
        },
        { status: 400 }
      );
    }

    if (
      status === "rejected" &&
      rejectionReason.length > 2000
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Rejection reason must not exceed 2000 characters.",
        },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        // Verify the mapped HRMS profile, not the Cognito sub.
        const actorResult = await client.query<{ role: string }>(
          `
            SELECT role
            FROM public.profiles
            WHERE id = $1
            LIMIT 1
          `,
          [actorId]
        );

        const actorRole = String(
          actorResult.rows[0]?.role ?? ""
        ).toLowerCase();

        if (actorRole !== "hr") {
          return {
            status: 403,
            body: {
              success: false,
              error: "Only HR users can review leave requests.",
            },
          };
        }

        // Fetch the request and employee's linked profile.
        const leaveResult = await client.query<{
          id: string;
          employee_id: string;
          employee_user_id: string | null;
          start_date: string;
          end_date: string;
          status: string;
        }>(
          `
            SELECT
              lr.id::text AS id,
              lr.employee_id::text AS employee_id,
              e.user_id::text AS employee_user_id,
              lr.start_date::text AS start_date,
              lr.end_date::text AS end_date,
              lr.status
            FROM public.leave_requests lr
            LEFT JOIN public.employees e
              ON e.id = lr.employee_id
            WHERE lr.id = $1
            LIMIT 1
          `,
          [id]
        );

        const leaveRequest = leaveResult.rows[0];

        if (!leaveRequest) {
          return {
            status: 404,
            body: {
              success: false,
              error: "Leave request not found.",
            },
          };
        }

        if (leaveRequest.status !== "pending") {
          return {
            status: 409,
            body: {
              success: false,
              error: `This leave request cannot be reviewed because its current status is "${leaveRequest.status}".`,
            },
          };
        }

        // Preserve the existing India-date expiry behavior.
        const today = getIndiaDate();

        if (leaveRequest.end_date < today) {
          const expired = await client.query(
            `
              UPDATE public.leave_requests
              SET status = 'expired'
              WHERE id = $1
                AND status = 'pending'
                AND end_date < $2::date
              RETURNING id
            `,
            [id, today]
          );

          return {
            status: 409,
            body: {
              success: false,
              expired: expired.rows.length > 0,
              error:
                expired.rows.length > 0
                  ? "This leave request has expired because its leave period has already ended."
                  : "This leave request is no longer pending or has already been updated.",
            },
          };
        }

        // The database function performs the final review and
        // normal leave-balance deduction atomically.
        const reviewResult = await client.query<{
          success: boolean;
        }>(
          `
            SELECT public.review_leave_request_atomic(
              $1::uuid,
              $2::text,
              $3::uuid,
              $4::text
            ) AS success
          `,
          [
            id,
            status,
            actorId,
            status === "rejected"
              ? rejectionReason || null
              : null,
          ]
        );

        if (reviewResult.rows[0]?.success !== true) {
          return {
            status: 400,
            body: {
              success: false,
              error: "Unable to review this leave request.",
            },
          };
        }

        const title =
          status === "approved"
            ? "Leave Request Approved"
            : "Leave Request Rejected";

        const dateRange =
          `${leaveRequest.start_date} to ${leaveRequest.end_date}`;

        const message =
          status === "approved"
            ? `Your leave request (${dateRange}) has been approved by HR.`
            : `Your leave request (${dateRange}) has been rejected by HR.${
                rejectionReason
                  ? ` Reason: ${rejectionReason}`
                  : ""
              }`;

        // Notification failure must not undo a successful review.
        let notificationCreated = false;

        if (leaveRequest.employee_user_id) {
          await client.query(
            "SAVEPOINT leave_review_notification"
          );

          try {
            await client.query(
              `
                INSERT INTO public.notifications (
                  employee_id,
                  recipient_user_id,
                  title,
                  message,
                  type,
                  is_read
                )
                VALUES ($1, $2, $3, $4, 'leave', false)
              `,
              [
                leaveRequest.employee_id,
                leaveRequest.employee_user_id,
                title,
                message,
              ]
            );

            await client.query(
              "RELEASE SAVEPOINT leave_review_notification"
            );

            notificationCreated = true;
          } catch (notificationError) {
            await client.query(
              "ROLLBACK TO SAVEPOINT leave_review_notification"
            );
            await client.query(
              "RELEASE SAVEPOINT leave_review_notification"
            );

            console.error(
              "Failed to create employee leave notification:",
              notificationError instanceof Error
                ? notificationError.message
                : notificationError
            );
          }
        } else {
          console.error(
            "Leave review notification skipped: employee has no linked profile.",
            leaveRequest.employee_id
          );
        }

        return {
          status: 200,
          body: {
            success: true,
            notificationCreated,
            ...(notificationCreated
              ? {}
              : {
                  notificationMessage:
                    "Leave was reviewed, but the employee notification could not be saved.",
                }),
          },
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "An unexpected error occurred.";

    console.error("Leave review API error:", message);

    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
