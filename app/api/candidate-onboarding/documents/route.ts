import { NextRequest, NextResponse } from "next/server";
import {
  createHash,
  randomUUID,
} from "node:crypto";
import {
  uploadToS3,
  deleteS3Object,
} from "@/lib/s3";

import { getCandidatePool } from "@/lib/candidate-db";
import {
  ONBOARDING_SESSION_COOKIE,
  verifyOnboardingSession,
} from "@/lib/joining-onboarding-session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const DOCUMENT_TYPES = [
  "aadhaar_card",
  "pan_card",
  "driving_license",
  "passport_photo",
  "passport",
  "address_proof",
  "education_10th",
  "education_12th",
  "education_diploma",
  "education_graduation",
  "education_post_graduation",
  "education_other",
  "experience_document",
  "relieving_letter",
  "previous_joining_letter",
  "payslip_1",
  "payslip_2",
  "payslip_3",
  "payslip_4",
  "payslip_5",
  "payslip_6",
  "salary_hike_letter",
  "appraisal_letter",
  "bank_account_proof",
] as const;

type DocumentType = (typeof DOCUMENT_TYPES)[number];

const EMPLOYMENT_DOCUMENT_TYPES = [
  "experience_document",
  "relieving_letter",
  "previous_joining_letter",
  "payslip_1",
  "payslip_2",
  "payslip_3",
  "payslip_4",
  "payslip_5",
  "payslip_6",
  "salary_hike_letter",
  "appraisal_letter",
] as const;

type EmploymentDocumentType =
  (typeof EMPLOYMENT_DOCUMENT_TYPES)[number];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(message: string, status = 400) {
  return NextResponse.json(
    { success: false, error: message },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

function safeFileName(name: string) {
  const cleaned = name
    .normalize("NFKC")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 180);

  return cleaned || "document";
}

function detectMimeType(buffer: Buffer): string | null {
  if (
    buffer.length >= 5 &&
    buffer.subarray(0, 5).toString("ascii") === "%PDF-"
  ) {
    return "application/pdf";
  }

  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "image/jpeg";
  }

  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([
        0x89, 0x50, 0x4e, 0x47,
        0x0d, 0x0a, 0x1a, 0x0a,
      ])
    )
  ) {
    return "image/png";
  }

  return null;
}

async function uploadCandidateDocumentToS3(
  buffer: Buffer,
  key: string,
  mimeType: string
) {
  await uploadToS3({
    key,
    body: buffer,
    contentType: mimeType,
    contentLength: buffer.length,
  });

  return { key };
}

