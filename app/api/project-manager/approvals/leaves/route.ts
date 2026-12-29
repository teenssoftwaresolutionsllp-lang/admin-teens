
import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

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

    // 3. Get projects created by this Project Manager.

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
          success: true,
          requests: [],
          total: 0,
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate",
          },
        }
      );
    }

    // 4. Get normal employees assigned directly to these projects.

    const { data: projectEmployees, error: employeeError } = await admin
      .from("employees")
      .select(
        "id, first_name, last_name, email, designation"
      )
      .in("project_id", projectIds);

    if (employeeError) {
      console.error("Project employees lookup failed:", employeeError);
      throw employeeError;
    }

    // 5. Get active Reporting Manager assignments.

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
      .filter((id): id is string => Boolean(id));

    // 6. Fetch Reporting Manager employee details.

    let reportingManagers: {
      id: string;
      first_name: string | null;
      last_name: string | null;
      email: string | null;
      designation: string | null;
    }[] = [];

    if (reportingManagerIds.length > 0) {
      const { data, error } = await admin
        .from("employees")
        .select(
          "id, first_name, last_name, email, designation"
        )
        .in("id", reportingManagerIds);

      if (error) {
        console.error(
          "Reporting Manager employee lookup failed:",
          error
        );
        throw error;
      }

      reportingManagers = data ?? [];
    }

    // 7. Combine employees and Reporting Managers.

    const employeeMap = new Map<
      string,
      {
        id: string;
        first_name: string | null;
        last_name: string | null;
        email: string | null;
        designation: string | null;
      }
    >();

    for (const employee of projectEmployees ?? []) {
      employeeMap.set(employee.id, employee);
    }

    for (const employee of reportingManagers) {
      employeeMap.set(employee.id, employee);
    }

    const employees = Array.from(employeeMap.values());

    const employeeIds = employees.map((employee) => employee.id);

    if (employeeIds.length === 0) {
      return NextResponse.json(
        {
          success: true,
          requests: [],
          total: 0,
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate",
          },
        }
      );
    }

    // 8. Fetch leave requests for both employee groups.

    const { data: requests, error: leaveError } = await admin
      .from("leave_requests")
      .select("*")
      .in("employee_id", employeeIds)
      .order("created_at", { ascending: false });

    if (leaveError) {
      console.error("Leave requests lookup failed:", leaveError);
      throw leaveError;
    }

    // 9. Format response for the approvals frontend.

    const formattedRequests = (requests ?? []).map((leave) => {
      const employee = employeeMap.get(leave.employee_id);

      const employeeName = employee
        ? [
            employee.first_name,
            employee.last_name,
          ]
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

        employee_code:
          leave.employee_code ??
          employee?.id ??
          "",

        request_type: "Leave",

        start_date: leave.start_date ?? null,

        end_date: leave.end_date ?? null,

        total_days:
          leave.total_days ??
          leave.totalDays ??
          leave.days ??
          0,
      };
    });

    // 10. Return requests.

    return NextResponse.json(
      {
        success: true,
        requests: formattedRequests,
        total: formattedRequests.length,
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
