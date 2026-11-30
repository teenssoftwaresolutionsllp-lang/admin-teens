
import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import { getS3Object } from "@/lib/s3";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(
  _request: Request,
  { params }: RouteContext
) {
  try {
    // 1. Verify logged-in user.
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const { id } = await params;
    const admin = await createAdminClient();

    // 2. Allow only HR and CEO.
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Profile lookup failed:", profileError);
      return NextResponse.json(
        { error: "Unable to verify permissions." },
        { status: 500 }
      );
    }

    const role = String(profile?.role || "").toLowerCase();

    if (role !== "hr" && role !== "ceo") {
      return NextResponse.json(
        { error: "You are not authorized to view this document." },
        { status: 403 }
      );
    }

    // 3. Retrieve the employee's exit document details.
    const { data: employee, error: employeeError } = await admin
      .from("employees")
      .select("id, exit_document_url, exit_document_name")
      .eq("id", id)
      .maybeSingle();

    if (employeeError) {
      console.error("Employee lookup failed:", employeeError);
      return NextResponse.json(
        { error: "Unable to retrieve employee details." },
        { status: 500 }
      );
    }

    if (!employee?.exit_document_url) {
      return NextResponse.json(
        { error: "Exit document not found." },
        { status: 404 }
      );
    }

    const storagePath = employee.exit_document_url;

    // 4. Accept only this employee's S3 or legacy storage path.
    const s3Prefix = `employee-exit-documents/${employee.id}/`;
    const legacyPrefix = `${employee.id}/`;

    const isS3Document = storagePath.startsWith(s3Prefix);
    const isLegacyDocument = storagePath.startsWith(legacyPrefix);

    if (
      (!isS3Document && !isLegacyDocument) ||
      storagePath.includes("..") ||
      storagePath.startsWith("/") ||
      storagePath.includes("\\") ||
      storagePath.includes("?") ||
      storagePath.includes("#")
    ) {
      return NextResponse.json(
        { error: "Invalid document path." },
        { status: 400 }
      );
    }

    // 5. Download from S3 or legacy Supabase Storage.
    let fileBody: Blob | ReadableStream;
    let contentType = "application/octet-stream";

    if (isS3Document) {
      const s3Object = await getS3Object(storagePath);

      if (!s3Object.Body) {
        return NextResponse.json(
          { error: "Exit document could not be downloaded." },
          { status: 404 }
        );
      }

      fileBody = await s3Object.Body.transformToWebStream();
      contentType = s3Object.ContentType || contentType;
    } else {
      const { data: file, error: downloadError } = await admin.storage
        .from("employee-exit-documents")
        .download(storagePath);

      if (downloadError || !file) {
        console.error("Legacy exit document download failed:", downloadError);
        return NextResponse.json(
          { error: "Exit document could not be downloaded." },
          { status: 404 }
        );
      }

      fileBody = file;
      contentType = file.type || contentType;
    }

    // 6. Return the document privately.
    const safeName = String(
      employee.exit_document_name || "exit-document"
    ).replace(/[\r\n"]/g, "_");

    return new Response(fileBody, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `inline; filename="${safeName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Employee exit document route error:", error);
    return NextResponse.json(
      { error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
