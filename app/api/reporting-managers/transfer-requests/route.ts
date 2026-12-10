// Save as: src/app/api/reporting-managers/transfer-requests/route.ts
import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import {
  circularReportingGuard,
  insertNotifications,
  type NotificationRow,
  isOperationalEmployee,
  logAssignmentHistory,
  notifyEmployeesOfManagerChange,
} from "@/lib/reporting-manager-utils";

export const dynamic = "force-dynamic";

function fullName(emp: {
  first_name?: string | null;
  last_name?: string | null;
}) {
  return `${emp.first_name ?? ""} ${emp.last_name ?? ""}`.trim() || "Employee";
}

/**
 * PATCH body: { requestId: string, decision: "approve" | "reject", note?: string }
 * Only HR / CEO can decide a transfer request.
 */
export async function PATCH(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized." },
        { status: 401 }
      );
    }

    const admin = await createAdminClient();

    const { data: profile } = await admin
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    const role = String(profile?.role || "").toLowerCase();
    if (!["hr", "ceo"].includes(role)) {
      return NextResponse.json(
        { success: false, error: "Only HR or CEO can review transfer requests." },
        { status: 403 }
      );
    }

    const body = (await request.json()) as Record<string, unknown>;
    const requestId =
      typeof body.requestId === "string" ? body.requestId.trim() : "";
    const decision = body.decision;
    const note =
      typeof body.note === "string" ? body.note.trim().slice(0, 500) : null;

    if (!requestId || (decision !== "approve" && decision !== "reject")) {
      return NextResponse.json(
        { success: false, error: "requestId and a valid decision are required." },
        { status: 400 }
      );
    }

    const { data: transfer, error: transferError } = await admin
      .from("reporting_manager_transfer_requests")
      .select("id, employee_id, from_manager_id, to_manager_id, requested_by, status")
      .eq("id", requestId)
      .maybeSingle();

    if (transferError || !transfer) {
      return NextResponse.json(
        { success: false, error: "Transfer request not found." },
        { status: 404 }
      );
    }

    if (transfer.status !== "pending") {
      return NextResponse.json(
        { success: false, error: "This request has already been reviewed." },
        { status: 409 }
      );
    }

    const reviewedAt = new Date().toISOString();

    /* ---------------------------- REJECT ---------------------------- */
    if (decision === "reject") {
      const { error: rejectError } = await admin
        .from("reporting_manager_transfer_requests")
        .update({
          status: "rejected",
          reviewed_by: user.id,
          reviewed_at: reviewedAt,
          review_note: note,
        })
        .eq("id", transfer.id)
        .eq("status", "pending");

      if (rejectError) {
        console.error("Transfer request reject error:", rejectError);
        return NextResponse.json(
          { success: false, error: "Failed to reject the request." },
          { status: 500 }
        );
      }

      await insertNotifications(admin, [
        {
          recipient_user_id: transfer.requested_by,
          employee_id: transfer.employee_id,
          title: "Transfer Request Rejected",
          message: note
            ? `Your transfer request was rejected: ${note}`
            : "Your transfer request was rejected by HR/CEO.",
          type: "manager_unassignment",
        },
      ]);

      return NextResponse.json({
        success: true,
        message: "Transfer request rejected.",
      });
    }

    /* ---------------------------- APPROVE --------------------------- */
    const [{ data: employee }, { data: newManager }] = await Promise.all([
      admin
        .from("employees")
        .select(
          "id, user_id, employee_id, first_name, last_name, status, reporting_manager_id"
        )
        .eq("id", transfer.employee_id)
        .maybeSingle(),
      admin
        .from("employees")
        .select(
          "id, user_id, first_name, last_name, status, is_reporting_manager"
        )
        .eq("id", transfer.to_manager_id)
        .maybeSingle(),
    ]);

    if (!employee || !newManager) {
      return NextResponse.json(
        { success: false, error: "Employee or manager no longer exists." },
        { status: 404 }
      );
    }

    if (!isOperationalEmployee(employee.status)) {
      return NextResponse.json(
        {
          success: false,
          error: "This employee is no longer Active or On Notice. Reject the request.",
        },
        { status: 400 }
      );
    }

    if (
      newManager.is_reporting_manager !== true ||
      !newManager.user_id ||
      !isOperationalEmployee(newManager.status)
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "The requesting manager is no longer an Active Reporting Manager. Reject the request.",
        },
        { status: 400 }
      );
    }

    if (employee.id === newManager.id) {
      return NextResponse.json(
        { success: false, error: "An employee cannot be their own Reporting Manager." },
        { status: 400 }
      );
    }

    const circularResponse = await circularReportingGuard(admin, newManager.id, [
      employee.id,
    ]);
    if (circularResponse) return circularResponse;

    const previousManagerId = employee.reporting_manager_id ?? null;

    const { error: updateError } = await admin
      .from("employees")
      .update({ reporting_manager_id: newManager.id })
      .eq("id", employee.id);

    if (updateError) {
      console.error("Transfer approval update error:", updateError);
      return NextResponse.json(
        { success: false, error: "Failed to apply the transfer." },
        { status: 500 }
      );
    }

    await admin
      .from("reporting_manager_transfer_requests")
      .update({
        status: "approved",
        reviewed_by: user.id,
        reviewed_at: reviewedAt,
        review_note: note,
      })
      .eq("id", transfer.id);

    await logAssignmentHistory(admin, [
      {
        employee_id: employee.id,
        previous_manager_id: previousManagerId,
        new_manager_id: newManager.id,
        action: "transfer_approved",
        changed_by: user.id,
        note,
      },
    ]);

    // Notify new manager, previous manager and the employee.
    const employeeLabel = fullName(employee);
    const notifications: NotificationRow[] = [
      {
        recipient_user_id: newManager.user_id,
        employee_id: employee.id,
        title: "Transfer Request Approved",
        message: `${employeeLabel} has been transferred to your team.`,
        type: "manager_assignment",
      },
    ];

    if (previousManagerId && previousManagerId !== newManager.id) {
      const { data: previousManager } = await admin
        .from("employees")
        .select("user_id")
        .eq("id", previousManagerId)
        .maybeSingle();

      notifications.push({
        recipient_user_id: previousManager?.user_id ?? null,
        employee_id: employee.id,
        title: "Team Member Transferred",
        message: `${employeeLabel} has been transferred to another reporting manager.`,
        type: "manager_unassignment",
      });
    }

    await insertNotifications(admin, notifications);

    await notifyEmployeesOfManagerChange(admin, {
      employees: [{ id: employee.id, user_id: employee.user_id }],
      managerName: fullName(newManager),
      action: "assigned",
    });

    return NextResponse.json({
      success: true,
      message: "Transfer approved and applied.",
    });
  } catch (error: unknown) {
    console.error("Transfer request PATCH error:", error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error ? error.message : "Unexpected server error.",
      },
      { status: 500 }
    );
  }
}