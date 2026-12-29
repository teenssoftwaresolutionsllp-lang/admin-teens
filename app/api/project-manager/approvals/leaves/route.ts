
import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type EmployeeDetails = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  designation: string | null;
};

function emptyResponse() {
  return NextResponse.json(
    {
      success: true,
      requests: [],
      total: 0,
      counts: {
        pending: 0,
        approved: 0,
        rejected: 0,
      },
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
}

export async function GET() {
  try {
    // 1. Authenticate user.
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

    // 2. Validate Project Manager.
    const { data: manager, error: managerError } = await admin
      .from("employees")
      .select("id, designation, status")
      .eq("user_id", user.id)
      .maybeSingle();

    if (managerError) throw managerError;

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

    // 3. Get projects created by this Project Manager.
    const { data: projects, error: projectError } = await admin
      .from("projects")
      .select("id")
      .eq("created_by_employee_id", manager.id);

    if (projectError) throw projectError;

    const projectIds = [
      ...new Set((projects ?? []).map((project) => project.id)),
    ];

    if (projectIds.length === 0) {
      return emptyResponse();
    }

    // 4. Get employees directly assigned to these projects.
    const { data: projectEmployees, error: employeeError } = await admin
      .from("employees")
      .select("id, first_name, last_name, email, designation")
      .in("project_id", projectIds);

    if (employeeError) throw employeeError;

    // 5. Get active Reporting Manager assignments.
    const {
      data: reportingManagerAssignments,
      error: assignmentError,
    } = await admin
      .from("project_reporting_managers")
      .select("reporting_manager_employee_id")
      .in("project_id", projectIds)
      .eq("is_active", true);

    if (assignmentError) throw assignmentError;

    const reportingManagerIds = [
      ...new Set(
        (reportingManagerAssignments ?? [])
          .map((assignment) => assignment.reporting_manager_employee_id)
          .filter((id): id is string => Boolean(id))
      ),
    ];

    // 6. Fetch Reporting Manager details.
    let reportingManagers: EmployeeDetails[] = [];

    if (reportingManagerIds.length > 0) {
      const { data, error } = await admin
        .from("employees")
        .select("id, first_name, last_name, email, designation")
        .in("id", reportingManagerIds);

      if (error) throw error;

      reportingManagers = data ?? [];
    }

    // 7. Combine project employees and Reporting Managers.
    const employeeMap = new Map<string, EmployeeDetails>();

    for (const employee of projectEmployees ?? []) {
      employeeMap.set(employee.id, employee);
    }

    for (const employee of reportingManagers) {
      employeeMap.set(employee.id, employee);
    }

    const employeeIds = Array.from(employeeMap.keys());

    if (employeeIds.length === 0) {
      return emptyResponse();
    }

    // 8. Fetch only actual leave requests from Supabase.
    const { data: leaveRequests, error: leaveError } = await admin
      .from("leave_requests")
      .select("*")
      .in("employee_id", employeeIds)
      .order("created_at", { ascending: false });

    if (leaveError) throw leaveError;

    // 9. Format database records without generating dummy records.
    const formattedRequests = (leaveRequests ?? []).map((leave) => {
      const employee = employeeMap.get(leave.employee_id);

      const employeeName = employee
        ? [employee.first_name, employee.last_name]
            .filter(Boolean)
            .join(" ")
            .trim()
        : "";

      return {
        ...leave,
        employee: employee ?? null,
        employee_id: leave.employee_id,
        employee_name: employeeName || "Unknown Employee",
        employee_email: employee?.email ?? "",
        employee_code: leave.employee_code ?? employee?.id ?? "",
        request_type: "Leave",
        start_date: leave.start_date ?? null,
        end_date: leave.end_date ?? null,
        total_days:
          leave.total_days ??
          leave.totalDays ??
          leave.days ??
          0,
        status: leave.status,
      };
    });

    // 10. Calculate counts from actual database statuses.
    const normalizedStatus = (status: unknown): string =>
      typeof status === "string"
        ? status.trim().toLowerCase()
        : "";

    const counts = {
      pending: formattedRequests.filter((leave) =>
        ["pending", "pending_manager", "pending_project_manager"].includes(
          normalizedStatus(leave.status)
        )
      ).length,

      approved: formattedRequests.filter(
        (leave) => normalizedStatus(leave.status) === "approved"
      ).length,

      rejected: formattedRequests.filter(
        (leave) => normalizedStatus(leave.status) === "rejected"
      ).length,
    };

    // 11. Return actual requests.
    return NextResponse.json(
      {
        success: true,
        requests: formattedRequests,
        total: formattedRequests.length,
        counts,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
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
