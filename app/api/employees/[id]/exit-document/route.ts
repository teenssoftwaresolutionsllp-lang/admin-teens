import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { getS3Object } from "@/lib/s3";

type RouteContext = {
  params: Promise<{ id: string }>;
};

type EmployeeDocumentRow = {
  id: string;
  exit_document_url: string | null;
  exit_document_name: string | null;
};

export async function GET(
  request: NextRequest,
  { params }: RouteContext
) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }

  try {
    const { id } = await params;

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        // Only HR and CEO can access exit documents.
        const profileResult = await client.query<{ role: string | null }>(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const profile = profileResult.rows[0];

        if (!profile) {
          return NextResponse.json(
            { error: "Unable to verify permissions." },
            { status: 403 }
          );
        }

        const role = String(profile.role || "").toLowerCase();

        if (role !== "hr" && role !== "ceo") {
          return NextResponse.json(
            { error: "You are not authorized to view this document." },
            { status: 403 }
          );
        }

        // Retrieve the employee's exit document details from RDS.
        const employeeResult = await client.query<EmployeeDocumentRow>(
          `SELECT id, exit_document_url, exit_document_name
           FROM public.employees
           WHERE id = $1
           LIMIT 1`,
          [id]
        );

        const employee = employeeResult.rows[0];

        if (!employee?.exit_document_url) {
          return NextResponse.json(
            { error: "Exit document not found." },
            { status: 404 }
          );
        }

        const storagePath = employee.exit_document_url;

        // Accept only this employee's S3 path or legacy storage path.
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
          storagePath.includes("#") ||
          (isS3Document && storagePath.length <= s3Prefix.length) ||
          (isLegacyDocument && storagePath.length <= legacyPrefix.length)
        ) {
          return NextResponse.json(
            { error: "Invalid document path." },
            { status: 400 }
          );
        }

        // Legacy paths are mapped to the S3 key used by the migration script.
        const s3Key = isS3Document
          ? storagePath
          : `employee-exit-documents/${storagePath}`;

        let s3Object;

        try {
          s3Object = await getS3Object(s3Key);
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
              { error: "Exit document could not be downloaded." },
              { status: 404 }
            );
          }

          throw error;
        }

        if (!s3Object.Body) {
          return NextResponse.json(
            { error: "Exit document could not be downloaded." },
            { status: 404 }
          );
        }

        const safeName = String(
          employee.exit_document_name || "exit-document"
        ).replace(/[\\/\r\n"]/g, "_");

        return new Response(s3Object.Body.transformToWebStream(), {
          status: 200,
          headers: {
            "Content-Type":
              s3Object.ContentType || "application/octet-stream",
            "Content-Disposition": `inline; filename="${safeName}"`,
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
    );

    return result;
  } catch (error) {
    console.error("Employee exit document route error:", error);

    const message = error instanceof Error ? error.message : "";

    if (message.startsWith("Unauthorized:")) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    if (message.includes("profile identity could not be resolved")) {
      return NextResponse.json(
        { error: "Unable to verify permissions." },
        { status: 403 }
      );
    }

    return NextResponse.json(
      { error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
