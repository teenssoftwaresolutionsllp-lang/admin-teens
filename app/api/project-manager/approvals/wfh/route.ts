
import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type EmployeeInfo = {
  id: string;
  employee_id: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  designation: string | null;
};

type ProjectEmployee = {
  id: string;
};

function normalizeStatus(status: string | null | undefined) {
  const value = String(status ?? "").trim().toLowerCase();

  if (
    value === "pending" ||
    value === "pending_manager" ||
    value === "pending_project_manager"
  ) {
    return "pending";
  }

  if (value === "approved") {
    return "approved";
  }

  if (value === "rejected") {
    return "rejected";
  }

  return null;
}

export async function GET() {
  try {
    // 1. Authenticate logged-in user.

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

    // 2. Verify Project Manager.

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
      String(manager.designation ?? "").trim().toLowerCase() !== "manager" ||
      String(manager.status ?? "").trim().toLowerCase() !== "active"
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
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate",
          },
        }
      );
    }

    // 4. Get employees assigned to these projects.

    const { data: projectEmployees, error: employeeError } = await admin
      .from("employees")
      .select(
        "id, employee_id, first_name, last_name, email, designation"
      )
      .in("project_id", projectIds);

    if (employeeError) {
      console.error("Project employee lookup failed:", employeeError);
      throw employeeError;
    }

    // 5. Get Reporting Managers assigned to these projects.

    const { data: assignments, error: assignmentError } = await admin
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

    const reportingManagerIds = [
      ...new Set(
        (assignments ?? [])
          .map((item) => item.reporting_manager_employee_id)
          .filter(
            (employeeId): employeeId is string => Boolean(employeeId)
          )
      ),
    ];

    let reportingManagers: EmployeeInfo[] = [];

    if (reportingManagerIds.length > 0) {
      const { data, error } = await admin
        .from("employees")
        .select(
          "id, employee_id, first_name, last_name, email, designation"
        )
        .in("id", reportingManagerIds);

      if (error) {
        console.error("Reporting Manager lookup failed:", error);
        throw error;
      }

      reportingManagers = (data ?? []) as EmployeeInfo[];
    }

    // 6. Combine project employees and Reporting Managers.

    const employeeMap = new Map<string, EmployeeInfo>();

    for (const employee of (projectEmployees ?? []) as EmployeeInfo[]) {
      employeeMap.set(employee.id, employee);
    }

    for (const employee of reportingManagers) {
      employeeMap.set(employee.id, employee);
    }

    const employeeIds = [...employeeMap.keys()];

    if (employeeIds.length === 0) {
      return NextResponse.json(
        {
          success: true,
          requests: [],
          total: 0,
        },
        {
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate",
          },
        }
      );
    }

    // 7. Fetch actual WFH requests from Supabase.

    const { data: wfhRequests, error: wfhError } = await admin
      .from("wfh_requests")
      .select("*")
      .in("employee_id", employeeIds)
      .order("created_at", { ascending: false });

    if (wfhError) {
      console.error("WFH request lookup failed:", wfhError);
      throw wfhError;
    }

    // 8. Format requests for the frontend.
    // Keep only pending, approved and rejected statuses.

    const formattedRequests = (wfhRequests ?? [])
      .map((request) => {
        const employee = employeeMap.get(request.employee_id);

        const employeeName =
          `${employee?.first_name ?? ""} ${employee?.last_name ?? ""}`.trim();

        const normalizedStatus = normalizeStatus(request.status);

        return {
          ...request,

          employee: employee ?? null,

          employee_id: request.employee_id,
          employee_name: employeeName || "Employee",
          employee_email: employee?.email ?? "",
          employee_code: employee?.employee_id ?? "",
          employee_designation: employee?.designation ?? "",

          request_type: "Work From Home",

          start_date: request.request_date ?? null,
          end_date: request.request_date ?? null,

          total_days: 1,

          normalized_status: normalizedStatus,
        };
      })
      .filter((request) => request.normalized_status !== null);

    // 9. Return real database records.

    return NextResponse.json(
      {
        success: true,
        requests: formattedRequests,
        total: formattedRequests.length,
        counts: {
          pending: formattedRequests.filter(
            (request) => request.normalized_status === "pending"
          ).length,
          approved: formattedRequests.filter(
            (request) => request.normalized_status === "approved"
          ).length,
          rejected: formattedRequests.filter(
            (request) => request.normalized_status === "rejected"
          ).length,
        },
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
      }
    );
  } catch (error) {
    console.error("Project Manager WFH GET error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to fetch WFH requests.",
      },
      { status: 500 }
    );
  }
}
