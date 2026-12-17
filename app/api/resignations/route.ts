import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { getS3Object } from "@/lib/s3";

type ResignationBody = {
  employee_id?: unknown;
  resignation_date?: unknown;
  reason?: unknown;
  document_url?: unknown;
  document_name?: unknown;
};

function getErrorResponse(error: unknown, operation: "GET" | "POST") {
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

  if (operation === "POST" && code === "23505") {
    return NextResponse.json(
      { error: "You already have a pending resignation request." },
      { status: 409 }
    );
  }

  if (operation === "POST" && (code === "23502" || code === "23514")) {
    return NextResponse.json(
      {
        error:
          "The resignation table still requires notice-period details. Its database constraints must be updated before submission can work.",
      },
      { status: 500 }
    );
  }

  return null;
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

export async function GET(request: NextRequest) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    return await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const employeeResult = await client.query<{ id: string }>(
          `SELECT id::text AS id
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return NextResponse.json(
            { error: "No employee record is linked to this account." },
            { status: 404 }
          );
        }

        const requestsResult = await client.query(
          `SELECT
             id,
             employee_id,
             resignation_date,
             notice_period_days,
             planned_last_working_date,
             reason,
             document_url,
             document_name,
             status,
             rejection_reason,
             reviewed_at,
             created_at
           FROM public.resignation_requests
           WHERE employee_id = $1
           ORDER BY created_at DESC`,
          [employee.id]
        );

        const resignationRequests = requestsResult.rows;
        const resignationIds = resignationRequests.map(
          (item: { id: string }) => item.id
        );

        let revertRequests: {
          id: string;
          resignation_request_id: string;
          reason: string | null;
          status: "pending" | "approved" | "rejected";
          rejection_reason: string | null;
          created_at: string;
        }[] = [];

        if (resignationIds.length > 0) {
          const revertResult = await client.query(
            `SELECT
               id,
               resignation_request_id,
               reason,
               status,
               rejection_reason,
               created_at
             FROM public.resignation_revert_requests
             WHERE employee_id = $1
               AND resignation_request_id = ANY($2::uuid[])
             ORDER BY created_at DESC`,
            [employee.id, resignationIds]
          );

          revertRequests = revertResult.rows;
        }

        const requestsWithReverts = resignationRequests.map(
          (item: { id: string }) => ({
            ...item,
            revert_requests: revertRequests.filter(
              (revert) => revert.resignation_request_id === item.id
            ),
          })
        );

        return NextResponse.json({ requests: requestsWithReverts });
      }
    );
  } catch (error) {
    console.error("Resignation GET failed:", error);

    const errorResponse = getErrorResponse(error, "GET");
    if (errorResponse) return errorResponse;

    return NextResponse.json(
      { error: "Unexpected error loading resignation requests." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    // 1. Parse and validate the request body.
    let body: ResignationBody;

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

      body = parsed as ResignationBody;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const {
      employee_id,
      resignation_date,
      reason,
      document_url,
      document_name,
    } = body;

    if (
      typeof employee_id !== "string" ||
      !employee_id.trim() ||
      typeof resignation_date !== "string" ||
      typeof reason !== "string" ||
      !reason.trim() ||
      reason.trim().length > 5000 ||
      typeof document_url !== "string" ||
      !document_url.trim() ||
      typeof document_name !== "string" ||
      !document_name.trim() ||
      document_name.length > 255
    ) {
      return NextResponse.json(
        { error: "Please provide all required resignation details." },
        { status: 400 }
      );
    }

    if (!isValidDate(resignation_date)) {
      return NextResponse.json(
        { error: "Please provide a valid resignation date." },
        { status: 400 }
      );
    }

    // 2. Authenticate, resolve the HRMS profile, and verify ownership.
    return await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const employeeResult = await client.query<{
          id: string;
          user_id: string;
          status: string;
          first_name: string | null;
          last_name: string | null;
        }>(
          `SELECT
             id::text AS id,
             user_id::text AS user_id,
             status,
             first_name,
             last_name
           FROM public.employees
           WHERE id = $1
           LIMIT 1`,
          [employee_id]
        );

        const employee = employeeResult.rows[0];

        if (!employee || employee.user_id !== actorId) {
          return NextResponse.json(
            { error: "You are not authorized to submit for this employee." },
            { status: 403 }
          );
        }

        if (employee.status !== "active") {
          return NextResponse.json(
            {
              error:
                "Only active employees can submit a resignation request.",
            },
            { status: 400 }
          );
        }

        // 3. Validate that the document path belongs to this employee.
        const s3Prefix = `employee-exit-documents/${employee.id}/`;
        const legacyPrefix = `${employee.id}/`;

        const isS3Document = document_url.startsWith(s3Prefix);
        const isLegacyDocument = document_url.startsWith(legacyPrefix);

        if (
          (!isS3Document && !isLegacyDocument) ||
          document_url.includes("..") ||
          document_url.startsWith("/") ||
          document_url.includes("\\") ||
          document_url.includes("?") ||
          document_url.includes("#")
        ) {
          return NextResponse.json(
            { error: "Invalid supporting document path." },
            { status: 400 }
          );
        }

        // Legacy employee-relative paths now resolve to the migrated S3 prefix.
        const s3Key = isS3Document
          ? document_url
          : `employee-exit-documents/${document_url}`;

        // 4. Verify that the supporting document exists in S3.
        let documentExists = false;

        try {
          const file = await getS3Object(s3Key);
          documentExists = Boolean(file?.Body);
        } catch (error) {
          console.error(
            "S3 resignation document verification failed:",
            error
          );
        }

        if (!documentExists) {
          return NextResponse.json(
            {
              error:
                "Supporting document was not found. Please upload it again.",
            },
            { status: 400 }
          );
        }

        // 5. Check for an existing pending resignation.
        const existingResult = await client.query<{ id: string }>(
          `SELECT id::text AS id
           FROM public.resignation_requests
           WHERE employee_id = $1
             AND status = 'pending'
           LIMIT 1`,
          [employee.id]
        );

        if (existingResult.rows.length > 0) {
          return NextResponse.json(
            { error: "You already have a pending resignation request." },
            { status: 409 }
          );
        }

        // 6. Insert the resignation. actorId is profiles.id, not Cognito sub.
        const insertResult = await client.query(
          `INSERT INTO public.resignation_requests (
             employee_id,
             resignation_date,
             reason,
             document_url,
             document_name,
             status,
             submitted_by
           )
           VALUES ($1, $2, $3, $4, $5, 'pending', $6)
           RETURNING *`,
          [
            employee.id,
            resignation_date,
            reason.trim(),
            document_url,
            document_name.trim(),
            actorId,
          ]
        );

        const resignation = insertResult.rows[0];

        // 7. Notify HR. Notification errors must not undo the resignation.
        await client.query("SAVEPOINT resignation_notification_savepoint");

        try {
          const hrUsersResult = await client.query<{ id: string }>(
            `SELECT id::text AS id
             FROM public.profiles
             WHERE role = 'hr'`
          );

          const hrUserIds = hrUsersResult.rows.map((hr) => hr.id);

          if (hrUserIds.length > 0) {
            const employeeName = [
              employee.first_name,
              employee.last_name,
            ]
              .filter(Boolean)
              .join(" ");

            const message = `${
              employeeName || "An employee"
            } has submitted a resignation request. Please review it.`;

            await client.query(
              `INSERT INTO public.notifications (
                 employee_id,
                 recipient_user_id,
                 title,
                 message,
                 type,
                 is_read
               )
               SELECT
                 $1::uuid,
                 recipients.recipient_user_id,
                 $3,
                 $4,
                 $5,
                 $6
               FROM unnest($2::uuid[]) AS recipients(recipient_user_id)`,
              [
                employee.id,
                hrUserIds,
                "New Resignation Request",
                message,
                "resignation",
                false,
              ]
            );
          }

          await client.query(
            "RELEASE SAVEPOINT resignation_notification_savepoint"
          );
        } catch (notificationError) {
          console.error(
            "Failed to create resignation notifications:",
            notificationError
          );

          await client.query(
            "ROLLBACK TO SAVEPOINT resignation_notification_savepoint"
          );
          await client.query(
            "RELEASE SAVEPOINT resignation_notification_savepoint"
          );
        }

        return NextResponse.json(
          { success: true, resignation },
          { status: 201 }
        );
      }
    );
  } catch (error) {
    console.error("Resignation submission error:", error);

    const errorResponse = getErrorResponse(error, "POST");
    if (errorResponse) return errorResponse;

    return NextResponse.json(
      {
        error:
          "An unexpected error occurred while submitting resignation.",
      },
      { status: 500 }
    );
  }
}
