import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { pool } from "@/lib/db";
import { getS3Object } from "@/lib/s3";
import {
  ONBOARDING_SESSION_COOKIE,
  verifyOnboardingSession,
} from "@/lib/joining-onboarding-session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function unauthorized() {
  return NextResponse.json(
    {
      error:
        "Your onboarding session is invalid or expired. Please reopen your onboarding link.",
    },
    {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

export async function GET() {
  try {
    const cookieStore = await cookies();
    const sessionValue = cookieStore.get(
      ONBOARDING_SESSION_COOKIE
    )?.value;
    const session = verifyOnboardingSession(sessionValue);

    if (!session) {
      return unauthorized();
    }

    // Revalidate the original onboarding token.
    const tokenResult = await pool.query(
      `
        SELECT id, candidate_id, expires_at
        FROM public.joining_onboarding_tokens
        WHERE id = $1
          AND candidate_id = $2
          AND used_at IS NULL
          AND revoked_at IS NULL
          AND expires_at > $3
        LIMIT 1
      `,
      [session.tokenId, session.candidateId, new Date()]
    );

    if (!tokenResult.rows[0]) {
      return unauthorized();
    }

    // Verify the candidate and current onboarding submission.
    const candidateResult = await pool.query(
      `
        SELECT
          id,
          status,
          onboarding_status,
          onboarding_submission_id,
          conversion_status,
          employee_record_id,
          accepted_offer_document_id
        FROM public.joining_candidates
        WHERE id = $1
        LIMIT 1
      `,
      [session.candidateId]
    );

    const candidate = candidateResult.rows[0] ?? null;

    if (
      !candidate ||
      candidate.status !== "offer_accepted" ||
      !["in_progress", "submitted"].includes(
        candidate.onboarding_status
      ) ||
      candidate.onboarding_submission_id !== session.submissionId ||
      candidate.conversion_status === "processing" ||
      candidate.conversion_status === "completed" ||
      candidate.employee_record_id ||
      !candidate.accepted_offer_document_id
    ) {
      return unauthorized();
    }

    // Verify the exact current submission.
    const submissionResult = await pool.query(
      `
        SELECT id, candidate_id, status
        FROM public.joining_onboarding_submissions
        WHERE id = $1
          AND candidate_id = $2
        LIMIT 1
      `,
      [session.submissionId, session.candidateId]
    );

    const submission = submissionResult.rows[0] ?? null;

    if (
      !submission ||
      !["draft", "submitted"].includes(submission.status)
    ) {
      return unauthorized();
    }

    // Retrieve only the original offer accepted by this candidate.
    const offerResult = await pool.query(
      `
        SELECT
          id,
          candidate_id,
          document_type,
          storage_path,
          version,
          file_name,
          mime_type,
          sent_at
        FROM public.joining_documents
        WHERE id = $1
          AND candidate_id = $2
        LIMIT 1
      `,
      [candidate.accepted_offer_document_id, candidate.id]
    );

    const offer = offerResult.rows[0] ?? null;

    if (
      !offer ||
      offer.document_type !== "offer_letter" ||
      !offer.sent_at ||
      !offer.storage_path
    ) {
      return NextResponse.json(
        {
          error:
            "The original accepted offer document is unavailable.",
        },
        { status: 404 }
      );
    }

    // Only the original PDF is allowed through this endpoint.
    const fileName =
      typeof offer.file_name === "string" && offer.file_name.trim()
        ? offer.file_name
        : `accepted-offer-${candidate.id}-v${offer.version}.pdf`;

    const extension =
      fileName.split(".").pop()?.toLowerCase() || "";

    if (extension !== "pdf") {
      return NextResponse.json(
        { error: "The accepted offer is not available as a PDF." },
        { status: 415 }
      );
    }

    if (
      offer.mime_type &&
      offer.mime_type !== "application/pdf"
    ) {
      return NextResponse.json(
        {
          error:
            "The accepted offer has an unsupported file format.",
        },
        { status: 415 }
      );
    }

    // Retrieve the original PDF from private S3.
    const s3Response = await getS3Object(offer.storage_path);

    if (!s3Response.Body) {
      console.error(
        "[Accepted Offer] S3 download returned an empty body:",
        {
          candidateId: candidate.id,
          documentId: offer.id,
        }
      );

      return NextResponse.json(
        { error: "Unable to retrieve the original offer PDF." },
        { status: 502 }
      );
    }

    const fileBuffer = await s3Response.Body.transformToByteArray();
    const fileBody = new Uint8Array(fileBuffer);
    const safeFileName = fileName.replace(/["\r\n]/g, "_");

    return new Response(fileBody, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          `inline; filename="${safeFileName}"; filename*=UTF-8''${encodeURIComponent(safeFileName)}`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error(
      "[Accepted Offer] Retrieval failed:",
      error
    );

    return NextResponse.json(
      { error: "Failed to retrieve the accepted offer." },
      { status: 500 }
    );
  }
}
