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
      "approve"
    );

    if (!guard.ok) {
      return responseError(guard.error, guard.status);
    }

    const admin = guard.admin;
    const user = { id: guard.context.userId };

    const { data: result, error: rpcError } = await admin.rpc(
      "complete_candidate_onboarding_verification",
      {
        p_candidate_id: candidateId,
        p_actor_user_id: user.id,
      }
    );

    if (rpcError) {
      console.error(
        "[Complete Onboarding Verification] RPC failed:",
        rpcError
      );

      const message = rpcError.message || "";

      if (
        /already completed|partially recorded|not found|only an hr|not eligible/i.test(
          message
        )
      ) {
        return responseError(message, 409);
      }

      return responseError(
        "Unable to complete HR onboarding verification.",
        500
      );
    }

    if (result !== true) {
      return responseError(
        "Verification cannot be completed. Check all required sections, documents, and employment details.",
        409
      );
    }

    // Mirror the successful database audit event into candidate report history.
    // This is deliberately non-fatal because the verification RPC has succeeded.
    try {
      const { data: auditEvent, error: auditError } = await admin
        .from("joining_onboarding_events")
        .select(
          "id, submission_id, actor_type, actor_user_id, event_type, event_details, created_at"
        )
        .eq("candidate_id", candidateId)
        .eq("event_type", "onboarding_verification_completed")
        .eq("actor_user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (auditError) {
        console.error(
          "[Complete Onboarding Verification] Audit lookup failed:",
          auditError
        );
      } else if (auditEvent) {
        const eventKey = `onboarding_verification_completed:${auditEvent.id}`;

        const { error: historyError } = await admin
          .from("recruitment_event_history")
          .upsert(
            {
              candidate_id: candidateId,
              event_type: "onboarding_verification_completed",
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
            "[Complete Onboarding Verification] Report history insert failed:",
            historyError
          );
        }
      } else {
        console.error(
          "[Complete Onboarding Verification] Successful verification audit event was not found."
        );
      }
    } catch (historyError) {
      console.error(
        "[Complete Onboarding Verification] Report history mirror failed:",
        historyError
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: "HR onboarding verification completed successfully.",
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    console.error(
      "[Complete Onboarding Verification] Request failed:",
      error
    );

    return responseError(
      "Unable to complete HR onboarding verification.",
      500
    );
  }
}
