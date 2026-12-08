import { NextResponse } from "next/server";
import { Resend } from "resend";
import { createHash, randomBytes } from "node:crypto";
import { cloudinary } from "@/lib/cloudinary-client";
import { createClient, createAdminClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type FinalizeOfferResult = {
  success?: boolean;
  error?: string;
};

type ReservationResult = {
  success?: boolean;
  attempt_id?: string;
  error?: string;
};

type SendCandidate = {
  id: string;
  first_name: string;
  last_name: string;
  personal_email: string | null;
  status: string;
  designation: string | null;
  department: string | null;
  employment_type: string | null;
  work_location: string | null;
  annual_ctc: number | null;
  experience_level: string | null;
  total_experience_years: number | null;
  total_experience_months: number | null;
  pf_eligible: boolean | null;
  esi_eligible: boolean | null;
  pt_eligible: boolean | null;
  tds_eligible: boolean | null;
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createActionToken() {
  const token = randomBytes(32).toString("hex");

  return {
    token,
    tokenHash: createHash("sha256").update(token).digest("hex"),
  };
}

function getAppBaseUrl() {
  const configuredUrl = process.env.APP_BASE_URL;

  if (!configuredUrl) {
    throw new Error("APP_BASE_URL is not configured.");
  }

  return configuredUrl.replace(/\/+$/, "");
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return "";
  }

  return String(value);
}

function formatEmploymentType(value: unknown): string {
  const types: Record<string, string> = {
    full_time: "Full-time",
    contract: "Contract",
    intern: "Intern",
  };

  const type = formatValue(value);

  return types[type] || type;
}

function formatExperienceLevel(value: unknown): string {
  const levels: Record<string, string> = {
    fresher: "Fresher",
    experienced: "Experienced",
  };

  const level = formatValue(value);

  return levels[level] || level;
}

function formatExperience(
  level: unknown,
  years: unknown,
  months: unknown
): string {
  if (level === "fresher") {
    return "Fresher (0 Years 0 Months)";
  }

  const y = Number(years ?? 0);
  const m = Number(months ?? 0);

  return `${y} ${y === 1 ? "Year" : "Years"} ${m} ${
    m === 1 ? "Month" : "Months"
  }`;
}

function formatCtc(value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return "";
  }

  const amount = Number(value);

  if (!Number.isFinite(amount)) return "";

  return `${amount.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  })} per annum`;
}

function formatApplicability(value: boolean): string {
  return value ? "Applicable" : "Not applicable";
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[char];
  });
}

async function authorizeHr() {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false as const,
      error: "Unauthorized",
      status: 401,
    };
  }

  const admin = await createAdminClient();

  const { data: profile, error } = await admin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    console.error("[Offer Send] Role check failed:", error);

    return {
      ok: false as const,
      error: "Unable to verify access.",
      status: 500,
    };
  }

  if (profile?.role !== "hr") {
    return {
      ok: false as const,
      error: "HR access required.",
      status: 403,
    };
  }

  return {
    ok: true as const,
    admin,
    user,
  };
}

