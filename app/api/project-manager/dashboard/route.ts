
import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

type ProjectStatus =
  | "In Progress"
  | "Planning"
  | "Completed"
  | "On Hold"
  | "Cancelled";

type AssignmentType = "manager" | "project" | "employee";

type ProjectRecord = {
  id: string;
  name: string | null;
  description: string | null;
  start_date: string | null;
  end_date: string | null;
  priority: string | null;
  status: string | null;
  created_at: string | null;
};

type ManagerAssignment = {
  id: string;
  project_id: string;
  reporting_manager_employee_id: string;
  is_active: boolean;
};

type EmployeeRecord = {
  id: string;
  project_id?: string | null;
  reporting_manager_id?: string | null;
  first_name: string | null;
  last_name: string | null;
  status: string | null;
  is_reporting_manager: boolean | null;
  exit_date?: string | null;
  planned_last_working_date?: string | null;
};

type PendingAssignment = {
  id: string;
  title: string;
  manager: string;
  date: string;
  type: AssignmentType;
};

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

function getProjectStatus(status: string | null): ProjectStatus {
  switch (status?.toLowerCase().trim()) {
    case "active":
    case "in_progress":
    case "in progress":
      return "In Progress";

    case "completed":
      return "Completed";

    case "on_hold":
    case "on hold":
      return "On Hold";

    case "cancelled":
    case "canceled":
      return "Cancelled";

    case "planning":
    default:
      return "Planning";
  }
}

