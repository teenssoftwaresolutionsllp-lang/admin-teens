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
    { status, headers: { "Cache-Control": "no-store" } }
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

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profile = await client.query<{ role: string }>(
          `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
          [actorId]
        );

        if (String(profile.rows[0]?.role ?? "").toLowerCase() !== "hr") {
          return {
            status: 403,
            body: { success: false, error: "HR access required." },
          };
        }

        const verification = await client.query<{ result: boolean }>(
          `SELECT public.complete_candidate_onboarding_verification(
            $1::uuid, $2::uuid
          ) AS result`,
          [candidateId, actorId]
        );

        if (verification.rows[0]?.result !== true) {
          return {
            status: 409,
            body: {
              success: false,
              error:
                "Verification cannot be completed. Check all required sections, documents, and employment details.",
            },
          };
        }

        return {
          status: 200,
          body: {
            success: true,
            message: "HR onboarding verification completed successfully.",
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
    console.error("[Complete Onboarding Verification] Failed:", {
      code: dbError.code,
      message: dbError.message,
    });

    if (dbError.code === "P0001") {
      return responseError(dbError.message || "Verification cannot be completed.", 409);
    }

    return responseError(
      dbError.message?.startsWith("Unauthorized")
        ? "Unauthorized."
        : "Unable to complete HR onboarding verification.",
      dbError.message?.startsWith("Unauthorized") ? 401 : 500
    );
  }
}