// ============================================================
// POST: SEND THE ALREADY-GENERATED OFFER
// ============================================================

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  let reservationAttemptId: string | null = null;
  let emailSubmissionStarted = false;
  let emailAccepted = false;

  // If an attempt is reserved but the email has definitely not been
  // submitted, the reservation can safely be released.
  let releaseReservation:
    | (() => Promise<boolean>)
    | null = null;

  try {
    // 1. Authenticate HR.
    const auth = await authorizeHr();

    if (!auth.ok) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    // 2. Validate candidate ID.
    const { id } = await context.params;

    if (!uuidPattern.test(id)) {
      return NextResponse.json(
        { error: "Invalid candidate ID." },
        { status: 400 }
      );
    }

    // 3. Parse document ID.
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    if (
      typeof body !== "object" ||
      body === null ||
      Array.isArray(body) ||
      !("documentId" in body) ||
      typeof body.documentId !== "string" ||
      !uuidPattern.test(body.documentId)
    ) {
      return NextResponse.json(
        { error: "A valid offer document ID is required." },
        { status: 400 }
      );
    }

    const documentId = body.documentId;

    // 4. Load candidate.
    const { data: candidateData, error: candidateError } =
      await auth.admin
        .from("joining_candidates")
        .select(
          "id, first_name, last_name, personal_email, status, designation, department, employment_type, work_location, annual_ctc, experience_level, total_experience_years, total_experience_months, pf_eligible, esi_eligible, pt_eligible, tds_eligible"
        )
        .eq("id", id)
        .maybeSingle();

    if (candidateError) throw candidateError;

    const candidate =
      candidateData as unknown as SendCandidate | null;

    if (!candidate) {
      return NextResponse.json(
        { error: "Joining candidate not found." },
        { status: 404 }
      );
    }

    if (!["selected", "offer_sent"].includes(candidate.status)) {
      return NextResponse.json(
        {
          error:
            "The offer cannot be sent for the candidate's current status.",
        },
        { status: 409 }
      );
    }

    const recipient = candidate.personal_email?.trim();

    if (!recipient) {
      return NextResponse.json(
        {
          error:
            "The candidate does not have a personal email address.",
        },
        { status: 400 }
      );
    }

    // 5. Load the exact saved offer document.
    const { data: document, error: documentError } =
      await auth.admin
        .from("joining_documents")
        .select(
          "id, candidate_id, document_type, version, storage_path, sent_at"
        )
        .eq("id", documentId)
        .eq("candidate_id", id)
        .eq("document_type", "offer_letter")
        .maybeSingle();

    if (documentError) throw documentError;

    if (!document) {
      return NextResponse.json(
        { error: "The generated offer document was not found." },
        { status: 404 }
      );
    }

    if (document.sent_at) {
      return NextResponse.json(
        {
          error:
            "This offer document has already been sent. Generate a new offer revision if you need to send updated terms.",
        },
        { status: 409 }
      );
    }

    // 6. Verify this is the latest offer revision.
    const { data: latestDocuments, error: latestError } =
      await auth.admin
        .from("joining_documents")
        .select("id, version")
        .eq("candidate_id", id)
        .eq("document_type", "offer_letter")
        .order("version", { ascending: false })
        .limit(1);

    if (latestError) throw latestError;

    const latestDocument = latestDocuments?.[0];

    if (!latestDocument || latestDocument.id !== document.id) {
      return NextResponse.json(
        {
          error:
            "This is not the latest offer revision. Please use the latest generated offer.",
        },
        { status: 409 }
      );
    }

    if (!document.storage_path) {
      return NextResponse.json(
        { error: "The saved offer PDF has no storage reference." },
        { status: 500 }
      );
    }

    // 7. Validate email configuration.
    const apiKey = process.env.RESEND_API_KEY;
    const fromEmail = process.env.RESEND_FROM_EMAIL;

    if (!apiKey || !fromEmail) {
      console.error("[Offer Send] Resend configuration is missing.");

      return NextResponse.json(
        {
          error:
            "Email service is not configured. Check RESEND_API_KEY and RESEND_FROM_EMAIL.",
        },
        { status: 500 }
      );
    }

    const baseUrl = getAppBaseUrl();

    // 8. Retrieve the existing authenticated PDF from Cloudinary.
    // This does not regenerate or modify the offer.
    const downloadUrl = cloudinary.utils.private_download_url(
      document.storage_path,
      "pdf",
      {
        resource_type: "raw",
        type: "authenticated",
        expires_at: Math.floor(Date.now() / 1000) + 300,
        attachment: true,
      }
    );

    const pdfResponse = await fetch(downloadUrl, {
      cache: "no-store",
    });

    if (!pdfResponse.ok) {
      console.error(
        "[Offer Send] Cloudinary PDF download failed:",
        pdfResponse.status,
        await pdfResponse.text()
      );

      return NextResponse.json(
        {
          error:
            "Unable to retrieve the saved offer PDF. Please verify the Cloudinary document.",
        },
        { status: 502 }
      );
    }

    const pdfBuffer = Buffer.from(
      await pdfResponse.arrayBuffer()
    );

    if (
      pdfBuffer.length === 0 ||
      pdfBuffer.subarray(0, 5).toString("ascii") !== "%PDF-"
    ) {
      return NextResponse.json(
        { error: "The saved offer document is not a valid PDF." },
        { status: 502 }
      );
    }

    // 9. Load the company logo.
    const logoResponse = await fetch(
      new URL("/logo.png", baseUrl),
      { cache: "no-store" }
    );

    if (!logoResponse.ok) {
      return NextResponse.json(
        {
          error:
            "Unable to load the company logo for the offer email.",
        },
        { status: 500 }
      );
    }

    const logoBuffer = Buffer.from(
      await logoResponse.arrayBuffer()
    );

    // 10. Reserve the exact document before creating tokens or
    // attempting to send the email.
    const { data: reservationData, error: reservationError } =
      await auth.admin.rpc("reserve_joining_offer_send", {
        p_candidate_id: candidate.id,
        p_document_id: document.id,
      });

    if (reservationError) {
      console.error(
        "[Offer Send] Reservation failed:",
        reservationError
      );

      throw new Error(
        "Unable to reserve this offer for sending. Please try again."
      );
    }

    const reservation =
      reservationData as ReservationResult | null;

    if (!reservation?.success) {
      return NextResponse.json(
        {
          error:
            reservation?.error ||
            "This offer is already being sent, has already been sent, or requires recovery. Please check its status before trying again.",
        },
        { status: 409 }
      );
    }

    if (
      !reservation.attempt_id ||
      !uuidPattern.test(reservation.attempt_id)
    ) {
      console.error(
        "[Offer Send] Reservation returned no valid attempt ID:",
        reservation
      );

      return NextResponse.json(
        {
          error:
            "The offer reservation was created, but its attempt ID could not be verified. Do not retry until the send status has been checked.",
        },
        { status: 500 }
      );
    }

    reservationAttemptId = reservation.attempt_id;

    // Release only when we know Resend has not accepted the email.
    releaseReservation = async () => {
      if (!reservationAttemptId) return false;

      const { data, error } = await auth.admin.rpc(
        "release_joining_offer_send",
        {
          p_candidate_id: candidate.id,
          p_document_id: document.id,
          p_attempt_id: reservationAttemptId,
        }
      );

      if (error) {
        console.error(
          "[Offer Send] Reservation release failed:",
          error
        );

        return false;
      }

      const result = data as { success?: boolean; error?: string } | null;

      if (!result?.success) {
        console.error(
          "[Offer Send] Reservation was not released:",
          result
        );

        return false;
      }

      reservationAttemptId = null;
      return true;
    };

    // 11. Create fresh accept and decline tokens.
    const acceptToken = createActionToken();
    const declineToken = createActionToken();

    const tokenExpiry = new Date(
      Date.now() + 7 * 24 * 60 * 60 * 1000
    ).toISOString();

    const { error: tokenInsertError } = await auth.admin
      .from("joining_action_tokens")
      .insert([
        {
          candidate_id: candidate.id,
          document_id: document.id,
          token_hash: acceptToken.tokenHash,
          action: "accept_offer",
          expires_at: tokenExpiry,
        },
        {
          candidate_id: candidate.id,
          document_id: document.id,
          token_hash: declineToken.tokenHash,
          action: "decline_offer",
          expires_at: tokenExpiry,
        },
      ]);

    if (tokenInsertError) {
      console.error(
        "[Offer Send] Token creation failed:",
        tokenInsertError
      );

      await releaseReservation();

      return NextResponse.json(
        {
          error:
            "Unable to create the offer response links. The send reservation has been released if cleanup succeeded.",
        },
        { status: 500 }
      );
    }

    const acceptUrl =
      `${baseUrl}/joining/respond?token=${acceptToken.token}&action=accept_offer`;

    const declineUrl =
      `${baseUrl}/joining/respond?token=${declineToken.token}&action=decline_offer`;

    // 12. Format employment and statutory details.
    const employmentDetails: [string, string][] = [
      ["Designation", formatValue(candidate.designation)],
      ["Department", formatValue(candidate.department)],
      [
        "Employment Type",
        formatEmploymentType(candidate.employment_type),
      ],
      ["Work Location", formatValue(candidate.work_location)],
      ["Annual CTC", formatCtc(candidate.annual_ctc)],
      [
        "Experience Level",
        formatExperienceLevel(candidate.experience_level),
      ],
      [
        "Total Experience",
        formatExperience(
          candidate.experience_level,
          candidate.total_experience_years,
          candidate.total_experience_months
        ),
      ],
      [
        "Provident Fund (PF)",
        formatApplicability(candidate.pf_eligible === true),
      ],
      [
        "Employee State Insurance (ESI)",
        formatApplicability(candidate.esi_eligible === true),
      ],
      [
        "Professional Tax (PT)",
        formatApplicability(candidate.pt_eligible === true),
      ],
      [
        "Tax Deducted at Source (TDS)",
        formatApplicability(candidate.tds_eligible === true),
      ],
    ];

    const detailsText = employmentDetails.map(
      ([label, value]) => `${label}: ${value}`
    );

    const detailsHtml = employmentDetails
      .map(
        ([label, value]) => `
          <tr>
            <td style="padding: 9px 12px; border-bottom: 1px solid #e5e7eb; color: #555; width: 42%;">
              <strong>${escapeHtml(label)}</strong>
            </td>
            <td style="padding: 9px 12px; border-bottom: 1px solid #e5e7eb;">
              ${escapeHtml(value)}
            </td>
          </tr>
        `
      )
      .join("");

    const statutoryDisclaimer =
      "Statutory applicability is based on the information confirmed by HR at the offer stage. Final statutory treatment and deductions are subject to applicable law, employee details and payroll verification.";

    // 13. Send the already-generated PDF through Resend.
    const resend = new Resend(apiKey);

    // From this point, a thrown network error can mean the provider
    // accepted the email but the response did not reach this server.
    // Therefore, do not automatically release the reservation in that case.
    emailSubmissionStarted = true;

    const { data: emailData, error: emailError } =
      await resend.emails.send({
        from: fromEmail,
        to: [recipient],
        subject: `Offer Letter - ${candidate.first_name} ${candidate.last_name}`,

        text: [
          `Dear ${candidate.first_name} ${candidate.last_name},`,
          "",
          "Congratulations!",
          "",
          "We are pleased to offer you a position at TEENS SOFTWARE SOLUTIONS LLP.",
          "Please find your offer letter attached to this email.",
          "",
          "EMPLOYMENT AND STATUTORY DETAILS",
          "--------------------------------",
          ...detailsText,
          "",
          statutoryDisclaimer,
          "",
          "Please review the attached offer letter carefully, including the terms and conditions.",
          "",
          "Please confirm your decision using one of the links below:",
          "",
          `Accept Offer: ${acceptUrl}`,
          "",
          `Reject Offer: ${declineUrl}`,
          "",
          "These links expire 7 days after they are issued. You will be asked to confirm your decision before it is submitted.",
          "",
          "If you have any questions, please contact our HR team.",
          "",
          "Regards,",
          "HR Team",
          "TEENS SOFTWARE SOLUTIONS LLP",
          "Hyderabad, Telangana, India",
        ].join("\n"),

        html: `
          <div style="font-family: Arial, Helvetica, sans-serif; color: #222; line-height: 1.6; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 10px;">

            <div style="text-align: center; margin-bottom: 28px;">
              <img
                src="cid:company-logo"
                alt="TEENS SOFTWARE SOLUTIONS LLP"
                width="180"
                style="display:block;width:180px;height:auto;margin:0 auto;"
              />
            </div>

            <p>Dear ${escapeHtml(formatValue(candidate.first_name))} ${escapeHtml(formatValue(candidate.last_name))},</p>

            <p>
              Congratulations! We are pleased to offer you a position at
              <strong>TEENS SOFTWARE SOLUTIONS LLP</strong>.
            </p>

            <p>
              Please find your offer letter attached. Below is a summary of your
              employment and statutory details for your reference.
            </p>

            <h3 style="font-size: 16px; margin: 24px 0 10px; color: #1f2937;">
              Employment and Statutory Details
            </h3>

            <table role="presentation" style="width: 100%; border-collapse: collapse; border: 1px solid #e5e7eb; font-size: 14px;">
              <tbody>
                ${detailsHtml}
              </tbody>
            </table>

            <p style="font-size: 12px; color: #666; margin-top: 12px;">
              ${escapeHtml(statutoryDisclaimer)}
            </p>

            <p>
              Please review the attached offer letter carefully, including the
              employment terms and applicable company policies.
            </p>

            <h3 style="font-size: 16px; margin: 24px 0 10px; color: #1f2937;">
              Confirm Your Decision
            </h3>

            <p>Please select one of the options below:</p>

            <div style="text-align: center; margin: 30px 0;">
              <a
                href="${acceptUrl}"
                style="display: inline-block; background-color: #16803d; color: #ffffff; padding: 13px 26px; margin: 6px; text-decoration: none; border-radius: 6px; font-weight: bold;"
              >Accept Offer</a>

              <a
                href="${declineUrl}"
                style="display: inline-block; background-color: #b42318; color: #ffffff; padding: 13px 26px; margin: 6px; text-decoration: none; border-radius: 6px; font-weight: bold;"
              >Reject Offer</a>
            </div>

            <p style="font-size: 14px; color: #555;">
              These links expire 7 days after they are issued. After selecting
              an option, you will be asked to confirm your decision before it
              is submitted.
            </p>

            <p>
              If you have any questions or need clarification, please contact our HR team.
            </p>

            <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 26px 0;" />

            <p>
              Best regards,<br />
              HR Team<br />
              <strong>TEENS SOFTWARE SOLUTIONS LLP</strong><br />
              Hyderabad, Telangana, India
            </p>
          </div>
        `,

        attachments: [
          {
            filename: `Offer-Letter-${candidate.id}-v${document.version}.pdf`,
            content: pdfBuffer,
            contentType: "application/pdf",
          },
          {
            filename: "logo.png",
            content: logoBuffer,
            contentType: "image/png",
            contentId: "company-logo",
          },
        ],
      });

    // 14. A provider-returned error means the send was rejected.
    // Release the reservation; the RPC also revokes this document's
    // unused response tokens.
    if (emailError) {
      console.error("[Offer Send] Resend rejected the email:", emailError);

      const released = await releaseReservation();

      return NextResponse.json(
        {
          error: released
            ? "The offer email was rejected by the email provider. The send reservation has been released. You can retry."
            : "The offer email was rejected, but reservation cleanup failed. Check the send status before retrying.",
        },
        { status: 502 }
      );
    }

    // A missing provider ID without an explicit error is ambiguous.
    // Do not release the reservation or allow a duplicate send.
    if (!emailData?.id) {
      console.error(
        "[Offer Send] Resend returned no email ID and no explicit error."
      );

      return NextResponse.json(
        {
          error:
            "The email provider returned an uncertain result. The send reservation has been kept to prevent duplicate emails. Check the Resend dashboard before retrying.",
          emailOutcomeUncertain: true,
          documentId: document.id,
        },
        { status: 502 }
      );
    }

    emailAccepted = true;

    // 15. Finalize the offer in the database.
    const { data: finalizeResult, error: finalizeError } =
      await auth.admin.rpc("finalize_joining_offer_send", {
        p_candidate_id: candidate.id,
        p_document_id: document.id,
        p_email_provider_id: emailData.id,
      });

    const finalized =
      finalizeResult as FinalizeOfferResult | null;

    if (
      finalizeError ||
      !finalized ||
      finalized.success !== true
    ) {
      console.error(
        "[Offer Send] Finalization failed:",
        finalizeError || finalized
      );

      // Do not release the reservation here. Resend accepted the email.
      return NextResponse.json(
        {
          error:
            "Resend accepted the email, but the offer could not be finalized in the database. The send reservation has been kept to prevent duplicate emails. Check Resend and the database before recovery.",
          emailAccepted: true,
          emailId: emailData.id,
          documentId: document.id,
        },
        { status: 500 }
      );
    }

    // Finalization succeeded; the reservation is now represented by
    // the sent_at/email_provider_id fields and activated response tokens.
    reservationAttemptId = null;
    releaseReservation = null;

    // 16. Read finalized document.
    const {
      data: finalizedDocument,
      error: finalizedDocumentError,
    } = await auth.admin
      .from("joining_documents")
      .select(
        "id, candidate_id, document_type, version, generated_at, sent_at, email_provider_id"
      )
      .eq("id", document.id)
      .single();

    if (finalizedDocumentError || !finalizedDocument) {
      console.error(
        "[Offer Send] Final document read failed:",
        finalizedDocumentError
      );

      return NextResponse.json(
        {
          error:
            "The offer email was sent and finalized, but the final document details could not be loaded.",
          emailAccepted: true,
          offerFinalized: true,
          documentId: document.id,
        },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        message: `Offer letter sent successfully to ${recipient}.`,
        emailAccepted: true,
        offerFinalized: true,
        emailId: emailData.id,
        document: finalizedDocument,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[Offer Send] Failed:", error);

    // Safe cleanup is allowed only before the Resend request begins.
    if (
      reservationAttemptId &&
      !emailSubmissionStarted &&
      releaseReservation
    ) {
      await releaseReservation();
    }

    if (emailSubmissionStarted && !emailAccepted) {
      return NextResponse.json(
        {
          error:
            "The email request ended without a confirmed provider response. The send reservation has been kept to prevent duplicate emails. Check the Resend dashboard before retrying.",
          emailOutcomeUncertain: true,
        },
        { status: 502 }
      );
    }

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to send the offer letter.",
        ...(emailAccepted
          ? {
              emailAccepted: true,
              message:
                "The email provider accepted the email. Check the offer finalization status before retrying.",
            }
          : {}),
      },
      { status: 500 }
    );
  }
}
