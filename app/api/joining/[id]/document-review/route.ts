import { NextResponse } from "next/server";
import { requireJoiningCandidatePermission } from "@/lib/joining-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RpcAdminClient = {
  rpc(
    functionName: string,
    args: Record<string, unknown>
  ): Promise<{
    data: unknown;
    error: {
      code?: string;
      message: string;
    } | null;
  }>;
};

function responseError(message: string, status: number) {
  return NextResponse.json(
    { success: false, error: message },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

async function authorizeHrOrCeo(
  candidateId: string,
  action: "approve" | "reject" | "review" = "review"
) {
  const guard = await requireJoiningCandidatePermission(
    candidateId,
    "onboarding.documents",
    action
  );
  if (!guard.ok) {
    return {
      ok: false as const,
      error: guard.error,
      status: guard.status,
    };
  }
  return {
    ok: true as const,
    admin: guard.admin,
    user: { id: guard.context.userId },
    role: guard.context.role as "hr" | "ceo",
  };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: candidateId } = await context.params;

    if (!UUID_PATTERN.test(candidateId)) {
      return responseError("Invalid candidate ID.", 400);
    }

    const body = await request.json().catch(() => null);

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return responseError("A valid request body is required.", 400);
    }

    const submissionId = body.submissionId;
    const documentId = body.documentId;
    const decision = body.decision;
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    const candidateInstruction = typeof body.candidateInstruction === "string" ? body.candidateInstruction.trim() : "";

    if (
      typeof submissionId !== "string" ||
      !UUID_PATTERN.test(submissionId)
    ) {
      return responseError("A valid submission ID is required.", 400);
    }

    if (
      typeof documentId !== "string" ||
      !UUID_PATTERN.test(documentId)
    ) {
      return responseError("A valid document ID is required.", 400);
    }

    if (
      !["approve", "reject", "request_resubmission"].includes(decision)
    ) {
      return responseError("Invalid document review decision.", 400);
    }

    const requiredAction =
      decision === "approve"
        ? "approve"
        : decision === "reject"
          ? "reject"
          : "review";

    const auth = await authorizeHrOrCeo(candidateId, requiredAction);

    if (!auth.ok) {
      return responseError(auth.error, auth.status);
    }

    if (
      ["reject", "request_resubmission"].includes(decision) &&
      !candidateInstruction
    ) {
      return responseError(
        "Please provide a reason for rejecting this document.",
        400
      );
    }

    if (reason.length > 2000) {
      return responseError(
        "Review reason cannot exceed 2000 characters.",
        400
      );
    }

    if (candidateInstruction.length > 2000) {
        return responseError(
            "Candidate correction instructions cannot exceed 2000 characters.",
            400
        );
    }

    const rpcAdmin = auth.admin as unknown as RpcAdminClient;

    const { data, error } = await rpcAdmin.rpc(
      "review_candidate_onboarding_document",
      {
        p_candidate_id: candidateId,
        p_expected_submission_id: submissionId,
        p_document_id: documentId,
        p_actor_user_id: auth.user.id,
        p_actor_type: auth.role,
        p_decision: decision,
        p_review_reason: reason || null,
        p_candidate_instruction: candidateInstruction || null,
      }
    );

    if (error) {
      console.error(
        "[Onboarding Document Review] Database review failed:",
        error
      );

      const status =
        error.code === "P0001" ||
        error.code === "23514" ||
        error.code === "22023"
          ? 409
          : 500;

      return responseError(
        status === 409
          ? error.message
          : "Unable to save the document review.",
        status
      );
    }

    return NextResponse.json(
      {
        success: true,
        result: data,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    console.error(
      "[Onboarding Document Review] Unexpected error:",
      error
    );

    return responseError(
      "An unexpected error occurred while reviewing the document.",
      500
    );
  }
}