async function deleteCandidateDocumentFromS3(key: string) {
  try {
    await deleteS3Object(key);
  } catch (error) {
    console.error(
      "[Candidate Onboarding] S3 cleanup failed:",
      error
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    // 1. Verify the signed candidate session.
    const cookieValue = request.cookies.get(
      ONBOARDING_SESSION_COOKIE
    )?.value;

    const session = verifyOnboardingSession(cookieValue);

    if (!session) {
      return fail(
        "Your onboarding session has expired. Please reopen your link.",
        401
      );
    }

    // 2. Validate the token, candidate eligibility, submission ancestry,
    // and document metadata through the restricted candidate context function.
    const candidatePool = getCandidatePool();

    const contextResult = await candidatePool.query(
      `SELECT public.get_candidate_onboarding_document_context(
         $1::uuid,
         $2::uuid,
         $3::uuid,
         $4::timestamptz,
         $5::boolean
       ) AS context`,
      [
        session.candidateId,
        session.submissionId,
        session.tokenId,
        session.expiresAt,
        true,
      ]
    );

    const context = contextResult.rows[0]?.context;

    // 3. Preserve invalid or expired onboarding-link behavior.
    if (
      !context?.token ||
      context.token.submission_id !== session.submissionId
    ) {
      return fail("Your onboarding link is no longer valid.", 401);
    }

    // 4. Preserve the existing candidate editability checks.
    const candidate = context.candidate;

    console.log("[Onboarding Documents] GET authorization diagnostic:", {
      candidateFound: Boolean(candidate),
      candidateIdMatches: candidate?.id === session.candidateId,
      status: candidate?.status,
      reopened: Boolean(candidate?.onboarding_verification_reopened_at),
      onboardingStatus: candidate?.onboarding_status,
      activeSubmissionMatches:
        candidate?.onboarding_submission_id === session.submissionId,
      conversionStatus: candidate?.conversion_status,
      hasEmployeeRecord: Boolean(candidate?.employee_record_id),
      sessionSubmissionId: session.submissionId,
    });

    if (
      !candidate ||
      !(
        candidate.status === "offer_accepted" ||
        (
          candidate.status === "joining_letter_sent" &&
          Boolean(candidate.onboarding_verification_reopened_at)
        )
      ) ||
      !["in_progress", "submitted"].includes(candidate.onboarding_status) ||
      candidate.onboarding_submission_id !== session.submissionId ||
      candidate.conversion_status === "processing" ||
      candidate.conversion_status === "completed" ||
      candidate.employee_record_id
    ) {
      return fail("Your onboarding form is no longer editable.", 403);
    }

    // 5. The database function returns only the active submission's
    // ancestry and its documents.
    const submissions = Array.isArray(context.submissions)
      ? context.submissions
      : [];

    const submissionIds = submissions.map(
      (submission: { id: string }) => submission.id
    );

    if (!submissionIds.includes(session.submissionId)) {
      return fail("Your onboarding submission could not be found.", 404);
    }

    const documents = Array.isArray(context.documents)
      ? context.documents
      : [];

    // 6. Return safe document metadata only.
    return NextResponse.json(
      {
        success: true,
        documents,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, private",
          Pragma: "no-cache",
        },
      }
    );
  } catch (error) {
    console.error(
      "[Candidate Onboarding] Document-list request failed:",
      error
    );

    return fail("Unable to load your uploaded documents.", 500);
  }
}

