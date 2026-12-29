
import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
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

    if (!["approve", "reject"].includes(action || "")) {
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

    // 6. Get employees directly assigned to these projects.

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
      .filter((employeeId): employeeId is string => Boolean(employeeId));

    // 8. Combine both employee groups without duplicates.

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

    // 10. Check whether the request is pending.

    const currentStatus = wfh.status?.trim().toLowerCase();

    if (!["pending", "pending_manager"].includes(currentStatus || "")) {
      return NextResponse.json(
        {
          success: false,
          error: `WFH request is not pending. Current status: ${wfh.status}`,
        },
        { status: 409 }
      );
    }

    // 11. Prepare update data.

    const reviewedAt = new Date().toISOString();

    const updateData =
      action === "approve"
        ? {
            status: "approved",
            reviewed_by: manager.id,
            reviewed_at: reviewedAt,
            rejection_reason: null,
          }
        : {
            status: "rejected",
            reviewed_by: manager.id,
            reviewed_at: reviewedAt,
            rejection_reason: reason,
          };

    // 12. Update only if the request is still pending.
    // This prevents duplicate processing.

    const { data: updatedRequest, error: updateError } = await admin
      .from("wfh_requests")
      .update(updateData)
      .eq("id", id)
      .in("status", ["pending", "pending_manager"])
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

    // 13. Return success response.

    return NextResponse.json(
      {
        success: true,
        message:
          action === "approve"
            ? "WFH request approved successfully."
            : "WFH request rejected successfully.",
        request: updatedRequest,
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
