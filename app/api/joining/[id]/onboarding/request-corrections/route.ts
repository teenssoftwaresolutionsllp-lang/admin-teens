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

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return responseError("Invalid request body.", 400);
    }

    if (
      !body ||
      typeof body !== "object" ||
      !("instructions" in body) ||
      typeof body.instructions !== "string"
    ) {
      return responseError("Correction instructions are required.", 400);
    }

    const instructions = body.instructions.trim();

    if (!instructions) {
      return responseError("Please enter the corrections required.", 400);
    }

    if (instructions.length > 4000) {
      return responseError(
        "Correction instructions cannot exceed 4000 characters.",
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

        const candidateResult = await client.query<{
          onboarding_submission_id: string | null;
        }>(
          `SELECT onboarding_submission_id
           FROM public.joining_candidates
           WHERE id = $1
           LIMIT 1`,
          [candidateId]
        );

        const expectedSubmissionId =
          candidateResult.rows[0]?.onboarding_submission_id;

        if (!expectedSubmissionId) {
          return {
            status: 409,
            body: {
              success: false,
              error: "No active onboarding submission was found.",
            },
          };
        }

        const correctionResult = await client.query(
          `SELECT public.request_candidate_onboarding_corrections(
            $1::uuid, $2::uuid, $3::uuid, $4::text, $5::text
          ) AS result`,
          [candidateId, expectedSubmissionId, actorId, role, instructions]
        );

        const correction = correctionResult.rows[0]?.result as
          | {
              success?: boolean;
              error?: string;
              submission_id?: string;
              version?: number;
              status?: string;
            }
          | null;

        if (!correction || correction.success !== true) {
          return {
            status: 409,
            body: {
              success: false,
              error:
                correction?.error ||
                "Unable to create the correction request.",
            },
          };
        }

        return {
          status: 200,
          body: {
            success: true,
            message: "Correction request created successfully.",
            submissionId: correction.submission_id,
            version: correction.version,
            onboardingStatus: correction.status,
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

    console.error("[Onboarding Corrections] Request failed:", {
      code: dbError.code,
      message: dbError.message,
    });

    const message = dbError.message || "";

    if (
      /not submitted|status|changed|conversion|employee|submission/i.test(
        message
      )
    ) {
      return responseError(
        "The onboarding submission is no longer eligible for corrections. Refresh and try again.",
        409
      );
    }

    if (message.startsWith("Unauthorized")) {
      return responseError("Unauthorized.", 401);
    }

    return responseError(
      "Unable to request onboarding corrections.",
      500
    );
  }
}
