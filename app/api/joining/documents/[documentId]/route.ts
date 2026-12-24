import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { getS3Object } from "@/lib/s3";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const allowedDocuments = [
  "offer_letter",
  "joining_letter",
  "resume",
  "experience_document",
];

const allowedExtensions = ["pdf", "doc", "docx"];

type DocumentRecord = {
  id: string;
  candidate_id: string;
  document_type: string;
  storage_path: string | null;
  version: number;
  file_name: string | null;
  mime_type: string | null;
};

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ documentId: string }> }
) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { documentId } = await context.params;
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!uuidPattern.test(documentId)) {
      return NextResponse.json(
        { error: "Invalid document ID." },
        { status: 400 }
      );
    }

    const record = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const result = await client.query<{ result: DocumentRecord | null }>(
          `SELECT public.get_joining_document_read_data($1::uuid) AS result`,
          [documentId]
        );

        return result.rows[0]?.result ?? null;
      }
    );

    if (!record) {
      return NextResponse.json(
        { error: "Joining document not found." },
        { status: 404 }
      );
    }

    if (!allowedDocuments.includes(record.document_type)) {
      return NextResponse.json(
        { error: "Unsupported document type." },
        { status: 400 }
      );
    }

    if (!record.storage_path) {
      return NextResponse.json(
        { error: "Document file is not available." },
        { status: 404 }
      );
    }

    const defaultNames: Record<string, string> = {
      offer_letter: `offer-${record.candidate_id}-v${record.version}.pdf`,
      joining_letter: `joining-letter-${record.candidate_id}-v${record.version}.pdf`,
      resume: "Resume.pdf",
      experience_document: "Experience-Document.pdf",
    };

    const fileName =
      record.file_name || defaultNames[record.document_type] || "document.pdf";
    const extension = fileName.split(".").pop()?.toLowerCase() || "pdf";

    if (!allowedExtensions.includes(extension)) {
      return NextResponse.json(
        { error: "Unsupported document format." },
        { status: 400 }
      );
    }

    const mimeTypes: Record<string, string> = {
      pdf: "application/pdf",
      doc: "application/msword",
      docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };

    const contentType = record.mime_type || mimeTypes[extension];

    let s3Object;

    try {
      s3Object = await getS3Object(record.storage_path);
    } catch (error) {
      const s3Error = error as {
        name?: string;
        $metadata?: { httpStatusCode?: number };
      };

      if (
        s3Error.name === "NoSuchKey" ||
        s3Error.name === "NotFound" ||
        s3Error.$metadata?.httpStatusCode === 404
      ) {
        return NextResponse.json(
          { error: "Document file is not available in AWS S3." },
          { status: 404 }
        );
      }

      throw error;
    }

    if (!s3Object.Body) {
      return NextResponse.json(
        { error: "Document file is empty in AWS S3." },
        { status: 404 }
      );
    }

    const fileBytes = await s3Object.Body.transformToByteArray();
    const responseBody = new ArrayBuffer(fileBytes.byteLength);
    new Uint8Array(responseBody).set(fileBytes);

    const safeFileName = fileName.replace(/["\r\n]/g, "_");
    const encodedFileName = encodeURIComponent(safeFileName);
    const disposition = extension === "pdf" ? "inline" : "attachment";

    return new Response(responseBody, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition":
          `${disposition}; filename="${safeFileName}"; filename*=UTF-8''${encodedFileName}`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const dbError = error as { code?: string };

    if (dbError.code === "42501") {
      return NextResponse.json(
        { error: "HR or CEO access required." },
        { status: 403 }
      );
    }

    console.error("[Joining Document] Retrieval failed:", error);

    return NextResponse.json(
      { error: "Failed to retrieve the joining document." },
      { status: 500 }
    );
  }
}
