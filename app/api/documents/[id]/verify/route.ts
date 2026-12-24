import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ReviewResult = {
  success?: boolean;
  verification_status?: string;
  message?: string;
  [key: string]: unknown;
};

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;
    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: "Invalid document ID." }, { status: 400 });
    }

    let body: { decision?: unknown; notes?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
    }

    const decision =
      typeof body.decision === "string" ? body.decision.trim().toLowerCase() : "";
    if (decision !== "approve" && decision !== "reject") {
      return NextResponse.json(
        { error: "Decision must be approve or reject." },
        { status: 400 }
      );
    }

    const notes = typeof body.notes === "string" ? body.notes.trim() : null;
    if (notes && notes.length > 2000) {
      return NextResponse.json(
        { error: "Review notes cannot exceed 2000 characters." },
        { status: 400 }
      );
    }
    if (decision === "reject" && !notes) {
      return NextResponse.json(
        { error: "Review notes are required when rejecting a document." },
        { status: 400 }
      );
    }

    const data = await withCognitoTransaction(accessToken, async (client) => {
      const result = await client.query<{ data: ReviewResult | null }>(
        "SELECT public.review_employee_document($1::uuid, $2::text, $3::text) AS data",
        [id, decision, notes]
      );
      return result.rows[0]?.data ?? null;
    });

    if (!data?.success) {
      return NextResponse.json(
        { error: data?.message || "Failed to review document." },
        { status: 400 }
      );
    }

    revalidatePath("/dashboard/employees");
    revalidatePath("/dashboard/approvals");

    const documentStatus = String(data.verification_status ?? "").toLowerCase();
    let message: string;

    if (decision === "reject") {
      message = "Document rejected successfully.";
    } else if (documentStatus === "verified") {
      message = "Document verified. Profile-change approval is still required.";
    } else if (documentStatus === "approved") {
      message = "Document approved successfully. Supported employee fields have been updated.";
    } else {
      message = "Document review completed.";
    }

    return NextResponse.json(
      { success: true, message, document: data },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Document verification API error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to review document." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
