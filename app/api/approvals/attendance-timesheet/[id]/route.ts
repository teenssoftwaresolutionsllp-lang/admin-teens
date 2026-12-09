import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type ReviewBody = {
  action?: "approve" | "reject";
  rejectionReason?: string;
};

function jsonError(message: string, status = 400) {
  return NextResponse.json(
    {
      success: false,
      message,
      error: message,
    },
    { status }
  );
}

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
  try {
    // 1. Authenticate the logged-in user.
    const supabase = await createClient();
    const admin = await createAdminClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return jsonError(
        "Unauthorized. Please log in again.",
        401
      );
    }

    // 2. Verify HR/CEO role using the admin client.
    const { data: profile, error: profileError } =
      await admin
        .from("profiles")
        .select("id, role")
        .eq("id", user.id)
        .maybeSingle();

    if (profileError) {
      console.error(
        "Attendance review profile lookup failed:",
        profileError
      );

      return jsonError(
        "Unable to verify your account.",
        500
      );
    }

    if (!profile) {
      return jsonError(
        "User profile not found.",
        404
      );
    }

    if (
      profile.role !== "hr" &&
      profile.role !== "ceo"
    ) {
      return jsonError(
        "Only HR or CEO can review attendance tickets.",
        403
      );
    }

    // 3. Validate ticket ID.
    const { id } = await context.params;

    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!id || !uuidRegex.test(id)) {
      return jsonError("Invalid attendance ticket ID.");
    }

    // 4. Read and validate request body.
    let body: ReviewBody;

    try {
      body = await request.json();
    } catch {
      return jsonError("Invalid request body.");
    }

    const action = body.action;

    if (action !== "approve" && action !== "reject") {
      return jsonError(
        "Action must be approve or reject."
      );
    }

    const rejectionReason = String(
      body.rejectionReason ?? ""
    ).trim();

    if (action === "reject" && !rejectionReason) {
      return jsonError(
        "Please provide a rejection reason."
      );
    }

    if (rejectionReason.length > 2000) {
      return jsonError(
        "Rejection reason cannot exceed 2000 characters."
      );
    }

    // 5. Call the transactional database function.
    // IMPORTANT: Use the authenticated client so auth.uid()
    // inside the SECURITY DEFINER function identifies this user.
    const { data: result, error: reviewError } =
      await supabase.rpc(
        "review_attendance_missing_ticket",
        {
          p_ticket_id: id,
          p_action: action,
          p_rejection_reason:
            action === "reject"
              ? rejectionReason
              : null,
        }
      );

    if (reviewError) {
      console.error(
        "Attendance ticket review failed:",
        reviewError
      );

      const message = reviewError.message || "";

      if (
        message.includes("already been reviewed")
      ) {
        return jsonError(
          "This attendance ticket has already been reviewed.",
          409
        );
      }

      if (
        message.includes("Cannot approve:")
      ) {
        return jsonError(message, 409);
      }

      if (
        message.includes("Only HR or CEO")
      ) {
        return jsonError(
          "You are not authorized to review this ticket.",
          403
        );
      }

      if (
        message.includes("not found")
      ) {
        return jsonError(
          "Attendance ticket or employee record not found.",
          404
        );
      }

      if (
        message.includes("Authentication required")
      ) {
        return jsonError(
          "Your session could not be verified. Please log in again.",
          401
        );
      }

      return jsonError(
        "Unable to process attendance review.",
        500
      );
    }

    // 6. Return successful review result.
    return NextResponse.json({
      success: true,
      message:
        action === "approve"
          ? "Attendance approved and regularized successfully."
          : "Attendance ticket rejected successfully.",
      result,
    });
  } catch (error) {
    console.error(
      "POST attendance review API error:",
      error
    );

    return jsonError("Internal server error.", 500);
  }
}