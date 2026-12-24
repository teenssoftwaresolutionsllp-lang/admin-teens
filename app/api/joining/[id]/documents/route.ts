import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { uploadToS3, deleteS3Object } from "@/lib/s3";
import { withCognitoTransaction } from "@/lib/cognito-identity";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const ALLOWED_EXTENSIONS = [".pdf", ".doc", ".docx"];

const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  let uploadedS3Key: string | null = null;

  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken) {
      return errorResponse("Unauthorized", 401);
    }

    const { id: candidateId } = await context.params;

    if (!UUID_REGEX.test(candidateId)) {
      return errorResponse("Invalid candidate ID.", 400);
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const documentType = formData.get("document_type");

    if (!(file instanceof File)) {
      return errorResponse("Document file is required.", 400);
    }

    if (
      documentType !== "resume" &&
      documentType !== "experience_document"
    ) {
      return errorResponse("Invalid document type.", 400);
    }

    if (file.size <= 0 || file.size > MAX_FILE_SIZE) {
      return errorResponse("File must be between 1 byte and 10 MB.", 400);
    }

    const originalName = file.name || "document";
    const extension = originalName
      .slice(originalName.lastIndexOf("."))
      .toLowerCase();

    if (
      !ALLOWED_EXTENSIONS.includes(extension) ||
      !ALLOWED_MIME_TYPES.includes(file.type)
    ) {
      return errorResponse("Only PDF, DOC and DOCX files are allowed.", 400);
    }

    const safeFileName = originalName
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .slice(-150);

    const key =
      `joining-candidate-documents/${candidateId}/` +
      `${documentType}-${randomUUID()}-${safeFileName}`;

    const buffer = Buffer.from(await file.arrayBuffer());

    await uploadToS3({
      key,
      body: buffer,
      contentType: file.type,
      contentLength: buffer.length,
    });

    uploadedS3Key = key;

    const document = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const result = await client.query(
          `SELECT public.create_joining_candidate_document(
             $1::uuid,
             $2::text,
             $3::text,
             $4::text,
             $5::text
           ) AS document`,
          [candidateId, documentType, key, safeFileName, file.type]
        );

        return result.rows[0]?.document;
      }
    );

    if (!document) {
      throw new Error("Document database insertion returned no record.");
    }

    uploadedS3Key = null;

    return NextResponse.json(
      {
        message: "Document uploaded successfully.",
        document,
      },
      { status: 201 }
    );
  } catch (error) {
    const dbError = error as {
      code?: string;
      message?: string;
    };

    if (uploadedS3Key) {
      try {
        await deleteS3Object(uploadedS3Key);
      } catch {
        console.error("Joining document S3 cleanup failed.");
      }
    }

    if (dbError.code === "42501") {
      return errorResponse("You are not authorized to upload this document.", 403);
    }

    if (dbError.code === "P0002") {
      return errorResponse("Joining candidate not found.", 404);
    }

    if (dbError.code === "22023") {
      return errorResponse("Invalid document details.", 400);
    }

    console.error("Joining document upload failed:", dbError.message);
    return errorResponse("Unable to upload joining document.", 500);
  }
}
