import { NextRequest, NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import { getS3Object } from "@/lib/s3";

export const runtime = "nodejs";

const MAX_FILE_SIZE = 5 * 1024 * 1024;

function getContentType(fileName: string) {
  const extension = fileName.split(".").pop()?.toLowerCase();

  switch (extension) {
    case "pdf":
      return "application/pdf";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    default:
      return null;
  }
}

export async function GET(request: NextRequest) {
  try {
    // 1. Authenticate user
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

    // 2. Verify HR / CEO
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id, role")
      .eq("id", user.id)
      .maybeSingle();

    const role = String(profile?.role || "").toLowerCase();

    if (
      profileError ||
      !profile ||
      (role !== "hr" && role !== "ceo")
    ) {
      return NextResponse.json(
        { error: "Only HR and CEO can access holiday documents." },
        { status: 403 }
      );
    }

    // 3. Validate request
    const calendarId = request.nextUrl.searchParams.get("calendar_id");
    const disposition =
      request.nextUrl.searchParams.get("disposition") === "attachment"
        ? "attachment"
        : "inline";

    if (!calendarId) {
      return NextResponse.json(
        { error: "Calendar ID is required." },
        { status: 400 }
      );
    }

    // 4. Get document metadata from database
    const admin = await createAdminClient();

    const { data: calendar, error: calendarError } = await admin
      .from("holiday_calendars")
      .select("id, document_s3_key, document_public_id, document_file_name")
      .eq("id", calendarId)
      .maybeSingle();

      if (calendarError) {
      return NextResponse.json(
        { error: "Could not retrieve holiday calendar." },
        { status: 500 }
      );
    }

    if (!calendar) {
      return NextResponse.json(
        { error: "Holiday calendar not found." },
        { status: 404 }
      );
    }

      if (!calendar.document_file_name) {
      return NextResponse.json(
        { error: "No document is available for this calendar." },
        { status: 404 }
      );
    }

    if (!calendar.document_s3_key) {
      return NextResponse.json(
        {
          error: "This document has not yet been migrated to AWS S3.",
        },
        { status: 404 }
      );
    }

    const contentType = getContentType(calendar.document_file_name);

    if (!contentType) {
      return NextResponse.json(
        { error: "Unsupported document type." },
        { status: 415 }
      );
    }

    //5. Retrieve document from private S3 bucket
    const s3Object = await getS3Object(calendar.document_s3_key);

    if (!s3Object.Body) {
      throw new Error("S3 returned an empty document.");
    }

    const fileBytes = await s3Object.Body.transformToByteArray();

    const arrayBuffer = fileBytes.buffer.slice(
      fileBytes.byteOffset,
      fileBytes.byteOffset + fileBytes.byteLength
    );

    if (arrayBuffer.byteLength > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "The document exceeds the 5 MB limit." },
        { status: 413 }
      );
    }

        // 6. Return the file for viewing or downloading
        const safeFileName = calendar.document_file_name.replace(
          /[\r\n"]/g,
          "_"
        );

        const responseBody = new ArrayBuffer(fileBytes.byteLength);
        new Uint8Array(responseBody).set(fileBytes);

        return new NextResponse(responseBody, {
          status: 200,
          headers: {
            "Content-Type": contentType,
            "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(
              safeFileName
            )}`,
            "Content-Length": String(arrayBuffer.byteLength),
            "Cache-Control": "private, no-store, max-age=0",
            "X-Content-Type-Options": "nosniff",
          },
        });
      } catch (error) {
        console.error("Holiday document retrieval error:", error);

        return NextResponse.json(
          { error: "Could not open the holiday document." },
          { status: 500 }
        );
      }
    }
