import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import { logHrAuditEvent } from "@/lib/hr-permissions";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(
  request: Request,
  context: RouteContext
) {
  try {
    const supabase = await createClient();

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized." },
        { status: 401 }
      );
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (
      profileError ||
      String(profile?.role ?? "").toLowerCase() !== "ceo"
    ) {
      return NextResponse.json(
        { error: "Only the CEO can approve or reject promotions." },
        { status: 403 }
      );
    }

    const { id } = await context.params;

    if (!id) {
      return NextResponse.json(
        { error: "Promotion ID is required." },
        { status: 400 }
      );
    }

    const body = await request.json();
    const decision = String(body.decision ?? "").toLowerCase();

    if (!["approved", "rejected"].includes(decision)) {
      return NextResponse.json(
        { error: "Decision must be approved or rejected." },
        { status: 400 }
      );
    }

    const rejectionReason = String(body.rejection_reason ?? "").trim();

    if (decision === "rejected" && !rejectionReason) {
      return NextResponse.json(
        { error: "A rejection reason is required." },
        { status: 400 }
      );
    }

    const admin = await createAdminClient();

    const { data: promotion, error: fetchError } = await admin
      .from("employee_promotions")
      .select("id, status, created_by, employee_id, effective_date")
      .eq("id", id)
      .maybeSingle();

    if (fetchError) throw fetchError;

    if (!promotion) {
      return NextResponse.json(
        { error: "Promotion request not found." },
        { status: 404 }
      );
    }

    if (promotion.status !== "pending") {
      return NextResponse.json(
        { error: "Only pending promotion requests can be decided." },
        { status: 409 }
      );
    }

    // Prevent the request creator from approving or rejecting their own request.
    if (promotion.created_by === user.id) {
      return NextResponse.json(
        {
          error:
            "You cannot approve or reject a promotion request you created.",
        },
        { status: 403 }
      );
    }

    
    const { data: updatedPromotion, error: updateError } =
      await admin.rpc("decide_employee_promotion", {
        p_promotion_id: id,
        p_user_id: user.id,
        p_decision: decision,
        p_rejection_reason:
          decision === "rejected" ? rejectionReason : null,
      });

    if (updateError) {
      console.error(
        "[Promotion Decision] Database decision failed:",
        updateError.message
      );

      if (
        updateError.message.includes("Only pending promotion requests")
      ) {
        return NextResponse.json(
          { error: "This promotion was already processed. Refresh and try again." },
          { status: 409 }
        );
      }

      if (
        updateError.message.includes("created")
      ) {
        return NextResponse.json(
          { error: "You cannot approve or reject a promotion request you created." },
          { status: 403 }
        );
      }

      if (
        updateError.message.includes("not found")
      ) {
        return NextResponse.json(
          { error: "Promotion request or employee not found." },
          { status: 404 }
        );
      }

      throw updateError;
    }

    if (!updatedPromotion) {
      return NextResponse.json(
        { error: "Unable to process this promotion decision." },
        { status: 500 }
      );
    }

    // Activate or revoke any pending specialized HR assignments linked to this promotion.
    if (decision === "approved") {
      const { data: activatedAssignments } = await admin
        .from("hr_role_assignments")
        .update({
          status: "active",
          approved_by: user.id,
          updated_at: new Date().toISOString(),
        })
        .eq("promotion_id", id)
        .eq("status", "pending")
        .select("id, hr_role");

      if (activatedAssignments && activatedAssignments.length > 0) {
        await logHrAuditEvent({
          actorUserId: user.id,
          targetEmployeeId: updatedPromotion.employee_id,
          eventType: "promotion_assignments_activated",
          metadata: {
            promotionId: id,
            assignments: activatedAssignments.map((a) => ({
              id: a.id,
              hrRole: a.hr_role,
            })),
          },
        });
      }
    } else {
      await admin
        .from("hr_role_assignments")
        .update({
          status: "revoked",
          revoked_by: user.id,
          revoked_at: new Date().toISOString(),
          revoke_reason: rejectionReason,
          updated_at: new Date().toISOString(),
        })
        .eq("promotion_id", id)
        .eq("status", "pending");
    }


    // Notify the HR user who created the promotion request.
    // Notification failure must not undo the CEO's decision.
    const hrNotificationTitle =
      decision === "approved"
        ? "Promotion Approved"
        : "Promotion Rejected";

    const hrNotificationMessage =
      decision === "approved"
        ? `Your promotion request for ${updatedPromotion.new_designation_name} has been approved by the CEO.`
        : `Your promotion request for ${updatedPromotion.new_designation_name} has been rejected by the CEO. Reason: ${rejectionReason}`;

    const { error: hrNotificationError } = await admin
      .from("notifications")
      .insert({
        employee_id: updatedPromotion.employee_id,
        recipient_user_id: promotion.created_by,
        title: hrNotificationTitle,
        message: hrNotificationMessage,
        type: "promotion",
        is_read: false,
      });

    if (hrNotificationError) {
      console.error(
        "[Promotion Decision] HR notification failed:",
        hrNotificationError.message
      );
    }

    // Notify the employee only when the CEO approves the promotion.
    if (decision === "approved") {
      const { data: employee, error: employeeError } = await admin
        .from("employees")
        .select("id, user_id")
        .eq("id", updatedPromotion.employee_id)
        .maybeSingle();

      if (employeeError || !employee) {
        console.error(
          "[Promotion Decision] Employee lookup for notification failed:",
          employeeError?.message ?? "Employee not found."
        );
      } else if (employee.user_id) {
        const effectiveDate = new Intl.DateTimeFormat("en-IN", {
          day: "2-digit",
          month: "long",
          year: "numeric",
          timeZone: "Asia/Kolkata",
        }).format(
          new Date(`${updatedPromotion.effective_date}T00:00:00+05:30`)
        );

        const { error: employeeNotificationError } = await admin
          .from("notifications")
          .insert({
            employee_id: employee.id,
            recipient_user_id: employee.user_id,
            title: "Promotion Approved",
            message: `Your promotion to ${updatedPromotion.new_designation_name} has been approved. Your new designation and revised salary will be effective from ${effectiveDate}.`,
            type: "promotion",
            is_read: false,
          });

        if (employeeNotificationError) {
          console.error(
            "[Promotion Decision] Employee notification failed:",
            employeeNotificationError.message
          );
        }
      } else {
        console.error(
          "[Promotion Decision] Employee has no linked HRM user account:",
          employee.id
        );
      }
    }

    return NextResponse.json({
      success: true,
      message:
        decision === "approved"
          ? "Promotion approved. It will take effect on its effective date."
          : "Promotion rejected successfully.",
      promotion: updatedPromotion,
    });
  } catch (error) {
    console.error("Promotion decision error:", error);

    const message =
      error &&
      typeof error === "object" &&
      "message" in error &&
      typeof error.message === "string" &&
      error.message.trim()
        ? error.message
        : "Failed to process promotion decision.";

    return NextResponse.json(
      { error: message },
      { status: 500 }
    );
  }
}
