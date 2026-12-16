import { NextResponse } from "next/server";
import { Resend } from "resend";
import type {
  UploadApiErrorResponse,
  UploadApiResponse,
} from "cloudinary";

import { cloudinary } from "@/lib/cloudinary-client";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import { generatePromotionLetterPdf } from "@/lib/promotions/promotion-letter";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

type ReservationResult = {
  success?: boolean;
  attempt_id?: string;
  error?: string;
};

type RpcResult = {
  success?: boolean;
  error?: string;
};

type PromotionEmployee = {
  id: string;
  employee_id: string;
  first_name: string;
  last_name: string;
  email: string | null;
};

type PromotionRecord = {
  id: string;
  employee_id: string;
  status: string;
  old_designation: string | null;
  new_designation_name: string;
  old_monthly_ctc: number | string | null;
  new_annual_ctc: number | string | null;
  effective_date: string;
  letter_document_id: string | null;
};

type PromotionDocument = {
  id: string;
  document_name: string;
  document_url: string;
  cloudinary_public_id: string | null;
  cloudinary_resource_type: string | null;
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

function uploadPrivatePdf(
  buffer: Buffer,
  publicId: string
): Promise<{ public_id: string }> {
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream(
      {
        resource_type: "raw",
        type: "authenticated",
        access_mode: "authenticated",
        public_id: publicId,
        overwrite: true,
        format: "pdf",
        tags: ["employee-promotion"],
      },
      (
        error: UploadApiErrorResponse | undefined,
        result: UploadApiResponse | undefined
      ) => {
        if (error) {
          reject(error);
          return;
        }

        if (!result?.public_id) {
          reject(new Error("Cloudinary did not return an asset ID."));
          return;
        }

        resolve({ public_id: result.public_id });
      }
    ).end(buffer);
  });
}

