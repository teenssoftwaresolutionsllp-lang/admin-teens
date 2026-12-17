import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";

type RevertAction = "withdraw" | "request" | "approve" | "reject";

type RevertBody = {
  action?: unknown;
  reason?: unknown;
  revertRequestId?: unknown;
  rejectionReason?: unknown;
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getIndiaDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}`;
}

function getErrorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";

  if (message.startsWith("Unauthorized:")) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  if (message === "HRMS profile identity could not be resolved.") {
    return NextResponse.json(
      { error: "Your HRMS profile could not be resolved." },
      { status: 403 }
    );
  }

  if (/snapshot|previous employee state/i.test(message)) {
    return NextResponse.json(
      {
        error:
          "The original employee state is unavailable. Please contact the system administrator.",
      },
      { status: 409 }
    );
  }

  if (
    /deadline|planned last working date|past the last working date/i.test(
      message
    )
  ) {
    return NextResponse.json(
      {
        error:
          "The planned last working date has passed. This reversal cannot be approved.",
      },
      { status: 409 }
    );
  }

  if (/already reviewed|not pending|not approved/i.test(message)) {
    return NextResponse.json(
      {
        error:
          "This request is no longer pending or its resignation is no longer approved.",
      },
      { status: 409 }
    );
  }

  if (code === "23505") {
    return NextResponse.json(
      {
        error:
          "A reversal request is already pending for this resignation.",
      },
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

    if (!uuidPattern.test(id)) {
      return NextResponse.json(
        { error: "Invalid request ID." },
        { status: 400 }
      );
    }

    let body: RevertBody;

    try {
      const parsed: unknown = await request.json();

      if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        return NextResponse.json(
          { error: "Invalid request body." },
          { status: 400 }
        );
      }

      body = parsed as RevertBody;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (
      typeof body.action !== "string" ||
      !["withdraw", "request", "approve", "reject"].includes(body.action)
    ) {
      return NextResponse.json(
        {
          error:
            "Action must be withdraw, request, approve, or reject.",
        },
        { status: 400 }
      );
    }

    const action = body.action as RevertAction;

    // Validate employee-provided reason before opening the transaction.
    let reason: string | null = null;

    if (action === "withdraw" || action === "request") {
      if (body.reason !== undefined && body.reason !== null) {
        if (typeof body.reason !== "string") {
          return NextResponse.json(
            { error: "Invalid reversal reason." },
            { status: 400 }
          );
        }

        reason = body.reason.trim();

        if (reason.length > 2000) {
          return NextResponse.json(
            { error: "Reason cannot exceed 2000 characters." },
            { status: 400 }
          );
        }
      }
    }

    // Validate HR/CEO review inputs.
    let rejectionReason: string | null = null;

    if (action === "approve" || action === "reject") {
      if (
        typeof body.revertRequestId !== "string" ||
        !uuidPattern.test(body.revertRequestId)
      ) {
        return NextResponse.json(
          { error: "A valid reversal request ID is required." },
          { status: 400 }
        );
      }

      if (action === "reject") {
        if (typeof body.rejectionReason !== "string") {
          return NextResponse.json(
            { error: "Invalid rejection reason." },
            { status: 400 }
          );
        }

        rejectionReason = body.rejectionReason.trim();

        if (!rejectionReason) {
          return NextResponse.json(
            { error: "A rejection reason is required." },
            { status: 400 }
          );
        }

        if (rejectionReason.length > 2000) {
          return NextResponse.json(
            {
              error: "Rejection reason cannot exceed 2000 characters.",
            },
            { status: 400 }
          );
        }
      }
    }

    return await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        // HR/CEO approval and rejection.
        if (action === "approve" || action === "reject") {
          const profileResult = await client.query<{
            role: string | null;
          }>(
            `SELECT role
             FROM public.profiles
             WHERE id = $1
             LIMIT 1`,
            [actorId]
          );

          const role = String(
            profileResult.rows[0]?.role ?? ""
          ).trim().toLowerCase();

          if (!["hr", "ceo"].includes(role)) {
            return NextResponse.json(
              {
                error:
                  "Only HR or CEO can review reversal requests.",
              },
              { status: 403 }
            );
          }

          const revertRequestResult = await client.query<{
            id: string;
            resignation_request_id: string;
            status: string;
          }>(
            `SELECT
               id::text AS id,
               resignation_request_id::text AS resignation_request_id,
               status
             FROM public.resignation_revert_requests
             WHERE id = $1
               AND resignation_request_id = $2
             LIMIT 1`,
            [body.revertRequestId, id]
          );

          const revertRequest = revertRequestResult.rows[0];

          if (!revertRequest) {
            return NextResponse.json(
              {
                error:
                  "Reversal request not found for this resignation.",
              },
              { status: 404 }
            );
          }

          if (revertRequest.status !== "pending") {
            return NextResponse.json(
              {
                error:
                  "This reversal request has already been reviewed.",
              },
              { status: 409 }
            );
          }

          // The database function locks and reviews both records.
          await client.query(
            `SELECT public.review_resignation_revert_request(
               $1::uuid,
               $2::uuid,
               $3::text,
               $4::text
             )`,
            [
              body.revertRequestId,
              actorId,
              action === "approve" ? "approved" : "rejected",
              action === "reject" ? rejectionReason : null,
            ]
          );

          // Notification errors must not undo the review.
          await client.query(
            "SAVEPOINT resignation_revert_review_notification"
          );

          try {
            const employeeResult = await client.query<{
              id: string;
              user_id: string | null;
              first_name: string | null;
              last_name: string | null;
            }>(
              `SELECT
                 e.id::text AS id,
                 e.user_id::text AS user_id,
                 e.first_name,
                 e.last_name
               FROM public.resignation_requests r
               JOIN public.employees e ON e.id = r.employee_id
               WHERE r.id = $1
               LIMIT 1`,
              [revertRequest.resignation_request_id]
            );

            const employee = employeeResult.rows[0];

            if (employee?.user_id) {
              const approved = action === "approve";

              await client.query(
                `INSERT INTO public.notifications (
                   employee_id,
                   recipient_user_id,
                   title,
                   message,
                   type,
                   is_read
                 )
                 VALUES ($1, $2, $3, $4, $5, false)`,
                [
                  employee.id,
                  employee.user_id,
                  approved
                    ? "Resignation Reversal Approved"
                    : "Resignation Reversal Rejected",
                  approved
                    ? "Your resignation reversal request has been approved."
                    : `Your resignation reversal request has been rejected.${rejectionReason ? ` Reason: ${rejectionReason}` : ""}`,
                  "resignation",
                ]
              );
            } else {
              console.error(
                "Unable to find employee for reversal notification."
              );
            }

            await client.query(
              "RELEASE SAVEPOINT resignation_revert_review_notification"
            );
          } catch (notificationError) {
            console.error(
              "Failed to create reversal review notification:",
              notificationError
            );

            await client.query(
              "ROLLBACK TO SAVEPOINT resignation_revert_review_notification"
            );
            await client.query(
              "RELEASE SAVEPOINT resignation_revert_review_notification"
            );
          }

          return NextResponse.json({
            success: true,
            action,
            message:
              action === "approve"
                ? "Resignation reversal approved successfully."
                : "Resignation reversal rejected successfully.",
          });
        }

        // Employee-owned withdrawal and reversal request.
        const employeeResult = await client.query<{
          id: string;
          user_id: string;
          first_name: string | null;
          last_name: string | null;
          planned_last_working_date: string | null;
        }>(
          `SELECT
             id::text AS id,
             user_id::text AS user_id,
             first_name,
             last_name,
             planned_last_working_date::text AS planned_last_working_date
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return NextResponse.json(
            {
              error:
                "No employee record is linked to this account.",
            },
            { status: 404 }
          );
        }

        const resignationResult = await client.query<{
          id: string;
          employee_id: string;
          status: string;
          planned_last_working_date: string | null;
          previous_employee_state: unknown;
        }>(
          `SELECT
             id::text AS id,
             employee_id::text AS employee_id,
             status,
             planned_last_working_date::text AS planned_last_working_date,
             previous_employee_state
           FROM public.resignation_requests
           WHERE id = $1
             AND employee_id = $2
           LIMIT 1`,
          [id, employee.id]
        );

        const resignation = resignationResult.rows[0];

        if (!resignation) {
          return NextResponse.json(
            {
              error:
                "Resignation request not found for this employee.",
            },
            { status: 404 }
          );
        }

        // Withdraw a pending resignation.
        if (action === "withdraw") {
          if (resignation.status !== "pending") {
            return NextResponse.json(
              {
                error:
                  "Only pending resignation requests can be withdrawn. Approved resignations require a reversal request.",
              },
              { status: 409 }
            );
          }

          const withdrawResult = await client.query<{
            id: string;
            status: string;
            updated_at: Date | string;
          }>(
            `UPDATE public.resignation_requests
             SET status = 'withdrawn',
                 updated_at = NOW()
             WHERE id = $1
               AND employee_id = $2
               AND status = 'pending'
             RETURNING id::text AS id, status, updated_at`,
            [resignation.id, employee.id]
          );

          const withdrawn = withdrawResult.rows[0];

          if (!withdrawn) {
            return NextResponse.json(
              {
                error:
                  "This resignation request has already been processed. Refresh and try again.",
              },
              { status: 409 }
            );
          }

          return NextResponse.json({
            success: true,
            action: "withdraw",
            resignation: withdrawn,
          });
        }

        // Only approved resignations can be reversed.
        if (resignation.status !== "approved") {
          return NextResponse.json(
            {
              error:
                "Only approved resignation requests can be submitted for reversal.",
            },
            { status: 409 }
          );
        }

        const today = getIndiaDate();
        const deadline =
          resignation.planned_last_working_date ??
          employee.planned_last_working_date;

        if (!deadline || today > deadline.slice(0, 10)) {
          return NextResponse.json(
            {
              error:
                "The reversal deadline has passed or the planned last working date is unavailable.",
            },
            { status: 400 }
          );
        }

        if (!resignation.previous_employee_state) {
          return NextResponse.json(
            {
              error:
                "This older resignation has no saved previous employee state. Please contact HR to review it before requesting reversal.",
            },
            { status: 409 }
          );
        }

        // Use a savepoint so a duplicate insert can be handled safely.
        await client.query("SAVEPOINT resignation_revert_request_insert");

        let revertRequest: {
          id: string;
          resignation_request_id: string;
          employee_id: string;
          reason: string | null;
          status: string;
          created_at: Date | string;
        };

        try {
          const insertResult = await client.query<typeof revertRequest>(
            `INSERT INTO public.resignation_revert_requests (
               resignation_request_id,
               employee_id,
               requested_by,
               reason,
               status
             )
             VALUES ($1, $2, $3, $4, 'pending')
             RETURNING
               id::text AS id,
               resignation_request_id::text AS resignation_request_id,
               employee_id::text AS employee_id,
               reason,
               status,
               created_at`,
            [resignation.id, employee.id, actorId, reason]
          );

          revertRequest = insertResult.rows[0];

          await client.query(
            "RELEASE SAVEPOINT resignation_revert_request_insert"
          );
        } catch (insertError) {
          await client.query(
            "ROLLBACK TO SAVEPOINT resignation_revert_request_insert"
          );
          await client.query(
            "RELEASE SAVEPOINT resignation_revert_request_insert"
          );

          const code =
            typeof insertError === "object" &&
            insertError !== null &&
            "code" in insertError
              ? String(
                  (insertError as { code?: unknown }).code ?? ""
                )
              : "";

          if (code === "23505") {
            return NextResponse.json(
              {
                error:
                  "A reversal request is already pending for this resignation.",
              },
              { status: 409 }
            );
          }

          console.error(
            "Reversal request creation failed:",
            insertError
          );

          return NextResponse.json(
            { error: "Unable to create the reversal request." },
            { status: 500 }
          );
        }

        // Notify HR without allowing notification failure to undo the request.
        await client.query(
          "SAVEPOINT resignation_revert_hr_notification"
        );

        try {
          const hrResult = await client.query<{ id: string }>(
            `SELECT id::text AS id
             FROM public.profiles
             WHERE role = 'hr'`
          );

          const employeeName = [
            employee.first_name,
            employee.last_name,
          ]
            .filter(Boolean)
            .join(" ");

          for (const hr of hrResult.rows) {
            await client.query(
              `INSERT INTO public.notifications (
                 employee_id,
                 recipient_user_id,
                 title,
                 message,
                 type,
                 is_read
               )
               VALUES ($1, $2, $3, $4, $5, false)`,
              [
                employee.id,
                hr.id,
                "Resignation Reversal Request",
                `${employeeName || "An employee"} has requested reversal of an approved resignation. Please review it.`,
                "resignation",
              ]
            );
          }

          await client.query(
            "RELEASE SAVEPOINT resignation_revert_hr_notification"
          );
        } catch (notificationError) {
          console.error(
            "Unable to create HR reversal notifications:",
            notificationError
          );

          await client.query(
            "ROLLBACK TO SAVEPOINT resignation_revert_hr_notification"
          );
          await client.query(
            "RELEASE SAVEPOINT resignation_revert_hr_notification"
          );
        }

        return NextResponse.json(
          {
            success: true,
            action: "request",
            revertRequest,
          },
          { status: 201 }
        );
      }
    );
  } catch (error) {
    console.error("Resignation withdrawal/reversal API error:", error);

    const errorResponse = getErrorResponse(error);
    if (errorResponse) return errorResponse;

    return NextResponse.json(
      { error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
