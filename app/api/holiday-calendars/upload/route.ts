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

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { uploadToS3, deleteS3Object } from "@/lib/s3";

export const maxDuration = 60;
const MAX_FILE_SIZE = 5 * 1024 * 1024;

export async function POST(request: NextRequest) {
  let uploadedS3Key: string | null = null;

  try {
    const accessToken = await getAccessToken(request);
    if (!accessToken) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const formData = await request.formData();
    const calendarId = String(formData.get("calendar_id") || "").trim();
    const file = formData.get("file");

    if (!UUID_PATTERN.test(calendarId)) {
      return NextResponse.json({ error: "A valid calendar ID is required." }, { status: 400 });
    }
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Please select a document." }, { status: 400 });
    }
    if (file.size === 0 || file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: "File must be between 1 byte and 5 MB." }, { status: 400 });
    }

    const extension = file.name.split(".").pop()?.toLowerCase();
    const isPdf = file.type === "application/pdf" || extension === "pdf";
    const isJpeg = file.type === "image/jpeg" || extension === "jpg" || extension === "jpeg";
    const isPng = file.type === "image/png" || extension === "png";

    if (!isPdf && !isJpeg && !isPng) {
      return NextResponse.json({ error: "Only PDF, JPG, and PNG files are allowed." }, { status: 400 });
    }

    const existing = await getCalendar(accessToken, calendarId);
    if (!existing || existing.status !== 200) return respond(existing);
    if (existing.body?.document_status === "imported") {
      return NextResponse.json(
        { error: "This calendar has already been imported. Its document cannot be replaced." },
        { status: 409 }
      );
    }

    const contentType = isPdf ? "application/pdf" : isJpeg ? "image/jpeg" : "image/png";
    const fileBuffer = Buffer.from(await file.arrayBuffer());
    const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const s3Key = `holiday-calendars/${calendarId}/${randomUUID()}-${safeFileName}`;

    uploadedS3Key = s3Key;
    const uploadResult = await uploadToS3({
      key: s3Key,
      body: fileBuffer,
      contentType,
      contentLength: fileBuffer.length,
    });

    const saved = await withCognitoTransaction(accessToken, async (client) => {
      const query = await client.query<{ result: DbResult }>(
        "SELECT public.save_holiday_calendar_document_data($1::uuid, $2::text, $3::text) AS result",
        [calendarId, uploadResult.key, file.name]
      );
      return query.rows[0]?.result ?? null;
    });

    if (!saved || saved.status !== 200) {
      await deleteS3Object(uploadResult.key).catch((error) => {
        console.error("Holiday calendar S3 cleanup error:", error);
      });
      uploadedS3Key = null;
      return respond(saved);
    }

    uploadedS3Key = null;
    revalidatePath("/dashboard/projects");
    return respond(saved);
  } catch (error) {
    if (uploadedS3Key) {
      await deleteS3Object(uploadedS3Key).catch((cleanupError) => {
        console.error("Holiday calendar S3 cleanup error:", cleanupError);
      });
    }
    console.error("Holiday document upload error:", error);
    return NextResponse.json({ error: "Failed to upload holiday document." }, { status: 500 });
  }
}
