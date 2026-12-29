
import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

type AdminClient = Awaited<ReturnType<typeof createAdminClient>>;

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
  employee_id?: string | null;
  email?: string | null;
  designation?: string | null;
  project_id?: string | null;
  reporting_manager_id?: string | null;
  first_name: string | null;
  last_name: string | null;
  status: string | null;
  is_reporting_manager: boolean | null;
  is_bench_manager?: boolean | null;
  exit_date?: string | null;
  planned_last_working_date?: string | null;
};

type BenchAssignment = {
  id: string;
  employee_id: string;
  bench_manager_id: string;
  start_date: string | null;
  end_date: string | null;
  bench_status: string | null;
  readiness_status: string | null;
  allocation_pct: number | null;
  is_current: boolean;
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
  return (
    `${firstName || ""} ${lastName || ""}`.trim() ||
    "Unknown"
  );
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
    ["terminated", "inactive", "laid_off", "resigned"].includes(
      status
    )
  ) {
    return false;
  }

  if (status === "on_notice") {
    const lastWorkingDate =
      employee.planned_last_working_date ||
      employee.exit_date;

    if (
      lastWorkingDate &&
      lastWorkingDate < getTodayIndia()
    ) {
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

async function verifyProjectManager(
  userId: string,
  admin: AdminClient
) {
  const { data, error } = await admin
    .from("employees")
    .select("id, user_id, is_manager")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;

  return data;
}

// --------------------------------------------------
// GET: PROJECT MANAGER DASHBOARD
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

    const admin = await createAdminClient();

    const currentEmployee = await verifyProjectManager(
      user.id,
      admin
    );

    if (
      !currentEmployee ||
      currentEmployee.is_manager !== true
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Project Manager access required.",
        },
        { status: 403 }
      );
    }

    // --------------------------------------------------
    // 1. FETCH REPORTING MANAGERS
    // --------------------------------------------------

    const { data: managerData, error: managerError } =
      await admin
        .from("employees")
        .select(
          "id, employee_id, first_name, last_name, email, designation, status, exit_date, planned_last_working_date, is_reporting_manager"
        )
        .eq("is_reporting_manager", true);

    if (managerError) throw managerError;

    const activeReportingManagers = (
      (managerData || []) as unknown as EmployeeRecord[]
    ).filter(isActiveEmployee);

    // --------------------------------------------------
    // 2. FETCH BENCH MANAGERS
    // --------------------------------------------------

    const {
      data: benchManagerData,
      error: benchManagerError,
    } = await admin
      .from("employees")
      .select(
        "id, first_name, last_name, status, exit_date, planned_last_working_date, is_bench_manager"
      )
      .eq("is_bench_manager", true);

    if (benchManagerError) throw benchManagerError;

    const activeBenchManagers = (
      (benchManagerData || []) as unknown as EmployeeRecord[]
    ).filter(isActiveEmployee);

    // --------------------------------------------------
    // 3. FETCH PROJECTS
    // --------------------------------------------------

    const { data: projectData, error: projectError } =
      await admin
        .from("projects")
        .select(
          "id, name, description, start_date, end_date, priority, status, created_at"
        )
        .order("created_at", { ascending: false });

    if (projectError) throw projectError;

    const projects = (
      projectData || []
    ) as unknown as ProjectRecord[];

    const projectIds = projects.map(
      (project) => project.id
    );

    // --------------------------------------------------
    // 4. FETCH PROJECT REPORTING MANAGER ASSIGNMENTS
    // --------------------------------------------------

    let assignments: ManagerAssignment[] = [];

    if (projectIds.length > 0) {
      const {
        data: assignmentData,
        error: assignmentError,
      } = await admin
        .from("project_reporting_managers")
        .select(
          "id, project_id, reporting_manager_employee_id, is_active"
        )
        .in("project_id", projectIds)
        .eq("is_active", true);

      if (assignmentError) throw assignmentError;

      assignments = (
        assignmentData || []
      ) as unknown as ManagerAssignment[];
    }

    // --------------------------------------------------
    // 5. FETCH ALL EMPLOYEES
    // IMPORTANT: DO NOT FILTER BY project_id HERE.
    // This includes employees with and without projects.
    // --------------------------------------------------

    const { data: employeeData, error: employeesError } =
      await admin
        .from("employees")
        .select(
          "id, employee_id, project_id, reporting_manager_id, first_name, last_name, email, designation, status, is_reporting_manager, exit_date, planned_last_working_date"
        );

    if (employeesError) throw employeesError;

    const allEmployeeRecords = (
      (employeeData || []) as unknown as EmployeeRecord[]
    );

    // Active operational employees, excluding reporting managers.
    const activeEmployees = allEmployeeRecords.filter(
      (employee) =>
        isActiveEmployee(employee) &&
        employee.is_reporting_manager !== true
    );

    // --------------------------------------------------
    // 6. FETCH CURRENT BENCH ASSIGNMENTS
    // --------------------------------------------------

    const {
      data: benchAssignmentData,
      error: benchAssignmentError,
    } = await admin
      .from("bench_assignments")
      .select(
        "id, employee_id, bench_manager_id, start_date, end_date, bench_status, readiness_status, allocation_pct, is_current"
      )
      .eq("is_current", true);

    if (benchAssignmentError) throw benchAssignmentError;

    const currentBenchAssignments = (
      benchAssignmentData || []
    ) as unknown as BenchAssignment[];

    const benchEmployeeIds = [
      ...new Set(
        currentBenchAssignments.map(
          (assignment) => assignment.employee_id
        )
      ),
    ];

    // --------------------------------------------------
    // 7. FETCH EMPLOYEE DETAILS FOR BENCH ASSIGNMENTS
    // --------------------------------------------------

    let benchEmployees: EmployeeRecord[] = [];

    if (benchEmployeeIds.length > 0) {
      const {
        data: benchEmployeeData,
        error: benchEmployeeError,
      } = await admin
        .from("employees")
        .select(
          "id, project_id, first_name, last_name, status, is_reporting_manager, exit_date, planned_last_working_date"
        )
        .in("id", benchEmployeeIds);

      if (benchEmployeeError) throw benchEmployeeError;

      benchEmployees = (
        (benchEmployeeData || []) as unknown as EmployeeRecord[]
      ).filter(isActiveEmployee);
    }

    // Only currently active projects exclude employees
    // from the current bench list.
    const activeProjectIds = new Set(
      projects
        .filter(
          (project) =>
            getProjectStatus(project.status) === "In Progress"
        )
        .map((project) => project.id)
    );

    const activeBenchEmployeeIds = new Set(
      benchEmployees
        .filter(
          (employee) =>
            !employee.is_reporting_manager &&
            (!employee.project_id ||
              !activeProjectIds.has(employee.project_id))
        )
        .map((employee) => employee.id)
    );

    // --------------------------------------------------
    // 8. BUILD BENCH MANAGER DATA
    // --------------------------------------------------

    const benchManagers = activeBenchManagers.map(
      (manager) => {
        const managerAssignments =
          currentBenchAssignments.filter(
            (assignment) =>
              assignment.bench_manager_id === manager.id
          );

        const managerEmployees = managerAssignments
          .filter((assignment) =>
            activeBenchEmployeeIds.has(
              assignment.employee_id
            )
          )
          .map((assignment) => {
            const employee = benchEmployees.find(
              (item) =>
                item.id === assignment.employee_id
            );

            if (!employee) return null;

            return {
              id: employee.id,
              name: getFullName(
                employee.first_name,
                employee.last_name
              ),
              initials: getInitials(
                employee.first_name,
                employee.last_name
              ),
              benchAssignmentId: assignment.id,
              startDate: formatDate(assignment.start_date),
              benchStatus:
                assignment.bench_status || "Available",
              readinessStatus:
                assignment.readiness_status || "Not Set",
              allocationPercentage:
                assignment.allocation_pct ?? 0,
            };
          })
          .filter((employee) => employee !== null);

        return {
          id: manager.id,
          name: getFullName(
            manager.first_name,
            manager.last_name
          ),
          initials: getInitials(
            manager.first_name,
            manager.last_name
          ),
          totalBenchEmployees: managerEmployees.length,
          employees: managerEmployees,
        };
      }
    );

    // --------------------------------------------------
    // 9. BUILD REPORTING MANAGER DATA
    // --------------------------------------------------

    const reportingManagerStats =
      activeReportingManagers.map((manager) => {
        const managerAssignments = assignments.filter(
          (assignment) =>
            assignment.reporting_manager_employee_id ===
            manager.id
        );

        const managerProjectIds = [
          ...new Set(
            managerAssignments.map(
              (assignment) => assignment.project_id
            )
          ),
        ];

        const managerEmployees = activeEmployees.filter(
          (employee) =>
            employee.reporting_manager_id === manager.id &&
            typeof employee.project_id === "string" &&
            managerProjectIds.includes(employee.project_id)
        );

        return {
          id: manager.id,
          name: getFullName(
            manager.first_name,
            manager.last_name
          ),
          initials: getInitials(
            manager.first_name,
            manager.last_name
          ),
          projects: managerProjectIds.length,
          employees: managerEmployees.length,
          workload: null,
          color: "blue",
        };
      });

    // --------------------------------------------------
    // 10. BUILD PROJECT OVERVIEW
    // --------------------------------------------------

    const projectOverview = projects.map(
      (project, index) => {
        const projectAssignments = assignments.filter(
          (assignment) =>
            assignment.project_id === project.id
        );

        const projectEmployees = activeEmployees.filter(
          (employee) =>
            employee.project_id === project.id
        );

        const assignedManagers = projectAssignments
          .map((assignment) => {
            const manager = activeReportingManagers.find(
              (item) =>
                item.id ===
                assignment.reporting_manager_employee_id
            );

            return manager
              ? getFullName(
                  manager.first_name,
                  manager.last_name
                )
              : null;
          })
          .filter(
            (name): name is string => Boolean(name)
          );

        const managerIds = projectAssignments
          .filter((assignment) =>
            activeReportingManagers.some(
              (manager) =>
                manager.id ===
                assignment.reporting_manager_employee_id
            )
          )
          .map(
            (assignment) =>
              assignment.reporting_manager_employee_id
          );

        const reportingManagerDetails =
          projectAssignments
            .map((assignment) =>
              activeReportingManagers.find(
                (manager) =>
                  manager.id ===
                  assignment.reporting_manager_employee_id
              )
            )
            .filter(
              (manager): manager is EmployeeRecord =>
                Boolean(manager)
            )
            .map((manager) => ({
              id: manager.id,
              employeeId: manager.employee_id || "",
              name: getFullName(
                manager.first_name,
                manager.last_name
              ),
              email: manager.email || "",
              designation: manager.designation || "",
              status: manager.status || "Unknown",
            }));

        const employeeDetails = projectEmployees.map(
          (employee) => ({
            id: employee.id,
            employeeId: employee.employee_id || "",
            name: getFullName(
              employee.first_name,
              employee.last_name
            ),
            email: employee.email || "",
            designation: employee.designation || "",
            status: employee.status || "Unknown",
          })
        );

        return {
          id: project.id,
          code: `PRJ-${String(
            projects.length - index
          ).padStart(3, "0")}`,
          name: project.name || "Untitled Project",
          description: project.description || "",
          startDate: formatDate(project.start_date),
          manager: assignedManagers.length
            ? assignedManagers.join(", ")
            : "Not Assigned",
          managerIds,
          reportingManagers: reportingManagerDetails,
          employees: projectEmployees.length,
          assignedEmployees: employeeDetails,
          progress: 0,
          priority: project.priority || "medium",
          status: getProjectStatus(project.status),
          dueDate: formatDate(project.end_date),
        };
      }
    );

    // --------------------------------------------------
    // 11. BUILD PROJECT EMPLOYEES PAGE RESPONSE
    // Includes both assigned and unassigned employees.
    // --------------------------------------------------

    const projectEmployeeRecords = activeEmployees.map(
      (employee) => {
        const assignedProject = projects.find(
          (project) =>
            project.id === employee.project_id
        );

        const reportingManager =
          activeReportingManagers.find(
            (manager) =>
              manager.id === employee.reporting_manager_id
          );

        return {
          id: employee.id,
          employee_id: employee.employee_id || "",
          first_name: employee.first_name || "",
          last_name: employee.last_name || "",

          name: getFullName(
            employee.first_name,
            employee.last_name
          ),

          email: employee.email || "",
          designation:
            employee.designation || "Not Assigned",

          reporting_manager: reportingManager
            ? getFullName(
                reportingManager.first_name,
                reportingManager.last_name
              )
            : "Not Assigned",

          reporting_manager_id:
            employee.reporting_manager_id || null,

          project_id: employee.project_id || null,

          projects: assignedProject
            ? [assignedProject.name || "Unnamed Project"]
            : [],

          status: employee.status || "Unknown",
        };
      }
    );

    // --------------------------------------------------
    // 12. BUILD PENDING ASSIGNMENT ROWS
    // --------------------------------------------------

    const assignmentRows: PendingAssignment[] = [];

    for (const assignment of assignments) {
      const project = projects.find(
        (item) => item.id === assignment.project_id
      );

      const manager = activeReportingManagers.find(
        (item) =>
          item.id ===
          assignment.reporting_manager_employee_id
      );

      if (!project || !manager) continue;

      assignmentRows.push({
        id: assignment.id,
        title: project.name || "Untitled Project",
        manager: getFullName(
          manager.first_name,
          manager.last_name
        ),
        date: formatDate(project.start_date),
        type: "project",
      });
    }

    for (const project of projects) {
      const projectAssignments = assignments.filter(
        (assignment) =>
          assignment.project_id === project.id
      );

      const projectEmployees = activeEmployees.filter(
        (employee) =>
          employee.project_id === project.id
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

    // --------------------------------------------------
    // 13. DASHBOARD STATISTICS
    // --------------------------------------------------

    const totalProjects = projects.length;

    const activeProjects = projectOverview.filter(
      (project) =>
        project.managerIds.length > 0 &&
        project.status === "In Progress"
    ).length;

    // Only active employees assigned to existing projects.
    const totalProjectEmployees = activeEmployees.filter(
      (employee) =>
        Boolean(
          employee.project_id &&
          projectIds.includes(employee.project_id)
        )
    ).length;

    const unassignedProjects = projects.filter(
      (project) =>
        !assignments.some(
          (assignment) =>
            assignment.project_id === project.id
        )
    ).length;

    const totalBenchEmployees = benchManagers.reduce(
      (total, manager) =>
        total + manager.totalBenchEmployees,
      0
    );

    // --------------------------------------------------
    // 14. RESPONSE
    // --------------------------------------------------

    return NextResponse.json({
      success: true,

      statistics: {
        totalProjects,
        activeProjects,
        totalReportingManagers:
          activeReportingManagers.length,
        totalProjectEmployees,
        unassignedProjects,
        totalBenchManagers:
          activeBenchManagers.length,
        totalBenchEmployees,
      },

      // Used by Project Employees page.
      // Both keys are provided for frontend compatibility.
      employees: projectEmployeeRecords,
      projectEmployees: projectEmployeeRecords,

      projects: projectOverview,
      reportingManagers: reportingManagerStats,
      benchManagers,
      assignments: assignmentRows,
    });
  } catch (error: unknown) {
    console.error(
      "Project Manager Dashboard API Error:",
      error
    );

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
// POST: ASSIGN PROJECT TO REPORTING MANAGERS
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

    const admin = await createAdminClient();

    const currentEmployee = await verifyProjectManager(
      user.id,
      admin
    );

    if (
      !currentEmployee ||
      currentEmployee.is_manager !== true
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Project Manager access required.",
        },
        { status: 403 }
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid request body.",
        },
        { status: 400 }
      );
    }

    if (
      typeof body !== "object" ||
      body === null
    ) {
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

    const managerIds: string[] = Array.isArray(
      requestBody.reporting_manager_ids
    )
      ? [
          ...new Set(
            requestBody.reporting_manager_ids
              .filter(
                (id): id is string =>
                  typeof id === "string" &&
                  id.trim().length > 0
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
          message:
            "Select at least one Reporting Manager.",
        },
        { status: 400 }
      );
    }

    // Verify project.
    const { data: project, error: projectError } =
      await admin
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

    // Verify Reporting Managers.
    const { data: managerData, error: managerError } =
      await admin
        .from("employees")
        .select(
          "id, first_name, last_name, status, exit_date, planned_last_working_date, is_reporting_manager"
        )
        .in("id", managerIds)
        .eq("is_reporting_manager", true);

    if (managerError) throw managerError;

    const validManagerIds = (
      (managerData || []) as unknown as EmployeeRecord[]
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

    // Fetch existing assignments.
    const {
      data: existingData,
      error: existingError,
    } = await admin
      .from("project_reporting_managers")
      .select(
        "id, project_id, reporting_manager_employee_id, is_active"
      )
      .eq("project_id", projectId);

    if (existingError) throw existingError;

    const existing = (
      existingData || []
    ) as unknown as ManagerAssignment[];

    // Deactivate managers removed from selection.
    const toDeactivate = existing.filter(
      (item) =>
        item.is_active &&
        !validManagerIds.includes(
          item.reporting_manager_employee_id
        )
    );

    for (const item of toDeactivate) {
      const { error } = await admin
        .from("project_reporting_managers")
        .update({ is_active: false })
        .eq("id", item.id);

      if (error) throw error;
    }

    // Insert new assignments or reactivate old assignments.
    for (const managerId of validManagerIds) {
      const existingRecord = existing.find(
        (item) =>
          item.reporting_manager_employee_id === managerId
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
      message:
        "Reporting Manager assignments saved successfully.",
    });
  } catch (error: unknown) {
    console.error(
      "Project Assignment API Error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message: getErrorMessage(error),
      },
      { status: 500 }
    );
  }
}