function getTodayIndia(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function formatDate(date: string | null): string {
  if (!date) return "Not Set";

  const parsedDate = new Date(`${date}T00:00:00`);

  if (Number.isNaN(parsedDate.getTime())) {
    return "Not Set";
  }

  return parsedDate.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getFullName(
  firstName: string | null,
  lastName: string | null
): string {
  return `${firstName || ""} ${lastName || ""}`.trim() || "Unknown";
}

function getInitials(
  firstName: string | null,
  lastName: string | null
): string {
  const first = firstName?.trim().charAt(0) || "";
  const last = lastName?.trim().charAt(0) || "";

  return `${first}${last}`.toUpperCase() || "NA";
}

function isActiveEmployee(employee: EmployeeRecord): boolean {
  const status = employee.status?.toLowerCase().trim() || "";

  if (
    ["terminated", "inactive", "laid_off", "resigned"].includes(status)
  ) {
    return false;
  }

  if (status === "on_notice") {
    const lastWorkingDate =
      employee.planned_last_working_date || employee.exit_date;

    if (lastWorkingDate && lastWorkingDate < getTodayIndia()) {
      return false;
    }
  }

  return true;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }

  return String(error);
}

async function verifyProjectManager(userId: string, admin: any) {
  const { data, error } = await admin
    .from("employees")
    .select("id, user_id, is_manager")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;

  return data;
}

// --------------------------------------------------
// GET: PROJECT MANAGER DASHBOARD AND ASSIGNMENTS
// --------------------------------------------------

export async function GET() {
  try {
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        {
          success: false,
          message: "Unauthorized access.",
        },
        { status: 401 }
      );
    }

    const admin: any = await createAdminClient();

    const currentEmployee = await verifyProjectManager(user.id, admin);

    if (!currentEmployee || currentEmployee.is_manager !== true) {
      return NextResponse.json(
        {
          success: false,
          message: "Project Manager access required.",
        },
        { status: 403 }
      );
    }

    // Fetch Reporting Managers.
    const { data: managerData, error: managerError } = await admin
      .from("employees")
      .select(
        "id, first_name, last_name, status, exit_date, planned_last_working_date, is_reporting_manager"
      )
      .eq("is_reporting_manager", true);

    if (managerError) throw managerError;

    const activeReportingManagers: EmployeeRecord[] = (
      (managerData || []) as EmployeeRecord[]
    ).filter(isActiveEmployee);

    // Fetch projects.
    const { data: projectData, error: projectError } = await admin
      .from("projects")
      .select(
        "id, name, description, start_date, end_date, priority, status, created_at"
      )
      .order("created_at", { ascending: false });

    if (projectError) throw projectError;

    const projects: ProjectRecord[] = projectData || [];

    const reportingManagers = activeReportingManagers.map((manager) => ({
      id: manager.id,
      name: getFullName(manager.first_name, manager.last_name),
      initials: getInitials(manager.first_name, manager.last_name),
      projects: 0,
      employees: 0,
      workload: null,
      color: "blue",
    }));

    if (projects.length === 0) {
      return NextResponse.json({
        success: true,
        statistics: {
          totalProjects: 0,
          activeProjects: 0,
          totalReportingManagers: activeReportingManagers.length,
          totalProjectEmployees: 0,
          unassignedProjects: 0,
        },
        projects: [],
        reportingManagers,
        assignments: [],
      });
    }

    const projectIds = projects.map((project) => project.id);

    // Fetch active project-to-Reporting-Manager assignments.
    const { data: assignmentData, error: assignmentError } = await admin
      .from("project_reporting_managers")
      .select(
        "id, project_id, reporting_manager_employee_id, is_active"
      )
      .in("project_id", projectIds)
      .eq("is_active", true);

    if (assignmentError) throw assignmentError;

    const assignments: ManagerAssignment[] = assignmentData || [];

    // Fetch employees belonging to these projects.
    const { data: employeeData, error: employeesError } = await admin
      .from("employees")
      .select(
        "id, project_id, reporting_manager_id, first_name, last_name, status, is_reporting_manager, exit_date, planned_last_working_date"
      )
      .in("project_id", projectIds);

    if (employeesError) throw employeesError;

    const allEmployees: EmployeeRecord[] = employeeData || [];
    const activeEmployees = allEmployees.filter(isActiveEmployee);

    // Build project overview.
    const projectOverview = projects.map((project, index) => {
      const projectAssignments = assignments.filter(
        (assignment) => assignment.project_id === project.id
      );

      const projectEmployees = activeEmployees.filter(
        (employee) =>
          employee.project_id === project.id &&
          employee.is_reporting_manager !== true
      );

      const assignedManagers = projectAssignments
        .map((assignment) => {
          const manager = activeReportingManagers.find(
            (item) =>
              item.id === assignment.reporting_manager_employee_id
          );

          return manager
            ? getFullName(manager.first_name, manager.last_name)
            : null;
        })
        .filter((name): name is string => Boolean(name));

      const managerIds = projectAssignments
        .filter((assignment) =>
          activeReportingManagers.some(
            (manager) =>
              manager.id === assignment.reporting_manager_employee_id
          )
        )
        .map((assignment) => assignment.reporting_manager_employee_id);

      return {
        id: project.id,
        code: `PRJ-${String(projects.length - index).padStart(3, "0")}`,
        name: project.name || "Untitled Project",
        description: project.description || "",
        startDate: formatDate(project.start_date),
        manager: assignedManagers.length
          ? assignedManagers.join(", ")
          : "Not Assigned",
        managerIds,
        employees: projectEmployees.length,
        progress: 0,
        priority: project.priority || "medium",
        status: getProjectStatus(project.status),
        dueDate: formatDate(project.end_date),
      };
    });

    // Build Reporting Manager statistics.
    const reportingManagerStats = activeReportingManagers.map((manager) => {
      const managerAssignments = assignments.filter(
        (assignment) =>
          assignment.reporting_manager_employee_id === manager.id
      );

      const managerProjectIds = [
        ...new Set(
          managerAssignments.map((assignment) => assignment.project_id)
        ),
      ];

      const managerEmployees = activeEmployees.filter(
        (employee) =>
          employee.reporting_manager_id === manager.id &&
          employee.is_reporting_manager !== true &&
          typeof employee.project_id === "string" &&
          managerProjectIds.includes(employee.project_id)
      );

      return {
        id: manager.id,
        name: getFullName(manager.first_name, manager.last_name),
        initials: getInitials(manager.first_name, manager.last_name),
        projects: managerProjectIds.length,
        employees: managerEmployees.length,
        workload: null,
        color: "blue",
      };
    });

    // Build actual project assignments and pending allocations.
    const assignmentRows: PendingAssignment[] = [];

    for (const assignment of assignments) {
      const project = projects.find(
        (item) => item.id === assignment.project_id
      );

      const manager = activeReportingManagers.find(
        (item) => item.id === assignment.reporting_manager_employee_id
      );

      if (!project || !manager) continue;

      assignmentRows.push({
        id: assignment.id,
        title: project.name || "Untitled Project",
        manager: getFullName(manager.first_name, manager.last_name),
        date: formatDate(project.start_date),
        type: "project",
      });
    }

    for (const project of projects) {
      const projectAssignments = assignments.filter(
        (assignment) => assignment.project_id === project.id
      );

      const projectEmployees = activeEmployees.filter(
        (employee) =>
          employee.project_id === project.id &&
          employee.is_reporting_manager !== true
      );

      if (projectAssignments.length === 0) {
        assignmentRows.push({
          id: `${project.id}-manager`,
          title: project.name || "Untitled Project",
          manager: "Reporting Manager required",
          date: formatDate(project.end_date),
          type: "manager",
        });
      }

      if (projectEmployees.length === 0) {
        assignmentRows.push({
          id: `${project.id}-employee`,
          title: project.name || "Untitled Project",
          manager: "Employee allocation pending",
          date: formatDate(project.end_date),
          type: "employee",
        });
      }
    }

    const totalProjects = projects.length;

    const activeProjects = projectOverview.filter(
      (project) =>
        project.managerIds.length > 0 &&
        project.status === "In Progress"
    ).length;

    const totalProjectEmployees = activeEmployees.filter(
      (employee) => employee.is_reporting_manager !== true
    ).length;

    const unassignedProjects = projects.filter(
      (project) =>
        !assignments.some(
          (assignment) => assignment.project_id === project.id
        )
    ).length;

    return NextResponse.json({
      success: true,
      statistics: {
        totalProjects,
        activeProjects,
        totalReportingManagers: activeReportingManagers.length,
        totalProjectEmployees,
        unassignedProjects,
      },
      projects: projectOverview,
      reportingManagers: reportingManagerStats,
      assignments: assignmentRows,
    });
  } catch (error: unknown) {
    console.error("Project Manager Dashboard API Error:", error);

    return NextResponse.json(
      {
        success: false,
        message: getErrorMessage(error),
      },
      { status: 500 }
    );
  }
}

