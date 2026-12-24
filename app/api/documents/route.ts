import { NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  try {
    const accessToken = request.headers.get("cookie")
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith("hrms_access_token="))
      ?.slice("hrms_access_token=".length);

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const employeeId = new URL(request.url).searchParams.get("employee_id");
    if (!employeeId) {
      return NextResponse.json({ error: "employee_id is required" }, { status: 400 });
    }
    if (!UUID_PATTERN.test(employeeId)) {
      return NextResponse.json({ error: "Invalid employee_id" }, { status: 400 });
    }

    const data = await withCognitoTransaction(accessToken, async (client) => {
      const result = await client.query<{ data: Record<string, unknown> | null }>(
        "SELECT public.get_employee_documents_data($1::uuid) AS data",
        [employeeId]
      );
      return result.rows[0]?.data ?? null;
    });

    if (!data) {
      return NextResponse.json({ error: "Employee not found or access denied." }, { status: 404 });
    }

    return NextResponse.json(
      { success: true, documents: Array.isArray(data.documents) ? data.documents : [] },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate", Pragma: "no-cache", Expires: "0" } }
    );
  } catch (error) {
    console.error("GET /api/documents error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
