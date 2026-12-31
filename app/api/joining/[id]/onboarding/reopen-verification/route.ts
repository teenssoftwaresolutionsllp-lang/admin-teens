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
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: candidateId } = await context.params;

    if (!UUID_PATTERN.test(candidateId)) {
      return responseError("Invalid candidate ID.", 400);
    }

    const guard = await requireJoiningCandidatePermission(
      candidateId,
      "onboarding.documents",
      "review"
    );

    if (!guard.ok) {
      return responseError(guard.error, guard.status);
    }

    const admin = guard.admin;
    const user = { id: guard.context.userId };

    const { data, error } = await admin.rpc(
      "reopen_candidate_onboarding_verification",
      {
        p_candidate_id: candidateId,
        p_actor_user_id: user.id,
      }
    );

    if (error) {
      console.error("[Reopen Verification] RPC failed:", error);

      const message = error.message || "";

      if (
        /not found|already reopened|already completed|only an HR|only completed|converted|converting|joining letter|submission is missing/i.test(
          message
        )
      ) {
        return responseError(message, 409);
      }

      return responseError(
        "Unable to reopen onboarding verification.",
        500
      );
    }

    if (data !== true) {
      return responseError(
        "Onboarding verification could not be reopened.",
        409
      );
    }

    // Mirror the successful database audit event into candidate report history.
    // A reporting-history failure must not undo or misreport the successful reopen.
    try {
      const { data: auditEvent, error: auditError } = await admin
        .from("joining_onboarding_events")
        .select(
          "id, submission_id, actor_type, actor_user_id, event_type, event_details, created_at"
        )
        .eq("candidate_id", candidateId)
        .eq("event_type", "onboarding_verification_reopened")
        .eq("actor_user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (auditError) {
        console.error(
          "[Reopen Verification] Audit lookup failed:",
          auditError
        );
      } else if (auditEvent) {
        const eventKey = `onboarding_verification_reopened:${auditEvent.id}`;

        const { error: historyError } = await admin
          .from("recruitment_event_history")
          .upsert(
            {
              candidate_id: candidateId,
              event_type: "onboarding_verification_reopened",
              event_key: eventKey,
              event_at: auditEvent.created_at,
              actor_type: "hr",
              actor_user_id: auditEvent.actor_user_id ?? user.id,
              actor_label: null,
              details: {
                source: "joining_onboarding_events",
                audit_event_id: auditEvent.id,
                submission_id: auditEvent.submission_id,
                audit_event_details: auditEvent.event_details ?? {},
              },
            },
            {
              onConflict: "candidate_id,event_key",
            }
          );

        if (historyError) {
          console.error(
            "[Reopen Verification] Report history insert failed:",
            historyError
          );
        }
      } else {
        console.error(
          "[Reopen Verification] Successful reopen audit event was not found."
        );
      }
    } catch (historyError) {
      console.error(
        "[Reopen Verification] Report history mirror failed:",
        historyError
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: "Onboarding verification reopened successfully.",
      },
      {
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    console.error("[Reopen Verification] Unexpected error:", error);

    return responseError(
      "An unexpected error occurred while reopening verification.",
      500
    );
  }
}