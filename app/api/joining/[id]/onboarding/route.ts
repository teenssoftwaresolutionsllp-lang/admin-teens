import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function responseError(message: string, status: number) {
  return NextResponse.json(
    { success: false, error: message },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  if (!UUID_PATTERN.test(id)) {
    return responseError("Invalid candidate ID.", 400);
  }

  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return responseError("Unauthorized.", 401);
  }

  try {
    const validToken = await verifyCognitoAccessToken(accessToken);
    if (!validToken) return responseError("Unauthorized.", 401);
  } catch {
    return responseError("Unauthorized.", 401);
  }

  try {
    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const query = await client.query<{ result: Record<string, unknown> }>(
          `SELECT public.prepare_candidate_onboarding_draft(
             $1::uuid, $2::uuid
           ) AS result`,
          [id, actorId]
        );

        const payload = query.rows[0]?.result;
        if (!payload || typeof payload !== "object") {
          throw new Error("Onboarding preparation returned no result.");
        }

        const { httpStatus, ...body } = payload;
        return {
          status: Number(httpStatus) || 500,
          body,
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const code = (error as { code?: string })?.code;

    if (code === "P0002") {
      return responseError("Candidate or onboarding submission not found.", 404);
    }
    if (code === "P0001") {
      return responseError(
        error instanceof Error ? error.message : "Onboarding is not eligible.",
        409
      );
    }
    if (code === "42501") {
      return responseError("You are not authorized to prepare onboarding.", 403);
    }

    console.error("[Onboarding Draft] Preparation failed:", error);
    return responseError(
      "Unable to prepare onboarding. Please try again.",
      500
    );
  }
}