// --------------------------------------------------
// POST: ASSIGN PROJECT TO ONE OR MULTIPLE MANAGERS
// --------------------------------------------------

export async function POST(request: Request) {
  try {
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        {
          success: false,
          message: "Unauthorized access.",
        },
        { status: 401 }
      );
    }

    const admin: any = await createAdminClient();

    const currentEmployee = await verifyProjectManager(user.id, admin);

    if (!currentEmployee || currentEmployee.is_manager !== true) {
      return NextResponse.json(
        {
          success: false,
          message: "Project Manager access required.",
        },
        { status: 403 }
      );
    }

    const body: unknown = await request.json();

    if (typeof body !== "object" || body === null) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid request body.",
        },
        { status: 400 }
      );
    }

    const requestBody = body as {
      project_id?: unknown;
      reporting_manager_ids?: unknown;
    };

    const projectId =
      typeof requestBody.project_id === "string"
        ? requestBody.project_id.trim()
        : "";

    // Validate and normalize Reporting Manager IDs.
    const managerIds: string[] = Array.isArray(
      requestBody.reporting_manager_ids
    )
      ? [
          ...new Set(
            requestBody.reporting_manager_ids
              .filter(
                (id): id is string =>
                  typeof id === "string" && id.trim().length > 0
              )
              .map((id) => id.trim())
          ),
        ]
      : [];

    if (!projectId) {
      return NextResponse.json(
        {
          success: false,
          message: "Please select a project.",
        },
        { status: 400 }
      );
    }

    if (managerIds.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: "Select at least one Reporting Manager.",
        },
        { status: 400 }
      );
    }

    // Verify project.
    const { data: project, error: projectError } = await admin
      .from("projects")
      .select("id")
      .eq("id", projectId)
      .maybeSingle();

    if (projectError) throw projectError;

    if (!project) {
      return NextResponse.json(
        {
          success: false,
          message: "Project not found.",
        },
        { status: 404 }
      );
    }

    // Verify selected Reporting Managers.
    const { data: managerData, error: managerError } = await admin
      .from("employees")
      .select(
        "id, first_name, last_name, status, exit_date, planned_last_working_date, is_reporting_manager"
      )
      .in("id", managerIds)
      .eq("is_reporting_manager", true);

    if (managerError) throw managerError;

    const validManagerIds = (
      (managerData || []) as EmployeeRecord[]
    )
      .filter(isActiveEmployee)
      .map((manager) => manager.id);

    if (
      validManagerIds.length !== managerIds.length ||
      new Set(validManagerIds).size !== managerIds.length
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "One or more selected Reporting Managers are invalid or inactive.",
        },
        { status: 400 }
      );
    }

    // Fetch existing project assignments.
    const { data: existingData, error: existingError } = await admin
      .from("project_reporting_managers")
      .select(
        "id, project_id, reporting_manager_employee_id, is_active"
      )
      .eq("project_id", projectId);

    if (existingError) throw existingError;

    const existing: ManagerAssignment[] = existingData || [];

    // Deactivate managers removed from the selection.
    const toDeactivate = existing.filter(
      (item) =>
        item.is_active &&
        !validManagerIds.includes(item.reporting_manager_employee_id)
    );

    for (const item of toDeactivate) {
      const { error } = await admin
        .from("project_reporting_managers")
        .update({ is_active: false })
        .eq("id", item.id);

      if (error) throw error;
    }

    // Insert new assignments or reactivate previous assignments.
    for (const managerId of validManagerIds) {
      const existingRecord = existing.find(
        (item) => item.reporting_manager_employee_id === managerId
      );

      if (existingRecord) {
        if (!existingRecord.is_active) {
          const { error } = await admin
            .from("project_reporting_managers")
            .update({ is_active: true })
            .eq("id", existingRecord.id);

          if (error) throw error;
        }
      } else {
        const { error } = await admin
          .from("project_reporting_managers")
          .insert({
            project_id: projectId,
            reporting_manager_employee_id: managerId,
            is_active: true,
          });

        if (error) throw error;
      }
    }

    return NextResponse.json({
      success: true,
      message: "Reporting Manager assignments saved successfully.",
    });
  } catch (error: unknown) {
    console.error("Project Assignment API Error:", error);

    return NextResponse.json(
      {
        success: false,
        message: getErrorMessage(error),
      },
      { status: 500 }
    );
  }
}
