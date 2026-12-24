import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type DbResult = {
  status?: number;
  body?: Record<string, unknown>;
};

async function getAccessToken(request: NextRequest) {
  const token = request.cookies.get("hrms_access_token")?.value;
  if (!token || !(await verifyCognitoAccessToken(token))) return null;
  return token;
}

async function getCalendar(accessToken: string, calendarId: string) {
  return withCognitoTransaction(accessToken, async (client) => {
    const query = await client.query<{ result: DbResult }>(
      "SELECT public.get_holiday_calendar_document_data($1::uuid) AS result",
      [calendarId]
    );
    return query.rows[0]?.result ?? null;
  });
}

function respond(result: DbResult | null | undefined) {
  const status =
    typeof result?.status === "number" &&
    result.status >= 100 && result.status <= 599
      ? result.status
      : 500;
  return NextResponse.json(
    result?.body ?? { error: "Holiday calendar operation failed." },
    { status }
  );
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

import { getS3Object } from "@/lib/s3";

const MAX_FILE_SIZE = 5 * 1024 * 1024;

function getContentType(fileName: string) {
  switch (fileName.split(".").pop()?.toLowerCase()) {
    case "pdf": return "application/pdf";
    case "jpg":
    case "jpeg": return "image/jpeg";
    case "png": return "image/png";
    default: return null;
  }
}

export async function GET(request: NextRequest) {
  try {
    const accessToken = await getAccessToken(request);
    if (!accessToken) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const calendarId = request.nextUrl.searchParams.get("calendar_id");
    const disposition =
      request.nextUrl.searchParams.get("disposition") === "attachment"
        ? "attachment"
        : "inline";

    if (!calendarId || !UUID_PATTERN.test(calendarId)) {
      return NextResponse.json({ error: "A valid calendar ID is required." }, { status: 400 });
    }

    const result = await getCalendar(accessToken, calendarId);
    if (!result || result.status !== 200) return respond(result);

    const calendar = result.body ?? {};
    if (typeof calendar.document_file_name !== "string" || !calendar.document_file_name) {
      return NextResponse.json({ error: "No document is available for this calendar." }, { status: 404 });
    }
    if (typeof calendar.document_s3_key !== "string" || !calendar.document_s3_key) {
      return NextResponse.json(
        { error: "This document has not yet been migrated to AWS S3." },
        { status: 404 }
      );
    }

    const contentType = getContentType(calendar.document_file_name);
    if (!contentType) {
      return NextResponse.json({ error: "Unsupported document type." }, { status: 415 });
    }

    const s3Object = await getS3Object(calendar.document_s3_key);
    if (!s3Object.Body) throw new Error("S3 returned an empty document.");

    const fileBytes = await s3Object.Body.transformToByteArray();
    if (fileBytes.byteLength > MAX_FILE_SIZE) {
      return NextResponse.json({ error: "The document exceeds the 5 MB limit." }, { status: 413 });
    }

    const safeFileName = calendar.document_file_name.replace(/[\r\n"]/g, "_");
    const responseBody = new ArrayBuffer(fileBytes.byteLength);
    new Uint8Array(responseBody).set(fileBytes);

    return new NextResponse(responseBody, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(safeFileName)}`,
        "Content-Length": String(fileBytes.byteLength),
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Holiday document retrieval error:", error);
    return NextResponse.json({ error: "Could not open the holiday document." }, { status: 500 });
  }
}
