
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
    const { id } = await context.params;

    const supabase = await createClient();
    const admin = await createAdminClient();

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

    // Validate Project Manager account.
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
      manager.status?.toLowerCase() !== "active"
    ) {
      return NextResponse.json(
        { success: false, error: "Project Manager access required." },
        { status: 403 }
      );
    }

    // Read request body.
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

    // 1. Get projects created by this Project Manager.
    const { data: projects, error: projectError } = await admin
      .from("projects")
      .select("id")
      .eq("created_by_employee_id", manager.id);

    if (projectError) throw projectError;

    const projectIds = (projects || []).map((project) => project.id);

    if (projectIds.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "No projects found for this Manager.",
        },
        { status: 403 }
      );
    }

    // 2. Get employees assigned directly to these projects.
    const { data: projectEmployees, error: employeeError } = await admin
      .from("employees")
      .select("id")
      .in("project_id", projectIds);

    if (employeeError) throw employeeError;

    // 3. Get Reporting Managers assigned through project_reporting_managers.
    const { data: assignments, error: assignmentError } = await admin
      .from("project_reporting_managers")
      .select("reporting_manager_employee_id")
      .in("project_id", projectIds)
      .eq("is_active", true);

    if (assignmentError) throw assignmentError;

    const reportingManagerIds = (assignments || [])
      .map((assignment) => assignment.reporting_manager_employee_id)
      .filter(Boolean);

    // 4. Combine employee IDs.
    const employeeIds = [
      ...new Set([
        ...(projectEmployees || []).map((employee) => employee.id),
        ...reportingManagerIds,
      ]),
    ];

    if (employeeIds.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "No employees are assigned to your projects.",
        },
        { status: 404 }
      );
    }

    // 5. Verify that this leave request belongs to an employee
    // assigned to one of this Project Manager's projects.
    const { data: leave, error: leaveError } = await admin
      .from("leave_requests")
      .select("id, employee_id, status")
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

    // 6. Only pending_manager requests can be processed.
    if (leave.status !== "pending_manager") {
      return NextResponse.json(
        {
          success: false,
          error:
            `Leave request is not awaiting Manager approval. Current status: ${leave.status}`,
        },
        { status: 409 }
      );
    }

    // 7. Approve or reject.
    const updateData =
      action === "approve"
        ? {
            status: "pending_hr",
            manager_reviewed_by: manager.id,
            manager_reviewed_at: new Date().toISOString(),
            manager_rejection_reason: null,
          }
        : {
            status: "rejected",
            manager_reviewed_by: manager.id,
            manager_reviewed_at: new Date().toISOString(),
            manager_rejection_reason: reason,
          };

    const { data: updatedLeave, error: updateError } = await admin
      .from("leave_requests")
      .update(updateData)
      .eq("id", id)
      .eq("status", "pending_manager")
      .select("*")
      .maybeSingle();

    if (updateError) throw updateError;

    if (!updatedLeave) {
      return NextResponse.json(
        {
          success: false,
          error: "This leave request has already been processed.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      message:
        action === "approve"
          ? "Leave approved and forwarded to HR."
          : "Leave request rejected.",
      request: updatedLeave,
    });
  } catch (error) {
    console.error("Project Manager leave PATCH error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to update leave request.",
      },
      { status: 500 }
    );
  }
}