export async function POST(request: NextRequest) {
  let uploadedKey: string | null = null;

  try {
    // 1. Verify the signed candidate session.
    const cookieValue = request.cookies.get(
      ONBOARDING_SESSION_COOKIE
    )?.value;

    const session = verifyOnboardingSession(cookieValue);

    if (!session) {
      return fail(
        "Your onboarding session has expired. Please reopen your link.",
        401
      );
    }

    // 2. Read multipart form data.
    const formData = await request.formData();

    const file = formData.get("file");
    const documentTypeValue = formData.get("documentType");
    const employmentRecordIdValue = formData.get("employmentRecordId");

    if (!(file instanceof File)) {
      return fail("Please select a document to upload.");
    }

    if (
      typeof documentTypeValue !== "string" ||
      !DOCUMENT_TYPES.includes(documentTypeValue as DocumentType)
    ) {
      return fail("Invalid document type.");
    }

    const documentType = documentTypeValue as DocumentType;

    // 3. Validate employer association for experience documents.
    const isEmploymentDocument =
      EMPLOYMENT_DOCUMENT_TYPES.includes(
        documentType as EmploymentDocumentType
      );

    const employmentRecordId =
      typeof employmentRecordIdValue === "string"
        ? employmentRecordIdValue.trim()
        : "";

    if (
      isEmploymentDocument &&
      !UUID_REGEX.test(employmentRecordId)
    ) {
      return fail(
        "Please select a valid previous employment record."
      );
    }

    if (!isEmploymentDocument && employmentRecordId) {
      return fail(
        "An employment record is not allowed for this document."
      );
    }

    if (file.size < 1 || file.size > MAX_FILE_SIZE) {
      return fail(
        "Each document must be between 1 byte and 10 MB."
      );
    }

    // 4. Validate the file using its actual signature.
    const buffer = Buffer.from(await file.arrayBuffer());

    if (buffer.length !== file.size) {
      return fail(
        "The uploaded file could not be read correctly."
      );
    }

    const mimeType = detectMimeType(buffer);

    if (!mimeType) {
      return fail(
        "Only valid PDF, JPEG and PNG documents are allowed."
      );
    }

    const hash = createHash("sha256")
      .update(buffer)
      .digest("hex");


    // 5. Revalidate the token and candidate through the restricted context function.
    const candidatePool = getCandidatePool();

    const contextResult = await candidatePool.query(
      `SELECT public.get_candidate_onboarding_document_context(
         $1::uuid,
         $2::uuid,
         $3::uuid,
         $4::timestamptz,
         $5::boolean
       ) AS context`,
      [
        session.candidateId,
        session.submissionId,
        session.tokenId,
        session.expiresAt,
        false,
      ]
    );

    const context = contextResult.rows[0]?.context;

    if (
      !context?.token ||
      context.token.submission_id !== session.submissionId
    ) {
      return fail(
        "Your onboarding link is no longer valid.",
        401
      );
    }

    const candidate = context.candidate;

    if (
      !candidate ||
      !(
        candidate.status === "offer_accepted" ||
        (
          candidate.status === "joining_letter_sent" &&
          Boolean(candidate.onboarding_verification_reopened_at)
        )
      ) ||
      candidate.onboarding_status !== "in_progress" ||
      candidate.onboarding_submission_id !== session.submissionId ||
      candidate.conversion_status === "processing" ||
      candidate.conversion_status === "completed" ||
      candidate.employee_record_id
    ) {
      return fail(
        "Your onboarding form is no longer editable.",
        403
      );
    }

     // 6. Generate a private S3 storage path.
        const safeName = safeFileName(file.name);
        const uniqueId = randomUUID();

        const storagePath =
          `teens-hr/candidate-onboarding/` +
          `${session.candidateId}/${session.submissionId}/` +
          `${
            employmentRecordId
              ? `${employmentRecordId}/`
              : ""
          }${documentType}-${uniqueId}-${safeName}`;

    // 7. Upload the document to private S3.
        await uploadCandidateDocumentToS3(
         buffer,
          storagePath,
          mimeType
        );

uploadedKey = storagePath;


    // 8. Atomically register metadata and assign version number.
    let registered: any = null;
    let registerError: unknown = null;

    try {
      const registrationResult = await candidatePool.query(
        `SELECT public.register_candidate_onboarding_document(
           $1::uuid,
           $2::uuid,
           $3::uuid,
           $4::text,
           $5::text,
           $6::text,
           $7::text,
           $8::bigint,
           $9::text,
           $10::uuid
         ) AS registered`,
        [
          session.candidateId,
          session.submissionId,
          session.tokenId,
          documentType,
          safeName,
          storagePath,
          mimeType,
          file.size,
          hash,
          employmentRecordId || null,
        ]
      );

      registered = registrationResult.rows[0]?.registered ?? null;
    } catch (error) {
      registerError = error;
    }

    if (registerError || !registered) {
      console.error(
        "[Candidate Onboarding] Document registration failed:",
        registerError
      );

      await deleteCandidateDocumentFromS3(uploadedKey);
      uploadedKey = null;

      return fail(
        "The document could not be saved. Please try uploading it again.",
        500
      );
    }

    // 9. Return metadata only.
    // // Never return S3 URLs or private storage paths.
    return NextResponse.json(
      {
        success: true,
        message: "Document uploaded successfully.",
        document: {
          id: registered.id,
          documentType: registered.document_type,
          employmentRecordId: registered.employment_record_id,
          version: registered.version,
          verificationStatus: registered.verification_status,
          uploadedAt: registered.uploaded_at,
        },
      },
      {
        status: 201,
        headers: {
          "Cache-Control": "no-store, private",
          Pragma: "no-cache",
        },
      }
    );
  } catch (error) {
    console.error(
      "[Candidate Onboarding] Document upload failed:",
      error
    );

    if (uploadedKey) {
  await deleteCandidateDocumentFromS3(uploadedKey);
}

    return fail(
      "Unable to upload the document. Please try again.",
      500
    );
  }
}