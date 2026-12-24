import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { deleteS3Object } from "@/lib/s3";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DeleteResult = {
  success?: boolean;
  message?: string;
  s3_key?: string | null;
};

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;
    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: "Invalid document ID" }, { status: 400 });
    }

    const result = await withCognitoTransaction(accessToken, async (client) => {
      const query = await client.query<{ data: DeleteResult | null }>(
        "SELECT public.delete_employee_document($1::uuid) AS data",
        [id]
      );
      return query.rows[0]?.data ?? null;
    });

    if (!result?.success) {
      return NextResponse.json(
        { error: result?.message || "Document not found or access denied." },
        { status: 404 }
      );
    }

    // Delete the S3 object only after the database transaction commits.
    if (result.s3_key) {
      try {
        await deleteS3Object(result.s3_key);
      } catch (s3Error) {
        console.error("S3 cleanup failed after document deletion:", s3Error);
      }
    }

    return NextResponse.json({
      success: true,
      message: result.message || "Document deleted successfully",
    });
  } catch (error) {
    console.error("DELETE /api/documents/[id] error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
