import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { getS3Object } from "@/lib/s3";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MIME_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

type DocumentData = {
  storage_path: string | null;
  file_name: string | null;
  mime_type: string | null;
};

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

function isSafeStoragePath(value: string): boolean {
  return (
    value.length <= 1024 &&
    !value.startsWith("/") &&
    !value.includes("\\") &&
    !value.includes("..") &&
    !value.includes("?") &&
    !value.includes("#") &&
    !value.includes("://") &&
    !value.split("/").some((part) => !part || part === "." || part === "..")
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return errorResponse("Unauthorized", 401);
    }

    const { id } = await params;

    if (!UUID_PATTERN.test(id)) {
      return errorResponse("Invalid document ID", 400);
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const query = await client.query<{ data: DocumentData | null }>(
          `SELECT public.get_employee_document_view_data($1::uuid) AS data`,
          [id]
        );
        return query.rows[0]?.data ?? null;
      }
    );

    if (!result?.storage_path) {
      return errorResponse("Document file not found", 404);
    }

    if (!isSafeStoragePath(result.storage_path)) {
      return errorResponse("Invalid document storage path", 400);
    }

    const fileName = (result.file_name || "employee-document")
      .replace(/[\\/\r\n"]/g, "_")
      .slice(0, 180);

    const extension = fileName.includes(".")
      ? fileName.slice(fileName.lastIndexOf(".")).toLowerCase()
      : "";

    if (!extension || !MIME_TYPES[extension]) {
      return errorResponse("Unsupported document format", 400);
    }

    let s3Object;

    try {
      s3Object = await getS3Object(result.storage_path);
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
        return errorResponse("Document file not found in S3", 404);
      }

      throw error;
    }

    if (!s3Object.Body) {
      return errorResponse("Document file is empty in S3", 404);
    }

    const fileBytes = await s3Object.Body.transformToByteArray();
    const responseBody = new ArrayBuffer(fileBytes.byteLength);
    new Uint8Array(responseBody).set(fileBytes);

    const contentType =
      result.mime_type && Object.values(MIME_TYPES).includes(result.mime_type)
        ? result.mime_type
        : MIME_TYPES[extension];

    const inline =
      contentType === "application/pdf" || contentType.startsWith("image/");

    const asciiFileName = fileName
      .replace(/[^\x20-\x7E]/g, "_")
      .replace(/["\\\\]/g, "_");
    const encodedFileName = encodeURIComponent(fileName).replace(
      /['()*]/g,
      (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
    );

    return new Response(responseBody, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition":
          `${inline ? "inline" : "attachment"}; filename="${asciiFileName}"; filename*=UTF-8''${encodedFileName}`,
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const dbError = error as { code?: string; message?: string };

    console.error("[Employee Document View] Failed:", {
      code: dbError.code,
      message: dbError.message,
    });

    if (dbError.message?.toLowerCase().startsWith("unauthorized")) {
      return errorResponse("Unauthorized", 401);
    }

    if (dbError.code === "42501") {
      return errorResponse("Access denied", 403);
    }

    return errorResponse("Failed to view document", 500);
  }
}
