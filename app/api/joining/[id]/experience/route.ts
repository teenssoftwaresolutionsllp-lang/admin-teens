import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function errorResponse(error: string, status: number) {
  return NextResponse.json(
    { success: false, error },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    if (!UUID_PATTERN.test(id)) {
      return errorResponse("Invalid candidate ID.", 400);
    }

    const body = await request.json().catch(() => null);

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return errorResponse("Invalid request body.", 400);
    }

    const rawYears = body.total_experience_years;
    const rawMonths = body.total_experience_months;
    const years = Number(rawYears);
    const months = Number(rawMonths);

    if (
      rawYears === null || rawYears === undefined || rawYears === "" ||
      !Number.isInteger(years) || years < 0 || years > 50
    ) {
      return errorResponse("Enter valid experience years (0–50).", 400);
    }

    if (
      rawMonths === null || rawMonths === undefined || rawMonths === "" ||
      !Number.isInteger(months) || months < 0 || months > 11
    ) {
      return errorResponse("Enter valid experience months (0–11).", 400);
    }

    const accessToken = (await cookies()).get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return errorResponse("Unauthorized.", 401);
    }

    const candidate = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const result = await client.query<{ candidate: Record<string, unknown> }>(
          `SELECT public.update_candidate_declared_experience(
             $1::uuid, $2::uuid, $3::integer, $4::integer
           ) AS candidate`,
          [id, actorId, years, months]
        );

        return result.rows[0]?.candidate;
      }
    );

    if (!candidate) {
      return errorResponse("Unable to update HR-declared experience.", 500);
    }

    return NextResponse.json(
      {
        success: true,
        message: "HR-declared experience updated successfully.",
        candidate,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const dbError = error as { code?: string; message?: string };

    if (dbError.code === "P0002") {
      return errorResponse("Joining candidate not found.", 404);
    }

    if (dbError.code === "42501") {
      return errorResponse(
        dbError.message === "ACTOR_MISMATCH"
          ? "Unable to verify access."
          : "HR or CEO access required.",
        dbError.message === "ACTOR_MISMATCH" ? 401 : 403
      );
    }

    if (dbError.code === "22023") {
      return errorResponse(dbError.message || "Invalid experience values.", 400);
    }

    console.error("[HR Experience Update] Failed:", error);
    return errorResponse("Unable to update HR-declared experience.", 500);
  }
}
