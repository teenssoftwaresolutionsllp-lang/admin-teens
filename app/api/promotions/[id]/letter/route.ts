import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { uploadToS3, getS3Object } from "@/lib/s3";
import { generatePromotionLetterPdf } from "../../../../../lib/promotions/promotion-letter";

type RouteContext = { params: Promise<{ id: string }> };

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest, context: RouteContext) {
  const token = request.cookies.get("hrms_access_token")?.value;
  if (!token) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: "Invalid promotion ID." }, { status: 400 });
  }

  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) {
    return NextResponse.json({ error: "Email service is not configured." }, { status: 503 });
  }

  const sendToken = randomUUID();
  let sendAttempted = false;

  try {
    // Reserve the send atomically. "uncertain" is deliberately not retryable.
    const reservation = await withCognitoTransaction(token, async (client, actorId) => {
      const profile = await client.query(
        `SELECT role FROM public.profiles WHERE id = $1`,
        [actorId]
      );
      if (String(profile.rows[0]?.role ?? "").toLowerCase() !== "ceo") {
        return { status: 403, body: { error: "Only the CEO can send promotion letters." } };
      }

      const result = await client.query(
        `SELECT p.*,
                e.id AS employee_record_id,
                e.employee_id AS employee_code,
                e.first_name,
                e.last_name,
                e.email AS employee_email,
                e.salary AS current_salary
         FROM public.employee_promotions p
         JOIN public.employees e ON e.id = p.employee_id
         WHERE p.id = $1
         FOR UPDATE OF p`,
        [id]
      );
      const row = result.rows[0];

      if (!row) return { status: 404, body: { error: "Promotion request not found." } };
      if (row.status !== "approved") {
        return { status: 409, body: { error: "Only approved promotions can receive a letter." } };
      }

      const reserved = await client.query(
        `UPDATE public.employee_promotions
         SET email_send_status = 'sending',
             email_send_token = $2,
             email_send_started_at = now(),
             email_send_error = NULL,
             updated_at = now()
         WHERE id = $1
           AND email_send_status IN ('not_sent', 'failed')
         RETURNING id`,
        [id, sendToken]
      );

      if (!reserved.rows.length) {
        return {
          status: 409,
          body: { error: "A letter has already been sent, is being sent, or needs manual delivery review." },
        };
      }

      let document = null;
      if (row.letter_document_id) {
        const docResult = await client.query(
          `SELECT id, s3_key FROM public.employee_documents
           WHERE id = $1 LIMIT 1`,
          [row.letter_document_id]
        );
        document = docResult.rows[0] ?? null;
      }

      return { status: 200, row, document };
    });

    if (reservation.status !== 200) {
      return NextResponse.json(reservation.body, { status: reservation.status });
    }

    const row = reservation.row;
    let document = reservation.document;

    const employeeName = [row.first_name, row.last_name]
      .filter(Boolean).join(" ").trim();

    if (!row.employee_email || !employeeName) {
      await withCognitoTransaction(token, async (client) => {
        await client.query(
          `UPDATE public.employee_promotions
           SET email_send_status = 'not_sent', email_send_token = NULL,
               email_send_error = 'Employee email or name is missing.',
               updated_at = now()
           WHERE id = $1 AND email_send_token = $2`,
          [id, sendToken]
        );
      });
      return NextResponse.json({ error: "Employee email or name is missing." }, { status: 422 });
    }

    // Generate and store the letter once; reuse the saved S3 object on retries.
    if (!document?.s3_key) {
      const effectiveDate = String(row.effective_date).slice(0, 10);
      const previousAnnualCtc = Number(row.old_monthly_ctc ?? 0) * 12;
      const revisedAnnualCtc = Number(row.new_annual_ctc ?? 0);

      const pdf = await generatePromotionLetterPdf({
        employeeName,
        employeeCode: String(row.employee_code ?? row.employee_record_id),
        previousDesignation: String(row.old_designation ?? "Not specified"),
        newDesignation: String(row.new_designation_name),
        previousAnnualCtc,
        revisedAnnualCtc,
        effectiveDate,
        promotionId: id,
      });

      const key = `promotion-letters/${row.employee_record_id}/${id}.pdf`;
      await uploadToS3({
        key,
        body: pdf,
        contentType: "application/pdf",
        contentLength: pdf.length,
      });

      document = await withCognitoTransaction(token, async (client) => {
        const inserted = await client.query(
          `INSERT INTO public.employee_documents
            (employee_id, document_type, document_name, document_url,
             verification_status, s3_key, original_file_name, source_mime_type,
             source_file_size_bytes, uploaded_at)
           VALUES ($1, 'Promotion Letter', $2, $3,
                   'approved', $4, $2, 'application/pdf', $5, now())
           RETURNING id, s3_key`,
          [
            row.employee_record_id,
            `Promotion Letter - ${employeeName}.pdf`,
            `s3://${key}`,
            key,
            pdf.length,
          ]
        );

        await client.query(
          `UPDATE public.employee_promotions
           SET letter_document_id = $2, updated_at = now()
           WHERE id = $1`,
          [id, inserted.rows[0].id]
        );
        return inserted.rows[0];
      });
    }

    if (!document?.s3_key) throw new Error("Promotion letter could not be stored.");

    const object = await getS3Object(document.s3_key);
    if (!object.Body) throw new Error("Stored promotion letter could not be read.");
    const attachment = Buffer.from(await object.Body.transformToByteArray());

    const effectiveDate = new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    }).format(new Date(`${String(row.effective_date).slice(0, 10)}T00:00:00+05:30`));

    const resend = new Resend(process.env.RESEND_API_KEY);
    sendAttempted = true;

    const { data, error } = await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL,
      to: [row.employee_email],
      subject: "Your Promotion Letter",
      html: `
        <p>Dear ${escapeHtml(employeeName)},</p>
        <p>Congratulations! Your promotion has been approved.</p>
        <p><strong>New designation:</strong> ${escapeHtml(String(row.new_designation_name))}</p>
        <p><strong>Revised annual CTC:</strong> ${Number(row.new_annual_ctc).toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 })}</p>
        <p><strong>Effective date:</strong> ${effectiveDate}</p>
        <p>Please find your official promotion letter attached.</p>
        <p>Regards,<br/>HR Team<br/>Teens Software Solutions LLP</p>
      `,
      attachments: [{
        filename: `Promotion-Letter-${id}.pdf`,
        content: attachment.toString("base64"),
      }],
    });

    if (error) {
      await withCognitoTransaction(token, async (client) => {
        await client.query(
          `UPDATE public.employee_promotions
           SET email_send_status = 'failed', email_send_token = NULL,
               email_send_error = $3, updated_at = now()
           WHERE id = $1 AND email_send_token = $2`,
          [id, sendToken, String(error.message ?? "Email provider rejected the request.").slice(0, 1000)]
        );
      });
      return NextResponse.json({ error: "Email provider could not send the promotion letter." }, { status: 502 });
    }

    // Provider accepted the email. If this database update fails, mark it
    // uncertain so the same letter is not accidentally sent twice.
    try {
      await withCognitoTransaction(token, async (client) => {
        const updated = await client.query(
          `UPDATE public.employee_promotions
           SET email_send_status = 'sent', email_sent_at = now(),
               email_provider_message_id = $3,
               email_send_token = NULL, email_send_error = NULL,
               updated_at = now()
           WHERE id = $1 AND email_send_token = $2
           RETURNING id`,
          [id, sendToken, data?.id ?? null]
        );
        if (!updated.rows.length) throw new Error("Email accepted but send reservation could not be finalized.");
      });
    } catch (finalizeError) {
      await markUncertain(token, id, sendToken, "Email accepted by provider; database finalization failed.");
      console.error("[Promotion Letter] Finalization failed:", finalizeError);
      return NextResponse.json({
        success: false,
        delivery_status: "uncertain",
        message: "The email provider accepted the letter, but delivery status needs manual verification. Do not resend yet.",
      }, { status: 202 });
    }

    return NextResponse.json({
      success: true,
      message: "Promotion letter sent successfully.",
      promotion_id: id,
      email_status: "sent",
      provider_message_id: data?.id ?? null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    try {
      if (sendAttempted) {
        await markUncertain(token, id, sendToken, message);
      } else {
        await withCognitoTransaction(token, async (client) => {
          await client.query(
            `UPDATE public.employee_promotions
             SET email_send_status = 'failed', email_send_token = NULL,
                 email_send_error = $3, updated_at = now()
             WHERE id = $1 AND email_send_token = $2`,
            [id, sendToken, message.slice(0, 1000)]
          );
        });
      }
    } catch (stateError) {
      console.error("[Promotion Letter] Could not update send state:", stateError);
    }

    console.error("[Promotion Letter]", message);
    return NextResponse.json({ error: "Failed to generate or send promotion letter." }, { status: 500 });
  }
}

async function markUncertain(
  token: string,
  promotionId: string,
  sendToken: string,
  reason: string
) {
  await withCognitoTransaction(token, async (client) => {
    await client.query(
      `UPDATE public.employee_promotions
       SET email_send_status = 'uncertain',
           email_send_error = $3,
           updated_at = now()
       WHERE id = $1 AND email_send_token = $2`,
      [promotionId, sendToken, reason.slice(0, 1000)]
    );
  });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}
