import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { getS3Object } from "@/lib/s3";

type RouteContext = {
  params: Promise<{ id: string }>;
};

type ResignationDocumentRow = {
  employee_id: string;
  document_url: string | null;
  document_name: string | null;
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
        // Only HR and CEO can access resignation documents.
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
            {
              error: "You are not authorized to view this document.",
            },
            { status: 403 }
          );
        }

        // Retrieve the resignation and its employee ownership together.
        const resignationResult =
          await client.query<ResignationDocumentRow>(
            `SELECT employee_id, document_url, document_name
             FROM public.resignation_requests
             WHERE id = $1
             LIMIT 1`,
            [id]
          );

        const resignation = resignationResult.rows[0];

        if (!resignation?.document_url) {
          return NextResponse.json(
            { error: "Supporting document not found." },
            { status: 404 }
          );
        }

        const storagePath = resignation.document_url;

        // Accept only this resignation employee's S3 or legacy path.
        const s3Prefix =
          `employee-exit-documents/${resignation.employee_id}/`;
        const legacyPrefix = `${resignation.employee_id}/`;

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

        // Map legacy storage paths to their migrated S3 keys.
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
              {
                error: "Unable to download supporting document.",
              },
              { status: 404 }
            );
          }

          throw error;
        }

        if (!s3Object.Body) {
          return NextResponse.json(
            { error: "Unable to download supporting document." },
            { status: 404 }
          );
        }

        const safeName = String(
          resignation.document_name || "resignation-document"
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
    console.error("Resignation document route error:", error);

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
