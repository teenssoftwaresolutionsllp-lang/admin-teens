
import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

type ApiError = {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
};

export async function PATCH(
  request: NextRequest,
  context: RouteContext
) {
  try {
    // 1. Get leave request ID.
    const { id } = await context.params;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Leave request ID is required." },
        { status: 400 }
      );
    }

    // 2. Authenticate Project Manager.
    const supabase = await createClient();
    const admin = await createAdminClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        {
          success: false,
          error: "Unauthorized. Please log in again.",
        },
        { status: 401 }
      );
    }

    // 3. Validate Project Manager.
    const { data: manager, error: managerError } = await admin
      .from("employees")
      .select("id, designation, status")
      .eq("user_id", user.id)
      .maybeSingle();

    if (managerError) throw managerError;

    if (!manager) {
      return NextResponse.json(
        { success: false, error: "Employee record not found." },
        { status: 404 }
      );
    }

    if (
      manager.designation?.trim().toLowerCase() !== "manager" ||
      manager.status?.trim().toLowerCase() !== "active"
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Project Manager access required.",
        },
        { status: 403 }
      );
    }

    // 4. Read action and rejection reason.
    let body: {
      action?: string;
      reason?: string;
    };

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid request body." },
        { status: 400 }
      );
    }

    const action = body.action?.trim().toLowerCase();
    const reason = body.reason?.trim() || null;

    if (action !== "approve" && action !== "reject") {
      return NextResponse.json(
        {
          success: false,
          error: "Action must be approve or reject.",
        },
        { status: 400 }
      );
    }

    if (action === "reject" && !reason) {
      return NextResponse.json(
        {
          success: false,
          error: "Rejection reason is required.",
        },
        { status: 400 }
      );
    }

    if (reason && reason.length > 1000) {
      return NextResponse.json(
        {
          success: false,
          error: "Rejection reason cannot exceed 1000 characters.",
        },
        { status: 400 }
      );
    }

    // 5. Get projects created by this Project Manager.
    const { data: projects, error: projectError } = await admin
      .from("projects")
      .select("id")
      .eq("created_by_employee_id", manager.id);

    if (projectError) throw projectError;

    const projectIds = [
      ...new Set((projects ?? []).map((project) => project.id)),
    ];

    if (projectIds.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "No projects found for this Project Manager.",
        },
        { status: 403 }
      );
    }

    // 6. Get employees assigned to these projects.
    const { data: projectEmployees, error: employeeError } =
      await admin
        .from("employees")
        .select("id")
        .in("project_id", projectIds);

    if (employeeError) throw employeeError;

    // 7. Get Reporting Managers assigned to these projects.
    const {
      data: reportingManagerAssignments,
      error: assignmentError,
    } = await admin
      .from("project_reporting_managers")
      .select("reporting_manager_employee_id")
      .in("project_id", projectIds)
      .eq("is_active", true);

    if (assignmentError) throw assignmentError;

    const reportingManagerIds = (
      reportingManagerAssignments ?? []
    )
      .map((assignment) => assignment.reporting_manager_employee_id)
      .filter((employeeId): employeeId is string =>
        Boolean(employeeId)
      );

    // 8. Combine employee IDs.
    const employeeIds = [
      ...new Set([
        ...(projectEmployees ?? []).map((employee) => employee.id),
        ...reportingManagerIds,
      ]),
    ];

    if (employeeIds.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "No employees are assigned to your projects.",
        },
        { status: 403 }
      );
    }

    // 9. Find leave request and verify access.
    const { data: leave, error: leaveError } = await admin
      .from("leave_requests")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (leaveError) throw leaveError;

    if (!leave || !employeeIds.includes(leave.employee_id)) {
      return NextResponse.json(
        {
          success: false,
          error: "Leave request not found or access denied.",
        },
        { status: 404 }
      );
    }

    // 10. Only pending requests can be processed.
    const allowedStatuses = ["pending", "pending_manager"];

    if (!allowedStatuses.includes(leave.status)) {
      return NextResponse.json(
        {
          success: false,
          error: `This leave request cannot be processed. Current status: ${leave.status}`,
        },
        { status: 409 }
      );
    }

    // 11. Prepare final Manager decision.
    const reviewedAt = new Date().toISOString();

    const updateData =
      action === "approve"
        ? {
            status: "approved",
            manager_reviewed_by: user.id,
            manager_reviewed_at: reviewedAt,
            manager_rejection_reason: null,
          }
        : {
            status: "rejected",
            manager_reviewed_by: user.id,
            manager_reviewed_at: reviewedAt,
            manager_rejection_reason: reason,
          };

    // 12. Update leave request directly.
    const { data: updatedLeave, error: updateError } = await admin
      .from("leave_requests")
      .update(updateData)
      .eq("id", id)
      .in("status", allowedStatuses)
      .select("*")
      .maybeSingle();

    if (updateError) {
      console.error("Leave request update failed:", updateError);
      throw updateError;
    }

    if (!updatedLeave) {
      return NextResponse.json(
        {
          success: false,
          error:
            "This leave request has already been processed. Please refresh the page.",
        },
        { status: 409 }
      );
    }

    // 13. Prepare notification messages.
    const decision =
      action === "approve" ? "approved" : "rejected";

    const employeeTitle =
      action === "approve"
        ? "Leave Request Approved"
        : "Leave Request Rejected";

    const employeeMessage =
      action === "approve"
        ? `Your leave request (${id}) has been approved by the Project Manager.`
        : `Your leave request (${id}) has been rejected by the Project Manager. Reason: ${reason}`;

    const hrTitle =
      action === "approve"
        ? "Leave Request Approved by Project Manager"
        : "Leave Request Rejected by Project Manager";

    const hrMessage =
      `Leave request (${id}) has been ${decision} by the Project Manager.`;

    // 14. Send notification to the employee.
    let employeeNotificationSent = false;

    try {
      const { error: employeeNotificationError } = await admin
        .from("notifications")
        .insert({
          recipient_user_id: null,
          employee_id: leave.employee_id,
          title: employeeTitle,
          message: employeeMessage,
          type: action === "approve"
            ? "leave_approved"
            : "leave_rejected",
          is_read: false,
        });

      if (employeeNotificationError) {
        throw employeeNotificationError;
      }

      employeeNotificationSent = true;
    } catch (notificationError) {
      console.error(
        "Employee leave notification failed:",
        notificationError
      );
    }

    // 15. Find HR users and their employee records.
    let hrNotificationSent = false;

    try {
      const { data: hrProfiles, error: hrProfileError } =
        await admin
          .from("profiles")
          .select("id")
          .eq("role", "hr");

      if (hrProfileError) throw hrProfileError;

      const hrUserIds = [
        ...new Set(
          (hrProfiles ?? []).map((profile) => profile.id)
        ),
      ];

      if (hrUserIds.length > 0) {
        const { data: hrEmployees, error: hrEmployeeError } =
          await admin
            .from("employees")
            .select("id, user_id")
            .in("user_id", hrUserIds);

        if (hrEmployeeError) throw hrEmployeeError;

        const notificationRows = (hrEmployees ?? []).map(
          (hrEmployee) => ({
            recipient_user_id: hrEmployee.user_id,
            employee_id: hrEmployee.id,
            title: hrTitle,
            message: hrMessage,
            type: action === "approve"
              ? "leave_approved"
              : "leave_rejected",
            is_read: false,
          })
        );

        if (notificationRows.length > 0) {
          const { error: hrNotificationError } = await admin
            .from("notifications")
            .insert(notificationRows);

          if (hrNotificationError) {
            throw hrNotificationError;
          }

          hrNotificationSent = true;
        }
      }
    } catch (notificationError) {
      console.error(
        "HR leave notification failed:",
        notificationError
      );
    }

    // 16. Return response.
    return NextResponse.json(
      {
        success: true,
        message:
          action === "approve"
            ? "Leave request approved successfully."
            : "Leave request rejected successfully.",
        request: updatedLeave,
        employeeNotificationSent,
        hrNotificationSent,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (error) {
    console.error("Project Manager leave PATCH error:", error);

    const dbError = error as ApiError;

    return NextResponse.json(
      {
        success: false,
        error:
          dbError?.message ||
          "Failed to update leave request.",
        code: dbError?.code || null,
        details: dbError?.details || null,
        hint: dbError?.hint || null,
      },
      { status: 500 }
    );
  }
}
