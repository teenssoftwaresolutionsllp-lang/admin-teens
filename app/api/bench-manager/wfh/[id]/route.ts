import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";
import {
  getAuthFailureStatus,
  getAuthFailureMessage,
} from "@/lib/supabase-auth-error";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

type WFHReviewBody = {
  status?: string;
  rejectionReason?: string;
};

export async function PATCH(
  request: Request,
  { params }: RouteContext
) {
  try {
    // =========================================
    // 1. AUTHENTICATE MANAGER
    // =========================================

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      const status = getAuthFailureStatus(authError);

      return NextResponse.json(
        { error: getAuthFailureMessage(status) },
        { status }
      );
    }

    const admin = await createAdminClient();

    // =========================================
    // 2. VALIDATE WFH REQUEST ID
    // =========================================

    const { id } = await params;

    if (
      !id ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    ) {
      return NextResponse.json(
        { error: "Invalid WFH request ID." },
        { status: 400 }
      );
    }

    // =========================================
    // 3. READ MANAGER ACTION
    // =========================================

    let body: WFHReviewBody;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const newStatus = body.status?.trim().toLowerCase();

    if (!["approved", "rejected"].includes(newStatus ?? "")) {
      return NextResponse.json(
        { error: "Invalid WFH review status." },
        { status: 400 }
      );
    }

    const rejectionReason =
      typeof body.rejectionReason === "string"
        ? body.rejectionReason.trim()
        : "";

    if (newStatus === "rejected" && !rejectionReason) {
      return NextResponse.json(
        { error: "Please provide a rejection reason." },
        { status: 400 }
      );
    }

    if (rejectionReason.length > 1000) {
      return NextResponse.json(
        { error: "Rejection reason cannot exceed 1000 characters." },
        { status: 400 }
      );
    }

    // =========================================
    // 4. FIND MANAGER EMPLOYEE RECORD
    // =========================================

    const { data: manager, error: managerError } = await admin
      .from("employees")
      .select(
        "id, user_id, first_name, last_name, is_bench_manager"
      )
      .eq("user_id", user.id)
      .maybeSingle();

    if (managerError) {
      console.error("WFH manager lookup error:", managerError);

      return NextResponse.json(
        { error: "Unable to verify manager account." },
        { status: 500 }
      );
    }

    if (!manager) {
      return NextResponse.json(
        { error: "Manager employee record not found." },
        { status: 403 }
      );
    }

    if (manager.is_bench_manager !== true) {
      return NextResponse.json(
        { error: "You are not authorized to review WFH requests." },
        { status: 403 }
      );
    }

    // =========================================
    // 5. FIND WFH REQUEST
    // =========================================

    const { data: wfhRequest, error: requestError } = await admin
      .from("wfh_requests")
      .select("id, employee_id, request_date, reason, status")
      .eq("id", id)
      .maybeSingle();

    if (requestError) {
      console.error("WFH request lookup error:", requestError);

      return NextResponse.json(
        { error: "Unable to find WFH request." },
        { status: 500 }
      );
    }

    if (!wfhRequest) {
      return NextResponse.json(
        { error: "WFH request not found." },
        { status: 404 }
      );
    }

    // =========================================
    // 6. VERIFY BENCH MANAGER TEAM EMPLOYEE
    // =========================================

    const { data: employee, error: employeeError } = await admin
      .from("employees")
      .select(
        "id, user_id, first_name, last_name, reporting_manager_id, is_reporting_manager, is_manager, is_bench_manager"
      )
      .eq("id", wfhRequest.employee_id)
      .is("reporting_manager_id", null)
      .or("is_reporting_manager.is.null,is_reporting_manager.eq.false")
      .or("is_manager.is.null,is_manager.eq.false")
      .or("is_bench_manager.is.null,is_bench_manager.eq.false")
      .maybeSingle();

    if (employeeError) {
      console.error("WFH employee lookup error:", employeeError);

      return NextResponse.json(
        { error: "Unable to verify employee." },
        { status: 500 }
      );
    }

    if (!employee) {
      return NextResponse.json(
        { error: "Employee record not found." },
        { status: 404 }
      );
    }

    if (employee.reporting_manager_id !== null) {
      return NextResponse.json(
        {
          error: "This employee is not assigned to the Bench Manager team.",
        },
        { status: 403 }
      );
    }

    // =========================================
    // 7. CHECK CURRENT REQUEST STATUS
    // =========================================

    if (wfhRequest.status !== "pending_manager") {
      return NextResponse.json(
        {
          error:
            "This WFH request has already been reviewed or is no longer pending manager approval.",
        },
        { status: 409 }
      );
    }

    // =========================================
    // 8. UPDATE WFH REQUEST
    //
    // Manager approves -> approved
    // Manager rejects  -> rejected
    // No HR approval
    // =========================================

    const { data: updatedRequest, error: updateError } = await admin
      .from("wfh_requests")
      .update({
        status: newStatus,
      })
      .eq("id", id)
      .in("status", ["pending", "pending_manager"])
      .select("*")
      .maybeSingle();

    if (updateError) {
      console.error("WFH update error:", updateError);

      return NextResponse.json(
        { error: "Unable to update WFH request." },
        { status: 500 }
      );
    }

    if (!updatedRequest) {
      return NextResponse.json(
        {
          error:
            "This WFH request was already processed. Please refresh the page.",
        },
        { status: 409 }
      );
    }

    // =========================================
    // 9. PREPARE EMPLOYEE DETAILS
    // =========================================

    const employeeName =
      `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim() ||
      "Employee";

    const requestDate = wfhRequest.request_date;

    // =========================================
    // 10. SEND NOTIFICATION TO EMPLOYEE
    // =========================================

    if (!employee.user_id) {
      console.error(
        "Employee has no linked user account:",
        employee.id
      );

      return NextResponse.json({
        success: true,
        message:
          `WFH request ${newStatus} successfully, but employee notification could not be sent because the employee account is not linked.`,
        request: updatedRequest,
      });
    }

    const isApproved = newStatus === "approved";

    const notificationTitle = isApproved
      ? "WFH Request Approved"
      : "WFH Request Rejected";

    const notificationMessage = isApproved
      ? `Your WFH request for ${requestDate} has been approved by your Bench manager.`
      : `Your WFH request for ${requestDate} was rejected by your Bench manager. Reason: ${rejectionReason}`;

    const { error: notificationError } = await admin
      .from("notifications")
      .insert({
        recipient_user_id: employee.user_id,
        employee_id: employee.id,
        title: notificationTitle,
        message: notificationMessage,
        type: "wfh",
        is_read: false,
      });

    if (notificationError) {
      console.error(
        "WFH employee notification error:",
        notificationError
      );
    }

    // =========================================
    // 11. RETURN RESPONSE
    // =========================================

    return NextResponse.json({
      success: true,
      message: notificationError
        ? `WFH request ${newStatus} successfully, but employee notification could not be sent.`
        : isApproved
          ? "WFH request approved successfully. Employee has been notified."
          : "WFH request rejected successfully. Employee has been notified.",
      request: updatedRequest,
    });
  } catch (error) {
    console.error("Bench Manager WFH PATCH error:", error);

    return NextResponse.json(
      { error: "Internal server error." },
      { status: 500 }
    );
  }
}
