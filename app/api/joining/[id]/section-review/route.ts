import { NextResponse } from "next/server";
import { requireJoiningCandidatePermission } from "@/lib/joining-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_SECTIONS = [
  "personal",
  "address",
  "bank",
  "identity",
  "education",
  "emergency",
] as const;

type SectionKey = (typeof ALLOWED_SECTIONS)[number];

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
  action: "approve" | "reject"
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
    const section = body.section;
    const decision = body.decision;
    const notes = typeof body.notes === "string" ? body.notes.trim() : "";
    const candidateInstruction = typeof body.candidateInstruction === "string" ? body.candidateInstruction.trim() : "";
    if (
      typeof submissionId !== "string" ||
      !UUID_PATTERN.test(submissionId)
    ) {
      return responseError("A valid submission ID is required.", 400);
    }

    if (
      typeof section !== "string" ||
      !ALLOWED_SECTIONS.includes(section as SectionKey)
    ) {
      return responseError("Invalid onboarding section.", 400);
    }

    if (!["verify", "correction_required"].includes(decision)) {
      return responseError("Invalid section review decision.", 400);
    }

    const auth = await authorizeHrOrCeo(
      candidateId,
      decision === "verify" ? "approve" : "reject"
    );

    if (!auth.ok) {
      return responseError(auth.error, auth.status);
    }

    if (decision === "correction_required" && !candidateInstruction) {
      return responseError(
        "Please provide a reason for requesting corrections.",
        400
      );
    }

    if (notes.length > 2000) {
      return responseError(
        "Review notes cannot exceed 2000 characters.",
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
      "review_candidate_onboarding_section",
      {
        p_candidate_id: candidateId,
        p_expected_submission_id: submissionId,
        p_section_key: section,
        p_actor_user_id: auth.user.id,
        p_actor_type: auth.role,
        p_decision: decision,
        p_review_notes: notes || null,
        p_candidate_instruction: candidateInstruction || null,
      }
    );

    if (error) {
      console.error("[Section Review] Database review failed:", error);

      const status =
        error.code === "P0001" ||
        error.code === "23514" ||
        error.code === "22023"
          ? 409
          : 500;

      return responseError(
        status === 409
          ? error.message
          : "Unable to save the section review.",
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
    console.error("[Section Review] Unexpected error:", error);

    return responseError(
      "An unexpected error occurred while reviewing onboarding details.",
      500
    );
  }
}
