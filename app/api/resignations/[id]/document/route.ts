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

    const role = String(profile?.role ?? "").toLowerCase();

    if (role !== "hr" && role !== "ceo") {
      return NextResponse.json(
        { error: "You are not authorized to view this document." },
        { status: 403 }
      );
    }

    const { data: resignation, error: requestError } = await admin
      .from("resignation_requests")
      .select("document_url, document_name")
      .eq("id", id)
      .maybeSingle();

    if (requestError) {
      console.error("Resignation lookup failed:", requestError);
      return NextResponse.json(
        { error: "Unable to retrieve resignation request." },
        { status: 500 }
      );
    }

    if (!resignation?.document_url) {
      return NextResponse.json(
        { error: "Supporting document not found." },
        { status: 404 }
      );
    }

      const storagePath = resignation.document_url;

      // Verify document ownership.
      const { data: requestOwner, error: ownerError } = await admin
        .from("resignation_requests")
        .select("employee_id")
        .eq("id", id)
        .single();

      if (ownerError || !requestOwner) {
        return NextResponse.json(
          { error: "Unable to verify document ownership." },
          { status: 500 }
        );
      }

      // Support both new S3 paths and old Supabase Storage paths.
      const s3Prefix = `employee-exit-documents/${requestOwner.employee_id}/`;
      const legacyPrefix = `${requestOwner.employee_id}/`;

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

      let fileBody: Blob | ReadableStream;
      let contentType = "application/octet-stream";

      if (isS3Document) {
        const s3Object = await getS3Object(storagePath);

        if (!s3Object.Body) {
          return NextResponse.json(
            { error: "Unable to download supporting document." },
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
          console.error("Legacy document download failed:", downloadError);
          return NextResponse.json(
            { error: "Unable to download supporting document." },
            { status: 404 }
          );
        }

        fileBody = file;
        contentType = file.type || contentType;
      }

    const safeName = String(resignation.document_name || "resignation-document")
      .replace(/[\r\n"]/g, "_");

    return new Response(fileBody, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `inline; filename="${safeName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
    }
    catch (error) {
        console.error("Resignation document route error:", error);
        return NextResponse.json(
          { error: "An unexpected error occurred." },
          { status: 500 }
        );
      }
    }