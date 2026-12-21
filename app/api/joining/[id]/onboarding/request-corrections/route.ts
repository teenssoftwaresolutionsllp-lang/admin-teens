import { NextResponse } from "next/server";
import { requireJoiningCandidatePermission } from "@/lib/joining-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function responseError(message: string, status: number) {
  return NextResponse.json(
    { success: false, error: message },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: candidateId } = await context.params;

    const guard = await requireJoiningCandidatePermission(
      candidateId,
      "onboarding.documents",
      "reject"
    );

    if (!guard.ok) {
      return responseError(guard.error, guard.status);
    }

    const admin = guard.admin;
    const user = { id: guard.context.userId };
    const role = guard.context.role;

    // 4. Validate correction instructions.
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return responseError("Invalid request body.", 400);
    }

    if (
      !body ||
      typeof body !== "object" ||
      !("instructions" in body) ||
      typeof body.instructions !== "string"
    ) {
      return responseError(
        "Correction instructions are required.",
        400
      );
    }

    const instructions = body.instructions.trim();

    if (!instructions) {
      return responseError(
        "Please enter the corrections required.",
        400
      );
    }

    if (instructions.length > 4000) {
      return responseError(
        "Correction instructions cannot exceed 4000 characters.",
        400
      );
    }

    // 5. Load the candidate and determine the source submission.
    const { data: candidate, error: candidateError } = await admin
      .from("joining_candidates")
      .select(`
        id,
        status,
        onboarding_status,
        onboarding_submission_id,
        onboarding_verification_reopened_at,
        conversion_status,
        employee_record_id
      `)
      .eq("id", candidateId)
      .maybeSingle();

    if (candidateError) {
      console.error(
        "[Onboarding Corrections] Candidate lookup failed:",
        candidateError
      );

      return responseError("Unable to load candidate details.", 500);
    }

    if (!candidate) {
      return responseError("Candidate not found.", 404);
    }

    let expectedSubmissionId = candidate.onboarding_submission_id;

    // Normal correction workflow uses the active submitted submission.
    // Reopened verification has a NULL active pointer, so find the
    // latest previous submitted version.
    if (
      !expectedSubmissionId &&
      candidate.status === "offer_accepted" &&
      candidate.onboarding_status === "correction_required" &&
      candidate.onboarding_verification_reopened_at
    ) {
      const { data: previousSubmission, error: previousError } =
        await admin
          .from("joining_onboarding_submissions")
          .select("id")
          .eq("candidate_id", candidateId)
          .eq("status", "submitted")
          .order("version", { ascending: false })
          .limit(1)
          .maybeSingle();

      if (previousError) {
        console.error(
          "[Onboarding Corrections] Previous submission lookup failed:",
          previousError
        );

        return responseError(
          "Unable to load the previous onboarding submission.",
          500
        );
      }

      expectedSubmissionId = previousSubmission?.id ?? null;
    }

    if (!expectedSubmissionId) {
      return responseError(
        "No previous submitted onboarding version was found.",
        409
      );
    }

    // 6. Atomically create the correction draft and audit event.
    const { data: result, error: rpcError } = await admin.rpc(
      "request_candidate_onboarding_corrections",
      {
        p_candidate_id: candidateId,
        p_expected_submission_id: expectedSubmissionId,
        p_actor_user_id: user.id,
        p_actor_type: role,
        p_instructions: instructions,
      }
    );


    if (rpcError) {
      console.error(
        "[Onboarding Corrections] Database operation failed:",
        rpcError
      );

      const message = rpcError.message || "";

      if (
        /not submitted|status|changed|conversion|employee|submission/i.test(
          message
        )
      ) {
        return responseError(
          "The onboarding submission is no longer eligible for corrections. Refresh and try again.",
          409
        );
      }

      return responseError(
        "Unable to request onboarding corrections.",
        500
      );
    }

    const correctionResult = result as
      | {
          success?: boolean;
          error?: string;
          submission_id?: string;
          version?: number;
          status?: string;
        }
      | null;

    if (!correctionResult || correctionResult.success !== true) {
      return responseError(
        correctionResult?.error ||
          "Unable to create the correction request.",
        409
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: "Correction request created successfully.",
        submissionId: correctionResult.submission_id,
        version: correctionResult.version,
        onboardingStatus: correctionResult.status,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    console.error("[Onboarding Corrections] Request failed:", error);

    return responseError(
      "Unable to request onboarding corrections.",
      500
    );
  }
}
