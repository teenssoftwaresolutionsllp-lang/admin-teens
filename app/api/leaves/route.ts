
import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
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

    // 1. Get projects created by this Project Manager.
    const { data: projects, error: projectError } = await admin
      .from("projects")
      .select("id")
      .eq("created_by_employee_id", manager.id);

    if (projectError) throw projectError;

    const projectIds = (projects || []).map((project) => project.id);

    if (projectIds.length === 0) {
      return NextResponse.json({
        success: true,
        requests: [],
        total: 0,
      });
    }

    // 2. Get regular employees assigned directly to these projects.
    const { data: projectEmployees, error: employeeError } = await admin
      .from("employees")
      .select("id, first_name, last_name, email, designation")
      .in("project_id", projectIds);

    if (employeeError) throw employeeError;

    // 3. Get Reporting Managers assigned through project_reporting_managers.
    const { data: reportingManagerAssignments, error: assignmentError } =
      await admin
        .from("project_reporting_managers")
        .select("reporting_manager_employee_id")
        .in("project_id", projectIds)
        .eq("is_active", true);

    if (assignmentError) throw assignmentError;

    const reportingManagerIds = [
      ...new Set(
        (reportingManagerAssignments || [])
          .map((assignment) => assignment.reporting_manager_employee_id)
          .filter(Boolean)
      ),
    ];

    // 4. Fetch Reporting Manager employee details.
  type ReportingManager = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  designation: string | null;
};

let reportingManagers: ReportingManager[] = [];

if (reportingManagerIds.length > 0) {
  const { data, error } = await admin
    .from("employees")
    .select("id, first_name, last_name, email, designation")
    .in("id", reportingManagerIds);

  if (error) throw error;

  reportingManagers = (data ?? []) as ReportingManager[];
}

    // 5. Combine regular employees and Reporting Managers.
    const employeeMap = new Map();

    for (const employee of projectEmployees || []) {
      employeeMap.set(employee.id, employee);
    }

    for (const reportingManager of reportingManagers) {
      employeeMap.set(reportingManager.id, reportingManager);
    }

    const employeeIds = [...employeeMap.keys()];

    if (employeeIds.length === 0) {
      return NextResponse.json({
        success: true,
        requests: [],
        total: 0,
      });
    }

    // 6. Fetch leave requests for all employees in these projects.
    const { data: requests, error: leaveError } = await admin
      .from("leave_requests")
      .select("*")
      .in("employee_id", employeeIds)
      .order("created_at", { ascending: false });

    if (leaveError) throw leaveError;

    // 7. Attach employee information.
    const formattedRequests = (requests || []).map((request) => ({
      ...request,
      employee: employeeMap.get(request.employee_id) || null,
    }));

    return NextResponse.json({
      success: true,
      requests: formattedRequests,
      total: formattedRequests.length,
    });
  } catch (error) {
    console.error("Project Manager leave GET error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to fetch leave requests.",
      },
      { status: 500 }
    );
  }
}
