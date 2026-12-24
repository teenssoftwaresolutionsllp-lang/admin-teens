import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;
    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const data = await withCognitoTransaction(accessToken, async (client) => {
      const result = await client.query<{ data: Record<string, unknown> | null }>(
        "SELECT public.get_pending_employee_documents_data() AS data"
      );
      return result.rows[0]?.data ?? null;
    });

    if (!data) {
      return NextResponse.json(
        { error: "Unable to load pending documents." },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      { success: true, documents: Array.isArray(data.documents) ? data.documents : [] },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Pending documents API error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load pending documents." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
