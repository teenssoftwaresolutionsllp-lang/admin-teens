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
    const accessToken =
      request.cookies.get("hrms_access_token")?.value;

    if (
      !accessToken ||
      !(await verifyCognitoAccessToken(accessToken))
    ) {
      return NextResponse.json(
        { error: "Unauthorized." },
        { status: 401 }
      );
    }

    const { id } = await params;

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "Invalid WFH request ID." },
        { status: 400 }
      );
    }

    let body: Record<string, unknown>;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const status =
      typeof body.status === "string"
        ? body.status.trim().toLowerCase()
        : "";

    const rejectionReason =
      typeof body.rejection_reason === "string"
        ? body.rejection_reason.trim()
        : "";

    if (status !== "approved" && status !== "rejected") {
      return NextResponse.json(
        { error: "Select approve or reject." },
        { status: 400 }
      );
    }

    if (status === "rejected" && !rejectionReason) {
      return NextResponse.json(
        { error: "A rejection reason is required." },
        { status: 400 }
      );
    }

    if (rejectionReason.length > 1000) {
      return NextResponse.json(
        { error: "Rejection reason cannot exceed 1000 characters." },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId): Promise<ApiResult> => {
        const profileResult = await client.query<{
          role: string | null;
        }>(
          `
            SELECT role
            FROM public.profiles
            WHERE id = $1
            LIMIT 1
          `,
          [actorId]
        );

        const role = String(
          profileResult.rows[0]?.role ?? ""
        ).toLowerCase();

        if (role !== "hr" && role !== "ceo") {
          return {
            status: 403,
            body: {
              error: "Only HR or CEO can review WFH requests.",
            },
          };
        }

        const requestResult = await client.query<{
          id: string;
          employee_id: string;
          status: string;
          request_date: string;
          employee_user_id: string | null;
        }>(
          `
            SELECT
              wr.id::text AS id,
              wr.employee_id::text AS employee_id,
              wr.status,
              wr.request_date::text AS request_date,
              e.user_id::text AS employee_user_id
            FROM public.wfh_requests wr
            LEFT JOIN public.employees e
              ON e.id = wr.employee_id
            WHERE wr.id = $1
            LIMIT 1
          `,
          [id]
        );

        const wfhRequest = requestResult.rows[0];

        if (!wfhRequest) {
          return {
            status: 404,
            body: { error: "WFH request not found." },
          };
        }

        if (wfhRequest.status !== "pending") {
          return {
            status: 409,
            body: {
              error: "This WFH request has already been reviewed.",
            },
          };
        }

        // Conditional update prevents concurrent reviewers
        // from reviewing the same request.
        const updateResult = await client.query<
          Record<string, unknown>
        >(
          `
            UPDATE public.wfh_requests
            SET
              status = $2,
              rejection_reason = $3,
              reviewed_by = $4,
              reviewed_at = NOW()
            WHERE id = $1
              AND status = 'pending'
            RETURNING *
          `,
          [
            id,
            status,
            status === "rejected" ? rejectionReason : null,
            actorId,
          ]
        );

        const updatedRequest = updateResult.rows[0];

        if (!updatedRequest) {
          return {
            status: 409,
            body: {
              error:
                "This WFH request was already reviewed by another reviewer.",
            },
          };
        }

        // Notification failure must not undo the review.
        if (wfhRequest.employee_user_id) {
          await client.query(
            "SAVEPOINT wfh_review_notification"
          );

          try {
            const approved = status === "approved";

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
                VALUES ($1, $2, $3, $4, 'wfh_request', false)
              `,
              [
                wfhRequest.employee_id,
                wfhRequest.employee_user_id,
                approved
                  ? "WFH Request Approved"
                  : "WFH Request Rejected",
                approved
                  ? `Your WFH request for ${wfhRequest.request_date} has been approved.`
                  : `Your WFH request for ${wfhRequest.request_date} was rejected. Reason: ${rejectionReason}`,
              ]
            );

            await client.query(
              "RELEASE SAVEPOINT wfh_review_notification"
            );
          } catch (notificationError) {
            await client.query(
              "ROLLBACK TO SAVEPOINT wfh_review_notification"
            );
            await client.query(
              "RELEASE SAVEPOINT wfh_review_notification"
            );

            console.error(
              "WFH review notification failed:",
              notificationError
            );
          }
        } else {
          console.error(
            "WFH review notification skipped: employee has no linked user account.",
            wfhRequest.employee_id
          );
        }

        return {
          status: 200,
          body: {
            success: true,
            message: `WFH request ${status} successfully.`,
            request: updatedRequest,
          },
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
    });
  } catch (error) {
    console.error("WFH review API error:", error);

    return NextResponse.json(
      { error: "Internal server error." },
      { status: 500 }
    );
  }
}
