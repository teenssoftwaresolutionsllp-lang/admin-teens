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
        const moved = await client.query<{ result: {
          candidateId: string;
          movedAt: string;
        } }>(
          `SELECT public.move_candidate_to_add_employee(
            $1::uuid, $2::uuid
          ) AS result`,
          [candidateId, actorId]
        );

        const data = moved.rows[0]?.result;

        return {
          status: 200,
          body: {
            success: true,
            message: "Candidate moved to Add Employee successfully.",
            candidateId: data.candidateId,
            movedAt: data.movedAt,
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

    console.error("[Move Candidate] RDS handoff failed:", {
      code: dbError.code,
      message: dbError.message,
    });

    if (dbError.code === "P0001") {
      return responseError(dbError.message || "Candidate cannot be moved.", 409);
    }

    if (dbError.code === "42501") {
      return responseError("HR or CEO access required.", 403);
    }

    return responseError(
      dbError.message?.startsWith("Unauthorized")
        ? "Unauthorized."
        : "Unable to move this candidate. Please try again.",
      dbError.message?.startsWith("Unauthorized") ? 401 : 500
    );
  }
}
