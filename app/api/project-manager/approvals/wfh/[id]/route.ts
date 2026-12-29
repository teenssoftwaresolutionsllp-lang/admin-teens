
import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type RouteContext = {
  params: Promise<{ id: string }>;
};

type NotificationInsert = {
  recipient_user_id: string | null;
  employee_id: string | null;
  title: string;
  message: string;
  type: string;
  is_read: boolean;
};

export async function PATCH(
  request: NextRequest,
  context: RouteContext
) {
  try {
    // 1. Get WFH request ID.

    const { id } = await context.params;

    if (!id) {
      return NextResponse.json(
        {
          success: false,
          error: "WFH request ID is required.",
        },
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
          error: "Unauthorized.",
        },
        { status: 401 }
      );
    }

    // 3. Find Project Manager employee record.

    const { data: manager, error: managerError } = await admin
      .from("employees")
      .select("id, designation, status, user_id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (managerError) {
      console.error("Project Manager lookup failed:", managerError);
      throw managerError;
    }

    if (!manager) {
      return NextResponse.json(
        {
          success: false,
          error: "Employee record not found.",
        },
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

    // 4. Read and validate action.

    let body: {
      action?: string;
      reason?: string;
    };

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid request body.",
        },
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

    if (projectError) {
      console.error("Project lookup failed:", projectError);
      throw projectError;
    }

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

    const { data: projectEmployees, error: employeeError } = await admin
      .from("employees")
      .select("id")
      .in("project_id", projectIds);

    if (employeeError) {
      console.error("Project employees lookup failed:", employeeError);
      throw employeeError;
    }

    // 7. Get Reporting Managers assigned to these projects.

    const {
      data: reportingManagerAssignments,
      error: assignmentError,
    } = await admin
      .from("project_reporting_managers")
      .select("reporting_manager_employee_id")
      .in("project_id", projectIds)
      .eq("is_active", true);

    if (assignmentError) {
      console.error(
        "Reporting Manager assignment lookup failed:",
        assignmentError
      );
      throw assignmentError;
    }

    const reportingManagerIds = (
      reportingManagerAssignments ?? []
    )
      .map((assignment) => assignment.reporting_manager_employee_id)
      .filter(
        (employeeId): employeeId is string => Boolean(employeeId)
      );

    // 8. Combine employee IDs without duplicates.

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

    // 9. Find the WFH request.

    const { data: wfh, error: wfhError } = await admin
      .from("wfh_requests")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (wfhError) {
      console.error("WFH request lookup failed:", wfhError);
      throw wfhError;
    }

    if (!wfh || !employeeIds.includes(wfh.employee_id)) {
      return NextResponse.json(
        {
          success: false,
          error: "WFH request not found or access denied.",
        },
        { status: 404 }
      );
    }

    // 10. Check pending status.

    const currentStatus = wfh.status?.trim().toLowerCase();

    const pendingStatuses = [
      "pending",
      "pending_manager",
      "pending_project_manager",
    ];

    if (!pendingStatuses.includes(currentStatus || "")) {
      return NextResponse.json(
        {
          success: false,
          error: `WFH request is not pending. Current status: ${wfh.status}`,
        },
        { status: 409 }
      );
    }

    // 11. Prepare final approval or rejection.

    const reviewedAt = new Date().toISOString();

    const updateData =
      action === "approve"
        ? {
            status: "approved",
            reviewed_by: user.id,
            reviewed_at: reviewedAt,
            rejection_reason: null,
          }
        : {
            status: "rejected",
            reviewed_by: user.id,
            reviewed_at: reviewedAt,
            rejection_reason: reason,
          };

    // 12. Update the WFH request.
    // The update only succeeds if the request is still pending.

    const { data: updatedRequest, error: updateError } = await admin
      .from("wfh_requests")
      .update(updateData)
      .eq("id", id)
      .in("status", pendingStatuses)
      .select("*")
      .maybeSingle();

    if (updateError) {
      console.error("WFH request update failed:", updateError);
      throw updateError;
    }

    if (!updatedRequest) {
      return NextResponse.json(
        {
          success: false,
          error: "This WFH request has already been processed.",
        },
        { status: 409 }
      );
    }

    // 13. Get employee details for notifications.

    const { data: employee, error: employeeDetailsError } = await admin
      .from("employees")
      .select("id, first_name, last_name")
      .eq("id", wfh.employee_id)
      .maybeSingle();

    if (employeeDetailsError) {
      console.error(
        "WFH employee details lookup failed:",
        employeeDetailsError
      );
    }

    const employeeName = employee
      ? `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim()
      : "Employee";

    const isApproved = action === "approve";

    const notificationTitle = isApproved
      ? "WFH Request Approved"
      : "WFH Request Rejected";

    const employeeMessage = isApproved
      ? "Your work from home request has been approved by the Project Manager."
      : `Your work from home request has been rejected by the Project Manager. Reason: ${reason}`;

    const hrMessage = isApproved
      ? `${employeeName}'s work from home request has been approved by the Project Manager.`
      : `${employeeName}'s work from home request has been rejected by the Project Manager. Reason: ${reason}`;

    // 14. Notify employee.

    let employeeNotificationSent = false;

    const employeeNotification: NotificationInsert = {
      recipient_user_id: null,
      employee_id: wfh.employee_id,
      title: notificationTitle,
      message: employeeMessage,
      type: isApproved ? "wfh_approved" : "wfh_rejected",
      is_read: false,
    };

    const {
      error: employeeNotificationError,
    } = await admin
      .from("notifications")
      .insert(employeeNotification);

    if (employeeNotificationError) {
      console.error(
        "Employee WFH notification failed:",
        employeeNotificationError
      );
    } else {
      employeeNotificationSent = true;
    }

    // 15. Find HR profiles.

    let hrNotificationSent = false;

    const { data: hrProfiles, error: hrProfilesError } = await admin
      .from("profiles")
      .select("id")
      .eq("role", "hr");

    if (hrProfilesError) {
      console.error("HR profile lookup failed:", hrProfilesError);
    } else {
      const hrUserIds = [
        ...new Set(
          (hrProfiles ?? [])
            .map((profile) => profile.id)
            .filter((profileId): profileId is string => Boolean(profileId))
        ),
      ];

      if (hrUserIds.length > 0) {
        // Find corresponding employee IDs where available.
        const { data: hrEmployees, error: hrEmployeesError } = await admin
          .from("employees")
          .select("id, user_id")
          .in("user_id", hrUserIds);

        if (hrEmployeesError) {
          console.error(
            "HR employee lookup failed:",
            hrEmployeesError
          );
        }

        const hrEmployeeMap = new Map(
          (hrEmployees ?? []).map((hrEmployee) => [
            hrEmployee.user_id,
            hrEmployee.id,
          ])
        );

        // Direct notifications are addressed to each HR profile.
        const hrNotifications: NotificationInsert[] = hrUserIds.map(
          (hrUserId) => ({
            recipient_user_id: hrUserId,
            employee_id: hrEmployeeMap.get(hrUserId) ?? null,
            title: notificationTitle,
            message: hrMessage,
            type: isApproved ? "wfh_approved" : "wfh_rejected",
            is_read: false,
          })
        );

        const { error: hrNotificationError } = await admin
          .from("notifications")
          .insert(hrNotifications);

        if (hrNotificationError) {
          console.error(
            "HR WFH notification failed:",
            hrNotificationError
          );
        } else {
          hrNotificationSent = true;
        }
      }
    }

    // 16. Return result.

    return NextResponse.json(
      {
        success: true,
        message: isApproved
          ? "WFH request approved successfully."
          : "WFH request rejected successfully.",
        request: updatedRequest,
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
    console.error("Project Manager WFH PATCH error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to update WFH request.",
      },
      { status: 500 }
    );
  }
}
