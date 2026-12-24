import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { getS3Object } from "@/lib/s3";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DocumentData = {
  storage_path: string | null;
  original_file_name: string | null;
  mime_type: string | null;
};

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ documentId: string }> }
) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { documentId } = await context.params;

    if (!UUID_PATTERN.test(documentId)) {
      return NextResponse.json(
        { error: "Invalid document ID" },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const query = await client.query<{ document: DocumentData | null }>(
          `SELECT public.get_candidate_onboarding_document_read_data($1::uuid)
                    AS document`,
          [documentId]
        );
        return query.rows[0]?.document ?? null;
      }
    );

    if (!result?.storage_path) {
      return NextResponse.json(
        { error: "Document not found" },
        { status: 404 }
      );
    }

    const allowedMimeTypes = new Set([
      "application/pdf",
      "image/jpeg",
      "image/png",
    ]);

    if (!result.mime_type || !allowedMimeTypes.has(result.mime_type)) {
      return NextResponse.json(
        { error: "Unsupported document format" },
        { status: 400 }
      );
    }

    const s3Object = await getS3Object(result.storage_path);

    if (!s3Object.Body) {
      return NextResponse.json(
        { error: "Unable to retrieve document" },
        { status: 502 }
      );
    }

    const fileBytes = await s3Object.Body.transformToByteArray();
    const responseBody = new ArrayBuffer(fileBytes.byteLength);
    new Uint8Array(responseBody).set(fileBytes);

    const fileName = (result.original_file_name || "onboarding-document")
      .replace(/["\r\n]/g, "_");

    return new Response(responseBody, {
      status: 200,
      headers: {
        "Content-Type": result.mime_type,
        "Content-Disposition": `inline; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const code = (error as { code?: string })?.code;

    if (code === "42501") {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }

    if (
      error instanceof Error &&
      error.message.toLowerCase().includes("unauthorized")
    ) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    console.error("[Onboarding Document] Retrieval failed:", error);

    return NextResponse.json(
      { error: "Failed to retrieve onboarding document" },
      { status: 500 }
    );
  }
}