export async function POST(
  _request: Request,
  context: RouteContext
) {
  let admin: Awaited<ReturnType<typeof createAdminClient>> | null = null;
  let attemptId: string | null = null;
  let emailSubmissionStarted = false;
  let emailAccepted = false;

  const releaseReservation = async (): Promise<boolean> => {
    if (!admin || !attemptId) return false;

    const { data, error } = await admin.rpc(
      "release_promotion_email_send",
      {
        p_promotion_id: promotionId,
        p_attempt_id: attemptId,
      }
    );

    if (error) {
      console.error(
        "[Promotion Letter] Reservation release failed:",
        error
      );
      return false;
    }

    const result = data as RpcResult | null;

    if (!result?.success) {
      console.error(
        "[Promotion Letter] Reservation was not released:",
        result
      );
      return false;
    }

    attemptId = null;
    return true;
  };

  const markUncertain = async (): Promise<void> => {
    if (!admin || !attemptId) return;

    const { data, error } = await admin.rpc(
      "mark_promotion_email_uncertain",
      {
        p_promotion_id: promotionId,
        p_attempt_id: attemptId,
      }
    );

    if (error || !(data as RpcResult | null)?.success) {
      console.error(
        "[Promotion Letter] Unable to mark email outcome uncertain:",
        error || data
      );
    }
  };

  let promotionId = "";

  try {
    // 1. Authenticate the user.
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Unauthorized." },
        { status: 401 }
      );
    }

    // 2. Only the CEO can generate or retry a promotion letter.
    admin = await createAdminClient();

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) throw profileError;

    if (String(profile?.role ?? "").toLowerCase() !== "ceo") {
      return NextResponse.json(
        { error: "Only the CEO can process promotion letters." },
        { status: 403 }
      );
    }

    // 3. Validate promotion ID.
    const { id } = await context.params;
    promotionId = id;

    if (!uuidPattern.test(promotionId)) {
      return NextResponse.json(
        { error: "Invalid promotion ID." },
        { status: 400 }
      );
    }

    // 4. Load the approved promotion.
    const { data: promotionData, error: promotionError } =
      await admin
        .from("employee_promotions")
        .select(
          "id, employee_id, status, old_designation, new_designation_name, old_monthly_ctc, new_annual_ctc, effective_date, letter_document_id"
        )
        .eq("id", promotionId)
        .maybeSingle();

    if (promotionError) throw promotionError;

    const promotion =
      promotionData as PromotionRecord | null;

    if (!promotion) {
      return NextResponse.json(
        { error: "Promotion request not found." },
        { status: 404 }
      );
    }

    if (promotion.status !== "approved") {
      return NextResponse.json(
        { error: "Only approved promotions can have letters generated." },
        { status: 409 }
      );
    }

    // 5. Load the employee's registered details.
    const { data: employeeData, error: employeeError } =
      await admin
        .from("employees")
        .select("id, employee_id, first_name, last_name, email")
        .eq("id", promotion.employee_id)
        .maybeSingle();

    if (employeeError) throw employeeError;

    const employee =
      employeeData as PromotionEmployee | null;

    if (!employee) {
      return NextResponse.json(
        { error: "The employee associated with this promotion was not found." },
        { status: 404 }
      );
    }

    // 6. Reserve the promotion before generating or sending anything.
    const { data: reservationData, error: reservationError } =
      await admin.rpc("reserve_promotion_email_send", {
        p_promotion_id: promotion.id,
      });

    if (reservationError) throw reservationError;

    const reservation =
      reservationData as ReservationResult | null;

    if (!reservation?.success) {
      return NextResponse.json(
        {
          error:
            reservation?.error ||
            "This promotion is already being processed, has already been emailed, or requires manual recovery.",
        },
        { status: 409 }
      );
    }

    if (
      !reservation.attempt_id ||
      !uuidPattern.test(reservation.attempt_id)
    ) {
      console.error(
        "[Promotion Letter] Invalid reservation response:",
        reservation
      );

      return NextResponse.json(
        {
          error:
            "The promotion was reserved, but its attempt ID could not be verified. Check its status before retrying.",
        },
        { status: 500 }
      );
    }

    attemptId = reservation.attempt_id;

    // 7. Find an existing letter first, so retries reuse it.
    let document: PromotionDocument | null = null;

    if (promotion.letter_document_id) {
      const { data, error } = await admin
        .from("employee_documents")
        .select(
          "id, document_name, document_url, cloudinary_public_id, cloudinary_resource_type"
        )
        .eq("id", promotion.letter_document_id)
        .eq("employee_id", employee.id)
        .maybeSingle();

      if (error) throw error;

      document = data as PromotionDocument | null;
    }

    // Recover a document saved before a previous request failed to link it.
    if (!document) {
      const { data, error } = await admin
        .from("employee_documents")
        .select(
          "id, document_name, document_url, cloudinary_public_id, cloudinary_resource_type"
        )
        .eq("employee_id", employee.id)
        .eq("document_url", `promotion-letter://${promotion.id}`)
        .maybeSingle();

      if (error) throw error;

      document = data as PromotionDocument | null;
    }

    // 8. Generate and save the PDF only if it does not already exist.
    if (!document) {
      const previousMonthlyCtc = Number(
        promotion.old_monthly_ctc ?? 0
      );

      const revisedAnnualCtc = Number(
        promotion.new_annual_ctc ?? 0
      );

      const previousAnnualCtc =
        Number.isFinite(previousMonthlyCtc)
          ? previousMonthlyCtc * 12
          : 0;

      const fullName =
        `${employee.first_name} ${employee.last_name}`.trim();

      const pdfBuffer = await generatePromotionLetterPdf({
        employeeName: fullName,
        employeeCode: employee.employee_id,
        previousDesignation: promotion.old_designation || "",
        newDesignation: promotion.new_designation_name,
        previousAnnualCtc,
        revisedAnnualCtc,
        effectiveDate: promotion.effective_date,
        promotionId: promotion.id,
      });

      const publicId =
        `employee-promotions/${employee.id}/${promotion.id}`;

      const uploaded = await uploadPrivatePdf(
        pdfBuffer,
        publicId
      );

      const documentName =
        `Promotion-Letter-${employee.employee_id}-${promotion.id}.pdf`;

      const { data: insertedDocument, error: insertError } =
        await admin
          .from("employee_documents")
          .insert({
            employee_id: employee.id,
            document_type: "Promotion Letter",
            document_name: documentName,
            document_url: `promotion-letter://${promotion.id}`,
            cloudinary_public_id: uploaded.public_id,
            cloudinary_resource_type: "raw",
            verification_status: "approved",
          })
          .select(
            "id, document_name, document_url, cloudinary_public_id, cloudinary_resource_type"
          )
          .single();

      if (insertError) throw insertError;

      document = insertedDocument as PromotionDocument;
    }

    if (
      !document.cloudinary_public_id ||
      document.cloudinary_resource_type !== "raw" ||
      !document.document_name.toLowerCase().endsWith(".pdf")
    ) {
      throw new Error(
        "The saved promotion letter does not have a valid private PDF reference."
      );
    }

    // 9. Link the saved document to the promotion.
    const { error: linkError } = await admin
      .from("employee_promotions")
      .update({
        letter_document_id: document.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", promotion.id)
      .eq("status", "approved");

    if (linkError) throw linkError;

    // 10. Validate recipient and email configuration.
    const recipient = employee.email?.trim();
    const apiKey = process.env.RESEND_API_KEY;
    const fromEmail = process.env.RESEND_FROM_EMAIL;

    if (!recipient) {
      const released = await releaseReservation();

      return NextResponse.json(
        {
          success: false,
          letterGenerated: true,
          letterDocumentId: document.id,
          emailSent: false,
          error: "The employee does not have a registered email address.",
          reservationReleased: released,
        },
        { status: 422 }
      );
    }

    if (!apiKey || !fromEmail) {
      const released = await releaseReservation();

      console.error(
        "[Promotion Letter] Resend configuration is missing."
      );

      return NextResponse.json(
        {
          success: false,
          letterGenerated: true,
          letterDocumentId: document.id,
          emailSent: false,
          error:
            "The promotion letter was saved, but email service is not configured. Check RESEND_API_KEY and RESEND_FROM_EMAIL.",
          reservationReleased: released,
        },
        { status: 503 }
      );
    }

    // 11. Download the saved private PDF for the email attachment.
    const downloadUrl = cloudinary.utils.private_download_url(
      document.cloudinary_public_id,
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
      throw new Error(
        `Unable to retrieve the saved promotion PDF from Cloudinary (${pdfResponse.status}).`
      );
    }

    const attachmentBuffer = Buffer.from(
      await pdfResponse.arrayBuffer()
    );

    if (
      attachmentBuffer.length === 0 ||
      attachmentBuffer.subarray(0, 5).toString("ascii") !== "%PDF-"
    ) {
      throw new Error("The saved promotion document is not a valid PDF.");
    }

    // 12. Send the promotion letter.
    const resend = new Resend(apiKey);

    const fullName =
      `${employee.first_name} ${employee.last_name}`.trim();

    emailSubmissionStarted = true;

    const { data: emailData, error: emailError } =
      await resend.emails.send({
        from: fromEmail,
        to: [recipient],
        subject: `Promotion Letter and Salary Revision - ${employee.first_name}`,
        text: [
          `Dear ${fullName},`,
          "",
          "Congratulations on your promotion!",
          "",
          "We are pleased to inform you that your promotion has been approved by the management of Teens Software Solutions LLP.",
          "",
          `Your new designation will be ${promotion.new_designation_name}.`,
          `Your revised annual CTC will be ₹${Number(promotion.new_annual_ctc).toLocaleString("en-IN")}.`,
          `The changes will take effect from ${promotion.effective_date}.`,
          "",
          "Please find your official promotion and salary revision letter attached to this email.",
          "",
          "All other terms and conditions of your employment remain unchanged unless separately communicated by the company.",
          "",
          "Regards,",
          "HR Team",
          "Teens Software Solutions LLP",
          "Hyderabad, Telangana, India",
        ].join("\n"),
        html: `
          <div style="font-family: Arial, Helvetica, sans-serif; color: #222; line-height: 1.7; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 10px;">
            <h2 style="color: #142D4E;">Congratulations on Your Promotion!</h2>

            <p>Dear ${escapeHtml(fullName)},</p>

            <p>
              We are pleased to inform you that your promotion has been
              approved by the management of
              <strong>Teens Software Solutions LLP</strong>.
            </p>

            <p>Your revised employment details are:</p>

            <table role="presentation" style="width: 100%; border-collapse: collapse; font-size: 14px;">
              <tr>
                <td style="padding: 9px; border-bottom: 1px solid #e5e7eb;"><strong>Previous Designation</strong></td>
                <td style="padding: 9px; border-bottom: 1px solid #e5e7eb;">${escapeHtml(promotion.old_designation || "Not specified")}</td>
              </tr>
              <tr>
                <td style="padding: 9px; border-bottom: 1px solid #e5e7eb;"><strong>New Designation</strong></td>
                <td style="padding: 9px; border-bottom: 1px solid #e5e7eb;">${escapeHtml(promotion.new_designation_name)}</td>
              </tr>
              <tr>
                <td style="padding: 9px; border-bottom: 1px solid #e5e7eb;"><strong>Revised Annual CTC</strong></td>
                <td style="padding: 9px; border-bottom: 1px solid #e5e7eb;">₹${Number(promotion.new_annual_ctc).toLocaleString("en-IN")}</td>
              </tr>
              <tr>
                <td style="padding: 9px; border-bottom: 1px solid #e5e7eb;"><strong>Effective Date</strong></td>
                <td style="padding: 9px; border-bottom: 1px solid #e5e7eb;">${escapeHtml(promotion.effective_date)}</td>
              </tr>
            </table>

            <p>
              Please find your official promotion and salary revision letter
              attached to this email.
            </p>

            <p>
              All other terms and conditions of your employment will remain
              unchanged unless separately communicated by the company.
            </p>

            <p>
              We appreciate your continued contributions and wish you success
              in your new role.
            </p>

            <p>
              Regards,<br />
              HR Team<br />
              <strong>Teens Software Solutions LLP</strong><br />
              Hyderabad, Telangana, India
            </p>
          </div>
        `,
        attachments: [
          {
            filename: document.document_name,
            content: attachmentBuffer,
            contentType: "application/pdf",
          },
        ],
      });

    // 13. An explicit provider rejection is safe to retry.
    if (emailError) {
      console.error(
        "[Promotion Letter] Resend rejected the email:",
        emailError
      );

      const released = await releaseReservation();

      return NextResponse.json(
        {
          success: false,
          letterGenerated: true,
          letterDocumentId: document.id,
          emailSent: false,
          error: released
            ? "The email provider rejected the message. The reservation was released, so you can retry."
            : "The email provider rejected the message, but reservation cleanup failed. Check the send status before retrying.",
        },
        { status: 502 }
      );
    }

    // 14. No provider ID means the result is uncertain.
    if (!emailData?.id) {
      await markUncertain();

      return NextResponse.json(
        {
          success: false,
          letterGenerated: true,
          letterDocumentId: document.id,
          emailOutcomeUncertain: true,
          error:
            "The email provider returned no confirmation ID. The reservation is being kept to prevent duplicate emails. Check Resend before attempting recovery.",
        },
        { status: 502 }
      );
    }

    emailAccepted = true;

    // 15. Finalize the successful email send.
    const { data: finalizeData, error: finalizeError } =
      await admin.rpc("finalize_promotion_email_send", {
        p_promotion_id: promotion.id,
        p_attempt_id: attemptId,
        p_email_provider_id: emailData.id,
      });

    const finalized = finalizeData as RpcResult | null;

    if (
      finalizeError ||
      !finalized ||
      finalized.success !== true
    ) {
      console.error(
        "[Promotion Letter] Email finalization failed:",
        finalizeError || finalized
      );

      await markUncertain();

      return NextResponse.json(
        {
          success: false,
          letterGenerated: true,
          letterDocumentId: document.id,
          emailAccepted: true,
          emailId: emailData.id,
          error:
            "Resend accepted the email, but database finalization failed. The reservation is being kept to prevent duplicate emails. Check Resend and the promotion record.",
        },
        { status: 500 }
      );
    }

    attemptId = null;

    return NextResponse.json({
      success: true,
      message: `Promotion letter generated, saved, and emailed to ${recipient}.`,
      letterGenerated: true,
      letterDocumentId: document.id,
      emailSent: true,
      emailId: emailData.id,
    });
  } catch (error) {
    console.error("[Promotion Letter] Processing failed:", error);

    if (emailSubmissionStarted && !emailAccepted) {
      await markUncertain();

      return NextResponse.json(
        {
          success: false,
          emailOutcomeUncertain: true,
          error:
            "The email request ended without a confirmed provider response. The reservation is being kept to prevent duplicate emails. Check Resend before retrying.",
        },
        { status: 502 }
      );
    }

    if (attemptId && !emailSubmissionStarted) {
      await releaseReservation();
    }

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to process the promotion letter.",
        ...(emailAccepted
          ? {
              emailAccepted: true,
              message:
                "The email provider accepted the message. Check the promotion email status before retrying.",
            }
          : {}),
      },
      { status: 500 }
    );
  }
}
