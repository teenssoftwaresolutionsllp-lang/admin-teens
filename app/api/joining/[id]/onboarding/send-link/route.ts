import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Resend } from "resend";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_EXPIRY_DAYS = 7;

type Candidate = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  personal_email: string | null;
  status: string;
  onboarding_status: string | null;
  onboarding_submission_id: string | null;
  onboarding_link_sent_at: string | null;
  onboarding_verification_reopened_at: string | null;
  conversion_status: string | null;
  employee_record_id: string | null;
};

type SendContext = {
  candidateId: string;
  submissionId: string;
  candidate: Candidate;
  actorId: string;
  role: "hr" | "ceo";
  recipient: string;
  correctionMode: boolean;
  correctionInstructions: string;
  submissionVersion: number;
  rawToken: string;
  tokenId: string;
  previousTokenId: string | null;
  lockId: string;
  eventId: string;
  expiresAt: string;
  nowIso: string;
  targetStatus: string;
  onboardingUrl: string;
};

class RouteError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

function responseError(message: string, status: number) {
  return NextResponse.json(
    { success: false, error: message },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

function makeEmail(context: SendContext) {
  const fullName =
    `${context.candidate.first_name || ""} ${context.candidate.last_name || ""}`.trim();
  const safeName = escapeHtml(fullName || "Candidate");
  const safeUrl = escapeHtml(context.onboardingUrl);
  const safeInstructions = escapeHtml(context.correctionInstructions);

  const subject = context.correctionMode
    ? "Action Required: Correct Your Employee Onboarding Details - TEENS SOFTWARE SOLUTIONS LLP"
    : "Complete Your Employee Onboarding - TEENS SOFTWARE SOLUTIONS LLP";

  const text = context.correctionMode
    ? [
        `Dear ${fullName || "Candidate"},`,
        "",
        "HR has reviewed your onboarding submission and requires a few corrections.",
        "",
        "Please review the following instructions:",
        context.correctionInstructions,
        "",
        "Use the secure link below to update your onboarding details and resubmit:",
        context.onboardingUrl,
        "",
        `This link expires in ${TOKEN_EXPIRY_DAYS} days.`,
        "Please do not share this link with anyone.",
        "",
        "Your previously submitted information has been retained.",
        "",
        "Regards,",
        "HR Team",
        "TEENS SOFTWARE SOLUTIONS LLP",
        "Hyderabad, Telangana, India",
      ].join("\n")
    : [
        `Dear ${fullName || "Candidate"},`,
        "",
        "Congratulations on accepting your offer!",
        "",
        "Please complete your employee onboarding using the secure link below:",
        context.onboardingUrl,
        "",
        `This link expires in ${TOKEN_EXPIRY_DAYS} days.`,
        "Please do not share this link with anyone.",
        "",
        "Your employee account will only be created after HR completes verification and formally adds you to Employee Master Data.",
        "",
        "Regards,",
        "HR Team",
        "TEENS SOFTWARE SOLUTIONS LLP",
        "Hyderabad, Telangana, India",
      ].join("\n");

  const html = context.correctionMode
    ? `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #222; line-height: 1.6; max-width: 600px; margin: 0 auto; padding: 24px;">
        <h2 style="color: #b45309;">Corrections Required for Your Onboarding</h2>
        <p>Dear ${safeName},</p>
        <p>HR has reviewed your onboarding submission and requires a few corrections.</p>
        <div style="background: #fff7ed; border: 1px solid #fed7aa; padding: 16px; border-radius: 6px;">
          <strong>HR correction instructions:</strong>
          <p style="white-space: pre-wrap;">${safeInstructions}</p>
        </div>
        <p>Please use the secure link below to review and update your onboarding details.</p>
        <p style="margin: 28px 0;"><a href="${safeUrl}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; padding: 12px 22px; border-radius: 6px; font-weight: bold;">Correct Onboarding Details</a></p>
        <p><strong>Important:</strong> This link expires in ${TOKEN_EXPIRY_DAYS} days. Please do not share it with anyone.</p>
        <p>Your previous submission has been retained. Your employee account will only be created after HR verifies your onboarding.</p>
        <p>Regards,<br />HR Team<br />TEENS SOFTWARE SOLUTIONS LLP<br />Hyderabad, Telangana, India</p>
      </div>`
    : `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #222; line-height: 1.6; max-width: 600px; margin: 0 auto; padding: 24px;">
        <h2 style="color: #1f2937;">Complete Your Employee Onboarding</h2>
        <p>Dear ${safeName},</p>
        <p>Congratulations on accepting your offer at <strong>TEENS SOFTWARE SOLUTIONS LLP</strong>.</p>
        <p>Please use the secure link below to complete your onboarding details and upload the required documents.</p>
        <p style="margin: 28px 0;"><a href="${safeUrl}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; padding: 12px 22px; border-radius: 6px; font-weight: bold;">Complete Onboarding</a></p>
        <p><strong>Important:</strong> This link expires in ${TOKEN_EXPIRY_DAYS} days. Please do not share it with anyone.</p>
        <p>Your employee account and portal access will only be created after HR verifies your onboarding and formally adds you to Employee Master Data.</p>
        <p>If you have questions, please contact the HR team.</p>
        <p>Regards,<br />HR Team<br />TEENS SOFTWARE SOLUTIONS LLP<br />Hyderabad, Telangana, India</p>
      </div>`;

  return { subject, text, html };
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return responseError("Unauthorized", 401);
  }

  let sendContext: SendContext;

  try {
    const { id: candidateId } = await context.params;
    if (!UUID_PATTERN.test(candidateId)) {
      return responseError("Invalid candidate ID.", 400);
    }

    const body = await request.json().catch(() => ({}));
    const correctionMode = body?.correctionMode === true;

    const apiKey = process.env.RESEND_API_KEY;
    const fromEmail = process.env.RESEND_FROM_EMAIL;
    const configuredBaseUrl = process.env.APP_BASE_URL;

    if (!apiKey || !fromEmail || !configuredBaseUrl) {
      console.error("[Onboarding Link] Email service or application URL is not configured.");
      return responseError("Email service or application URL is not configured.", 500);
    }

    const baseUrl = configuredBaseUrl.replace(/\/+$/, "");
    let parsedBaseUrl: URL;

    try {
      parsedBaseUrl = new URL(baseUrl);
    } catch {
      return responseError("APP_BASE_URL is invalid.", 500);
    }

    if (process.env.NODE_ENV === "production" && parsedBaseUrl.protocol !== "https:") {
      return responseError("APP_BASE_URL must use HTTPS in production.", 500);
    }

    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const now = new Date();
    const nowIso = now.toISOString();
    const expiresAt = new Date(
      now.getTime() + TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();
    const onboardingUrl = new URL("/candidate-onboarding", baseUrl);
    onboardingUrl.searchParams.set("token", rawToken);
    const lockId = randomUUID();

    const prepared = await withCognitoTransaction(accessToken, async (client, actorId) => {
      const profileResult = await client.query<{ role: string }>(
        `SELECT lower(role) AS role
           FROM public.profiles
          WHERE id = $1`,
        [actorId]
      );
      const role = profileResult.rows[0]?.role;

      if (role !== "hr" && role !== "ceo") {
        return { error: "HR or CEO access required.", status: 403 as const };
      }

      const candidateResult = await client.query<Candidate>(
        `SELECT id, first_name, last_name, personal_email, status,
                onboarding_status, onboarding_submission_id,
                onboarding_link_sent_at, onboarding_verification_reopened_at,
                conversion_status, employee_record_id
           FROM public.joining_candidates
          WHERE id = $1
          FOR UPDATE`,
        [candidateId]
      );
      const candidate = candidateResult.rows[0];

      if (!candidate) {
        return { error: "Joining candidate not found.", status: 404 as const };
      }

      const reopened =
        candidate.status === "joining_letter_sent" &&
        Boolean(candidate.onboarding_verification_reopened_at);

      if (candidate.status !== "offer_accepted" && !reopened) {
        return {
          error: "The candidate must accept the offer or have an authorized verification reopening before receiving an onboarding link.",
          status: 409 as const,
        };
      }

      if (
        candidate.conversion_status === "processing" ||
        candidate.conversion_status === "completed" ||
        candidate.employee_record_id
      ) {
        return {
          error: "This candidate is already being converted or has been added as an employee.",
          status: 409 as const,
        };
      }

      const recipient = candidate.personal_email?.trim();
      if (!recipient) {
        return { error: "The candidate does not have a personal email address.", status: 400 as const };
      }

      const submissionId = candidate.onboarding_submission_id;
      if (!submissionId) {
        return { error: "The active onboarding submission could not be found.", status: 409 as const };
      }

      if (correctionMode) {
        if (candidate.onboarding_status !== "correction_required") {
          return { error: "A correction link can only be sent when corrections are required.", status: 409 as const };
        }
      } else if (
        candidate.onboarding_status !== "not_started" &&
        candidate.onboarding_status !== "draft" &&
        candidate.onboarding_status !== "link_sent"
      ) {
        return { error: "The initial onboarding link cannot be sent in the candidate's current status.", status: 409 as const };
      }

      const submissionResult = await client.query<{
        id: string;
        status: string;
        version: number;
      }>(
        `SELECT id, status, version
           FROM public.joining_onboarding_submissions
          WHERE id = $1 AND candidate_id = $2`,
        [submissionId, candidateId]
      );
      const submission = submissionResult.rows[0];

      if (!submission || submission.status !== "draft") {
        return { error: "The current onboarding submission is not an editable draft.", status: 409 as const };
      }

      let correctionInstructions = "";
      if (correctionMode) {
        const correctionResult = await client.query<{ event_details: { instructions?: unknown } | null }>(
          `SELECT event_details
             FROM public.joining_onboarding_events
            WHERE candidate_id = $1
              AND submission_id = $2
              AND event_type = 'onboarding_corrections_requested'
            ORDER BY created_at DESC
            LIMIT 1`,
          [candidateId, submissionId]
        );
        correctionInstructions = String(
          correctionResult.rows[0]?.event_details?.instructions || ""
        ).trim();

        if (!correctionInstructions) {
          return { error: "Correction instructions are missing. Please request corrections again.", status: 409 as const };
        }
      }

      const generationResult = await client.query<{
        previous_token_id: string | null;
        new_token_id: string;
      }>(
        `SELECT *
           FROM public.begin_candidate_onboarding_link_generation(
             $1::uuid, $2::uuid, $3::uuid, $4::text, $5::timestamptz, $6::uuid
           )`,
        [candidateId, submissionId, lockId, tokenHash, expiresAt, actorId]
      );
      const generation = generationResult.rows[0];

      if (!generation?.new_token_id) {
        throw new Error("Token generation did not return a new token ID.");
      }

      const targetStatus = correctionMode ? "correction_required" : "link_sent";
      const updateResult = await client.query(
        `UPDATE public.joining_candidates
            SET onboarding_status = $1,
                onboarding_link_sent_at = $2
          WHERE id = $3
            AND status = $4
            AND onboarding_status IS NOT DISTINCT FROM $5
            AND onboarding_submission_id = $6
            AND employee_record_id IS NULL
            AND onboarding_verification_reopened_at IS NOT DISTINCT FROM $7
          RETURNING id`,
        [
          targetStatus,
          nowIso,
          candidateId,
          candidate.status,
          candidate.onboarding_status,
          submissionId,
          candidate.onboarding_verification_reopened_at,
        ]
      );

      if (!updateResult.rowCount) {
        throw new RouteError(
          "Candidate details changed while generating the link. Refresh and try again.",
          409
        );
      }

      const eventType = correctionMode
        ? "onboarding_correction_link_send_started"
        : "onboarding_link_send_started";

      const eventResult = await client.query<{ id: string }>(
        `INSERT INTO public.joining_onboarding_events
           (candidate_id, submission_id, actor_type, actor_user_id, event_type, event_details)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)
         RETURNING id`,
        [
          candidateId,
          submissionId,
          role,
          actorId,
          eventType,
          JSON.stringify({
            token_id: generation.new_token_id,
            expires_at: expiresAt,
            submission_version: submission.version,
            recipient,
          }),
        ]
      );

      return {
        context: {
          candidateId,
          submissionId,
          candidate,
          actorId,
          role,
          recipient,
          correctionMode,
          correctionInstructions,
          submissionVersion: submission.version,
          rawToken,
          tokenId: generation.new_token_id,
          previousTokenId: generation.previous_token_id,
          lockId,
          eventId: eventResult.rows[0].id,
          expiresAt,
          nowIso,
          targetStatus,
          onboardingUrl: onboardingUrl.toString(),
        } satisfies SendContext,
      };
    });

    if ("error" in prepared) {
      return responseError(prepared.error ?? "Unable to prepare onboarding link.", prepared.status ?? 500);
    }

    sendContext = prepared.context;
  } catch (error) {
    const dbError = error as { code?: string; message?: string };

    if (error instanceof RouteError) {
      return responseError(error.message, error.status);
    }
    if (
      dbError.code === "55P03" ||
      dbError.message?.includes("being generated concurrently")
    ) {
      return responseError(
        "An onboarding link is being generated concurrently. Please refresh and try again.",
        409
      );
    }
    if (dbError.message?.toLowerCase().includes("submission has changed")) {
      return responseError("The onboarding submission has changed. Refresh and try again.", 409);
    }

    console.error("[Onboarding Link] Preparation failed:", error);
    return responseError("Unable to prepare the onboarding link. Please try again.", 500);
  }

  const apiKey = process.env.RESEND_API_KEY!;
  const fromEmail = process.env.RESEND_FROM_EMAIL!;
  const resend = new Resend(apiKey);
  const email = makeEmail(sendContext);

  let emailResult: Awaited<ReturnType<typeof resend.emails.send>>;

  try {
    emailResult = await resend.emails.send({
      from: fromEmail,
      to: [sendContext.recipient],
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
  } catch (error) {
    console.error("[Onboarding Link] Email outcome could not be confirmed:", error);

    try {
      await withCognitoTransaction(accessToken!, async (client) => {
        await client.query(
          `UPDATE public.joining_onboarding_events
              SET event_type = $1,
                  event_details = $2::jsonb
            WHERE id = $3 AND candidate_id = $4 AND submission_id = $5`,
          [
            sendContext.correctionMode
              ? "onboarding_correction_link_send_outcome_unknown"
              : "onboarding_link_send_outcome_unknown",
            JSON.stringify({
              token_id: sendContext.tokenId,
              expires_at: sendContext.expiresAt,
              submission_version: sendContext.submissionVersion,
              recipient: sendContext.recipient,
              reason: "The email provider outcome could not be confirmed.",
            }),
            sendContext.eventId,
            sendContext.candidateId,
            sendContext.submissionId,
          ]
        );
      });
    } catch (auditError) {
      console.error("[Onboarding Link] Unknown-outcome audit update failed:", auditError);
    }

    return responseError(
      "The email provider's delivery outcome could not be confirmed. Check email delivery activity before trying again.",
      502
    );
  }

  if (emailResult.error) {
    console.error("[Onboarding Link] Resend delivery failed:", emailResult.error);

    try {
      await withCognitoTransaction(accessToken!, async (client) => {
        await client.query(
          `SELECT public.rollback_candidate_onboarding_link_generation(
             $1::uuid, $2::uuid, $3::uuid, $4::uuid
           )`,
          [
            sendContext.candidateId,
            sendContext.lockId,
            sendContext.tokenId,
            sendContext.previousTokenId,
          ]
        );

        await client.query(
          `UPDATE public.joining_candidates
              SET onboarding_status = $1,
                  onboarding_link_sent_at = $2
            WHERE id = $3
              AND onboarding_status = $4
              AND onboarding_link_sent_at = $5`,
          [
            sendContext.candidate.onboarding_status,
            sendContext.candidate.onboarding_link_sent_at,
            sendContext.candidateId,
            sendContext.targetStatus,
            sendContext.nowIso,
          ]
        );

        await client.query(
          `UPDATE public.joining_onboarding_events
              SET event_type = $1,
                  event_details = $2::jsonb
            WHERE id = $3 AND candidate_id = $4 AND submission_id = $5`,
          [
            sendContext.correctionMode
              ? "onboarding_correction_link_email_failed"
              : "onboarding_link_email_failed",
            JSON.stringify({
              token_id: sendContext.tokenId,
              reason: "Email provider returned an error.",
              submission_version: sendContext.submissionVersion,
              recipient: sendContext.recipient,
            }),
            sendContext.eventId,
            sendContext.candidateId,
            sendContext.submissionId,
          ]
        );
      });
    } catch (rollbackError) {
      console.error("[Onboarding Link] Email failure rollback failed:", rollbackError);
    }

    return responseError(
      sendContext.correctionMode
        ? "The correction email could not be sent. Please try again."
        : "The onboarding email could not be sent. Please try again.",
      502
    );
  }

  let auditWarning = false;

  try {
    await withCognitoTransaction(accessToken!, async (client) => {
      const auditResult = await client.query(
        `UPDATE public.joining_onboarding_events
            SET event_type = $1,
                event_details = $2::jsonb
          WHERE id = $3 AND candidate_id = $4 AND submission_id = $5`,
        [
          sendContext.correctionMode
            ? "onboarding_correction_link_sent"
            : "onboarding_link_sent",
          JSON.stringify({
            token_id: sendContext.tokenId,
            expires_at: sendContext.expiresAt,
            submission_version: sendContext.submissionVersion,
            recipient: sendContext.recipient,
          }),
          sendContext.eventId,
          sendContext.candidateId,
          sendContext.submissionId,
        ]
      );

      if (auditResult.rowCount !== 1) {
        throw new Error("Onboarding send audit record was not finalized.");
      }

      await client.query(
        `SELECT public.finish_candidate_onboarding_link_generation($1::uuid, $2::uuid)`,
        [sendContext.candidateId, sendContext.lockId]
      );
    });
  } catch (error) {
    auditWarning = true;
    console.error("[Onboarding Link] Delivery succeeded but finalization failed:", error);
  }

  return NextResponse.json(
    {
      success: true,
      message: auditWarning
        ? "The email was sent, but its audit record could not be finalized. Check the onboarding event history before attempting another send."
        : sendContext.correctionMode
          ? "Correction link sent successfully."
          : "Onboarding link sent successfully.",
      expiresAt: sendContext.expiresAt,
      onboardingStatus: sendContext.targetStatus,
      previousLinksRevoked: true,
      ...(auditWarning ? { auditWarning: true } : {}),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
