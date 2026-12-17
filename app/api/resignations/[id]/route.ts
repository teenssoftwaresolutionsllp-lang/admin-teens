import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";

type ReviewDecision = "approved" | "rejected";
type NoticePeriodUnit = "days" | "months";

type ReviewRequestBody = {
  status?: unknown;
  noticePeriodValue?: unknown;
  noticePeriodUnit?: unknown;
  rejectionReason?: unknown;
  temporaryLoginDays?: unknown;
};

function getErrorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";

  if (message.startsWith("Unauthorized:")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (message === "HRMS profile identity could not be resolved.") {
    return NextResponse.json(
      { error: "Your HRMS profile could not be resolved." },
      { status: 403 }
    );
  }

  if (
    message.includes("already been reviewed") ||
    message.includes("not found")
  ) {
    return NextResponse.json({ error: message }, { status: 409 });
  }

  if (
    message.includes("valid approved notice period") ||
    message.includes("cannot exceed") ||
    message.includes("must be days or months") ||
    message.includes("Temporary login access") ||
    message.includes("rejection reason is required") ||
    message.includes("Invalid resignation decision")
  ) {
    return NextResponse.json({ error: message }, { status: 400 });
  }

  if (code === "23503" || code === "23505") {
    return NextResponse.json(
      { error: "The resignation request could not be reviewed in its current state." },
      { status: 409 }
    );
  }

  return null;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await params;

    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!uuidPattern.test(id)) {
      return NextResponse.json(
        { error: "Invalid resignation request ID." },
        { status: 400 }
      );
    }

    return await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        // 1. Verify the reviewer's HRMS role.
        const profileResult = await client.query<{ role: string | null }>(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const profile = profileResult.rows[0];

        if (!profile) {
          return NextResponse.json(
            { error: "Unable to verify user permissions." },
            { status: 403 }
          );
        }

        const role = String(profile.role ?? "").trim().toLowerCase();

        if (!["hr", "ceo"].includes(role)) {
          return NextResponse.json(
            {
              error: "Only HR and CEO can review resignation requests.",
            },
            { status: 403 }
          );
        }

        // 2. Parse and validate the request body.
        let body: ReviewRequestBody;

        try {
          const parsedBody: unknown = await request.json();

          if (
            typeof parsedBody !== "object" ||
            parsedBody === null ||
            Array.isArray(parsedBody)
          ) {
            return NextResponse.json(
              { error: "Invalid JSON request body." },
              { status: 400 }
            );
          }

          body = parsedBody as ReviewRequestBody;
        } catch {
          return NextResponse.json(
            { error: "Invalid JSON request body." },
            { status: 400 }
          );
        }

        const {
          status,
          noticePeriodValue,
          noticePeriodUnit,
          rejectionReason,
          temporaryLoginDays: rawTemporaryLoginDays,
        } = body;

        if (
          typeof status !== "string" ||
          !["approved", "rejected"].includes(status)
        ) {
          return NextResponse.json(
            { error: "Invalid resignation decision." },
            { status: 400 }
          );
        }

        const decision = status as ReviewDecision;

        if (decision === "rejected") {
          if (
            typeof rejectionReason !== "string" ||
            !rejectionReason.trim()
          ) {
            return NextResponse.json(
              { error: "A rejection reason is required." },
              { status: 400 }
            );
          }

          if (rejectionReason.trim().length > 2000) {
            return NextResponse.json(
              { error: "Rejection reason cannot exceed 2000 characters." },
              { status: 400 }
            );
          }
        }

        let approvedNoticeValue: number | null = null;
        let approvedNoticeUnit: NoticePeriodUnit = "days";
        let temporaryLoginDays: number | null = null;

        if (decision === "approved") {
          if (
            typeof noticePeriodValue !== "number" ||
            !Number.isInteger(noticePeriodValue) ||
            noticePeriodValue < 1
          ) {
            return NextResponse.json(
              { error: "Enter a valid approved notice period." },
              { status: 400 }
            );
          }

          if (
            typeof noticePeriodUnit !== "string" ||
            !["days", "months"].includes(noticePeriodUnit)
          ) {
            return NextResponse.json(
              { error: "Notice period unit must be days or months." },
              { status: 400 }
            );
          }

          if (noticePeriodUnit === "days" && noticePeriodValue > 365) {
            return NextResponse.json(
              { error: "Notice period cannot exceed 365 days." },
              { status: 400 }
            );
          }

          if (noticePeriodUnit === "months" && noticePeriodValue > 12) {
            return NextResponse.json(
              { error: "Notice period cannot exceed 12 months." },
              { status: 400 }
            );
          }

          if (
            typeof rawTemporaryLoginDays !== "number" ||
            !Number.isInteger(rawTemporaryLoginDays) ||
            rawTemporaryLoginDays < 0 ||
            rawTemporaryLoginDays > 45
          ) {
            return NextResponse.json(
              {
                error:
                  "Temporary login access must be a whole number between 0 and 45 days.",
              },
              { status: 400 }
            );
          }

          approvedNoticeValue = noticePeriodValue;
          approvedNoticeUnit = noticePeriodUnit as NoticePeriodUnit;
          temporaryLoginDays = rawTemporaryLoginDays;
        }

        // 3. Execute the seven-argument RDS review function.
        // actorId is the verified profiles.id UUID, not the Cognito sub.
        const reviewResult = await client.query<{ data: unknown }>(
          `SELECT public.review_resignation_request(
             $1::uuid,
             $2::uuid,
             $3::text,
             $4::integer,
             $5::text,
             $6::text,
             $7::integer
           ) AS data`,
          [
            id,
            actorId,
            decision,
            approvedNoticeValue,
            approvedNoticeUnit,
            decision === "rejected"
              ? (rejectionReason as string).trim()
              : null,
            temporaryLoginDays,
          ]
        );

        const data = reviewResult.rows[0]?.data;

        // 4. Notify the employee. Notification failure must not undo review.
        await client.query("SAVEPOINT resignation_review_notification");

        try {
          const resignationResult = await client.query<{
            employee_id: string;
          }>(
            `SELECT employee_id::text AS employee_id
             FROM public.resignation_requests
             WHERE id = $1
             LIMIT 1`,
            [id]
          );

          const resignation = resignationResult.rows[0];

          if (resignation) {
            const employeeResult = await client.query<{
              id: string;
              user_id: string | null;
            }>(
              `SELECT
                 id::text AS id,
                 user_id::text AS user_id
               FROM public.employees
               WHERE id = $1
               LIMIT 1`,
              [resignation.employee_id]
            );

            const employee = employeeResult.rows[0];

            if (employee?.user_id) {
              const approved = decision === "approved";

              const message = approved
                ? `Your resignation has been approved. Your notice period is ${approvedNoticeValue} ${approvedNoticeUnit}. Your temporary login access is ${temporaryLoginDays} days after your planned last working day.`
                : `Your resignation has been rejected. Reason: ${(rejectionReason as string).trim()}`;

              await client.query(
                `INSERT INTO public.notifications (
                   employee_id,
                   recipient_user_id,
                   title,
                   message,
                   type,
                   is_read
                 )
                 VALUES ($1, $2, $3, $4, $5, $6)`,
                [
                  employee.id,
                  employee.user_id,
                  approved
                    ? "Resignation Approved"
                    : "Resignation Rejected",
                  message,
                  "resignation",
                  false,
                ]
              );
            }
          }

          await client.query(
            "RELEASE SAVEPOINT resignation_review_notification"
          );
        } catch (notificationError) {
          console.error(
            "Failed to create resignation review notification:",
            notificationError
          );

          await client.query(
            "ROLLBACK TO SAVEPOINT resignation_review_notification"
          );
          await client.query(
            "RELEASE SAVEPOINT resignation_review_notification"
          );
        }

        return NextResponse.json({
          success: true,
          ...(data && typeof data === "object" && !Array.isArray(data)
            ? data
            : {}),
        });
      }
    );
  } catch (error) {
    console.error("Resignation review API error:", error);

    const errorResponse = getErrorResponse(error);
    if (errorResponse) return errorResponse;

    return NextResponse.json(
      {
        error:
          "An unexpected error occurred while reviewing the resignation.",
      },
      { status: 500 }
    );
  }
}
