import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function responseError(message: string, status: number) {
  return NextResponse.json(
    { success: false, error: message },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return responseError("Unauthorized.", 401);
    }

    const { id: candidateId } = await context.params;

    if (!UUID_PATTERN.test(candidateId)) {
      return responseError("Invalid candidate ID.", 400);
    }

    const body = await request.json().catch(() => null);

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return responseError("A valid request body is required.", 400);
    }

    const submissionId = body.submissionId;
    const documentId = body.documentId;
    const decision = body.decision;
    const reason =
      typeof body.reason === "string" ? body.reason.trim() : "";
    const candidateInstruction =
      typeof body.candidateInstruction === "string"
        ? body.candidateInstruction.trim()
        : "";

    if (
      typeof submissionId !== "string" ||
      !UUID_PATTERN.test(submissionId)
    ) {
      return responseError("A valid submission ID is required.", 400);
    }

    if (
      typeof documentId !== "string" ||
      !UUID_PATTERN.test(documentId)
    ) {
      return responseError("A valid document ID is required.", 400);
    }

    if (
      !["approve", "reject", "request_resubmission"].includes(decision)
    ) {
      return responseError("Invalid document review decision.", 400);
    }

    if (
      ["reject", "request_resubmission"].includes(decision) &&
      !candidateInstruction
    ) {
      return responseError(
        "Please provide a reason for rejecting this document.",
        400
      );
    }

    if (reason.length > 2000) {
      return responseError(
        "Review reason cannot exceed 2000 characters.",
        400
      );
    }

    if (candidateInstruction.length > 2000) {
      return responseError(
        "Candidate correction instructions cannot exceed 2000 characters.",
        400
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query<{ role: string }>(
          `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
          [actorId]
        );

        const role = String(profileResult.rows[0]?.role || "").toLowerCase();

        if (!["hr", "ceo"].includes(role)) {
          return {
            status: 403,
            body: {
              success: false,
              error: "HR or CEO access required.",
            },
          };
        }

        const reviewResult = await client.query(
          `SELECT public.review_candidate_onboarding_document(
            $1::uuid, $2::uuid, $3::uuid, $4::uuid,
            $5::text, $6::text, $7::text, $8::text
          ) AS result`,
          [
            candidateId,
            submissionId,
            documentId,
            actorId,
            role,
            decision,
            reason || null,
            candidateInstruction || null,
          ]
        );

        return {
          status: 200,
          body: {
            success: true,
            result: reviewResult.rows[0]?.result ?? null,
          },
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const dbError = error as { code?: string; message?: string };

    console.error("[Onboarding Document Review] Database review failed:", {
      code: dbError.code,
      message: dbError.message,
    });

    const status =
      ["P0001", "23514", "22023"].includes(dbError.code || "")
        ? 409
        : dbError.message?.startsWith("Unauthorized")
          ? 401
          : 500;

    return responseError(
      status === 409
        ? dbError.message || "The document review could not be completed."
        : status === 401
          ? "Unauthorized."
          : "Unable to save the document review.",
      status
    );
  }
}
