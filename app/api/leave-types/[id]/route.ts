import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return NextResponse.json(
      { error: "Unauthorized. Please log in." },
      { status: 401 }
    );
  }

  try {
    const { id } = await params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "Invalid leave type ID" },
        { status: 400 }
      );
    }

    const body = await request.json();
    const annualQuota = Number(body.annual_quota);

    if (!Number.isFinite(annualQuota) || annualQuota < 0) {
      return NextResponse.json(
        { error: "Invalid annual quota" },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query(
          `SELECT id FROM public.profiles WHERE id = $1 LIMIT 1`,
          [actorId]
        );

        if (!profileResult.rows[0]) {
          return {
            status: 403,
            body: { error: "Unable to verify user permissions." },
          };
        }

        const updateResult = await client.query(
          `UPDATE public.leave_types
           SET annual_quota = $2
           WHERE id = $1
           RETURNING *`,
          [id, annualQuota]
        );

        const updatedLeaveType = updateResult.rows[0];

        if (!updatedLeaveType) {
          return {
            status: 404,
            body: { error: "Leave type not found" },
          };
        }

        await client.query(
          `SELECT public.update_leave_type_balances($1, $2, $3)`,
          [id, new Date().getFullYear(), annualQuota]
        );

        return { status: 200, body: updatedLeaveType };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Update leave type error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to update leave type",
      },
      { status: 500 }
    );
  }
}
