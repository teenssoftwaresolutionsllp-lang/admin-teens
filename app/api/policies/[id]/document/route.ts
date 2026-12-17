import { NextRequest, NextResponse } from "next/server";

import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { getS3Object } from "@/lib/s3";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx:
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

type PolicyDocument = {
  id: string;
  status: string;
  s3_key: string | null;
  document_name: string | null;
  document_content_type: string | null;
};

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Unauthorized." },
        { status: 401 }
      );
    }

    const { id } = await context.params;

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "Invalid policy ID." },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query<{ role: string | null }>(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const profile = profileResult.rows[0];

        if (!profile) {
          return { kind: "forbidden" as const };
        }

        const role = String(profile.role || "").toLowerCase();
        const isManager = role === "hr" || role === "ceo";

        const policyResult = await client.query<PolicyDocument>(
          `SELECT
             id,
             status,
             s3_key,
             document_name,
             document_content_type
           FROM public.policies
           WHERE id = $1
           LIMIT 1`,
          [id]
        );

        const policy = policyResult.rows[0];

        if (!policy) {
          return { kind: "not_found" as const };
        }

        if (!isManager && policy.status !== "Active") {
          return { kind: "unavailable" as const };
        }

        return { kind: "ok" as const, policy };
      }
    );

    if (result.kind === "forbidden") {
      return NextResponse.json(
        { error: "Unable to verify access." },
        { status: 403 }
      );
    }

    if (result.kind === "not_found") {
      return NextResponse.json(
        { error: "Policy not found." },
        { status: 404 }
      );
    }

    if (result.kind === "unavailable") {
      return NextResponse.json(
        { error: "This policy document is not available." },
        { status: 403 }
      );
    }

    const policy = result.policy;

    if (!policy.s3_key || !policy.document_name) {
      return NextResponse.json(
        { error: "No AWS S3 document is attached to this policy." },
        { status: 404 }
      );
    }

    if (!policy.s3_key.startsWith("policies/")) {
      return NextResponse.json(
        { error: "Invalid S3 document reference." },
        { status: 400 }
      );
    }

    const extension =
      policy.document_name.split(".").pop()?.toLowerCase() || "";

    if (!Object.hasOwn(MIME_TYPES, extension)) {
      return NextResponse.json(
        { error: "Unsupported document format." },
        { status: 400 }
      );
    }

    const contentType =
      policy.document_content_type || MIME_TYPES[extension];

    if (contentType !== MIME_TYPES[extension]) {
      return NextResponse.json(
        { error: "Invalid document content type." },
        { status: 400 }
      );
    }

    const s3Object = await getS3Object(policy.s3_key);

    if (!s3Object.Body) {
      console.error("[Policy Document] S3 object has no response body.");

      return NextResponse.json(
        { error: "Unable to retrieve the policy document." },
        { status: 502 }
      );
    }

    const fileBytes = await s3Object.Body.transformToByteArray();

    const responseBody = new ArrayBuffer(fileBytes.byteLength);
    new Uint8Array(responseBody).set(fileBytes);

    const safeName = policy.document_name.replace(/["\r\n]/g, "_");
    const encodedName = encodeURIComponent(safeName);
    const disposition = extension === "pdf" ? "inline" : "attachment";

    return new Response(responseBody, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition":
          `${disposition}; filename="${safeName}"; filename*=UTF-8''${encodedName}`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[Policy Document] Retrieval failed:", error);

    return NextResponse.json(
      { error: "Failed to retrieve policy document." },
      { status: 500 }
    );
  }
}
