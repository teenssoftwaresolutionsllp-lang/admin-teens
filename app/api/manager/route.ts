import { NextRequest, NextResponse } from "next/server";
import type { PoolClient } from "pg";

import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ManagerRow = {
  id: string;
  user_id: string | null;
  first_name: string;
  last_name: string;
  is_reporting_manager: boolean | null;
};

type ApiResult = {
  status: number;
  body: Record<string, unknown>;
};

type ManagerAction = (
  client: PoolClient,
  manager: ManagerRow
) => Promise<ApiResult>;

async function executeAsManager(
  request: NextRequest,
  action: ManagerAction
) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    return NextResponse.json(
      {
        success: false,
        error: "Unauthorized. Please log in again.",
      },
      { status: 401 }
    );
  }

  try {
    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId): Promise<ApiResult> => {
        // Only employee-role profiles may use manager assignment.
        const profileResult = await client.query<{ role: string | null }>(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        if (profileResult.rows[0]?.role !== "employee") {
          return {
            status: 403,
            body: {
              success: false,
              error: "Access denied. Employee access required.",
            },
          };
        }

        // Resolve the manager's employee record from the trusted profile ID.
        const managerResult = await client.query<ManagerRow>(
          `SELECT id, user_id, first_name, last_name, is_reporting_manager
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId]
        );

        const manager = managerResult.rows[0];

        if (!manager) {
          return {
            status: 403,
            body: {
              success: false,
              error: "Manager employee record not found.",
            },
          };
        }

        if (manager.is_reporting_manager !== true) {
          return {
            status: 403,
            body: {
              success: false,
              error: "Reporting manager access required.",
            },
          };
        }

        return action(client, manager);
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Manager API error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Something went wrong. Please try again.",
      },
      { status: 500 }
    );
  }
}

// GET: Load employees without a reporting manager and available projects.
export async function GET(request: NextRequest) {
  return executeAsManager(request, async (client, manager) => {
    const employeesResult = await client.query(
      `SELECT id, employee_id, first_name, last_name, email
       FROM public.employees
       WHERE reporting_manager_id IS NULL
         AND id <> $1
       ORDER BY first_name ASC`,
      [manager.id]
    );

    const projectsResult = await client.query(
      `SELECT id, name
       FROM public.projects
       ORDER BY name ASC`
    );

    return {
      status: 200,
      body: {
        success: true,
        employees: employeesResult.rows,
        projects: projectsResult.rows,
      },
    };
  });
}

// POST: Assign an unassigned employee to this reporting manager and project.
export async function POST(request: NextRequest) {
  let body: {
    employeeId?: unknown;
    projectId?: unknown;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid request body." },
      { status: 400 }
    );
  }

  const employeeId =
    typeof body.employeeId === "string" ? body.employeeId.trim() : "";
  const projectId =
    typeof body.projectId === "string" ? body.projectId.trim() : "";

  if (!UUID_REGEX.test(employeeId) || !UUID_REGEX.test(projectId)) {
    return NextResponse.json(
      {
        success: false,
        error: "Please select a valid employee and project.",
      },
      { status: 400 }
    );
  }

  return executeAsManager(request, async (client, manager) => {
    if (employeeId === manager.id) {
      return {
        status: 400,
        body: {
          success: false,
          error: "You cannot assign yourself.",
        },
      };
    }

    const employeeResult = await client.query<{
      id: string;
      reporting_manager_id: string | null;
    }>(
      `SELECT id, reporting_manager_id
       FROM public.employees
       WHERE id = $1
       LIMIT 1`,
      [employeeId]
    );

    const employee = employeeResult.rows[0];

    if (!employee) {
      return {
        status: 404,
        body: {
          success: false,
          error: "Employee not found.",
        },
      };
    }

    if (employee.reporting_manager_id !== null) {
      return {
        status: 409,
        body: {
          success: false,
          error: "Employee is already assigned to a manager.",
        },
      };
    }

    const projectResult = await client.query<{ id: string }>(
      `SELECT id
       FROM public.projects
       WHERE id = $1
       LIMIT 1`,
      [projectId]
    );

    if (!projectResult.rows[0]) {
      return {
        status: 404,
        body: {
          success: false,
          error: "Project not found.",
        },
      };
    }

    // The conditional UPDATE protects against concurrent assignments.
    const updateResult = await client.query<{ id: string }>(
      `UPDATE public.employees
       SET reporting_manager_id = $1,
           project_id = $2
       WHERE id = $3
         AND reporting_manager_id IS NULL
       RETURNING id`,
      [manager.id, projectId, employeeId]
    );

    if (updateResult.rowCount !== 1) {
      return {
        status: 409,
        body: {
          success: false,
          error: "Employee assignment changed. Please refresh and try again.",
        },
      };
    }

    return {
      status: 200,
      body: {
        success: true,
        message: "Employee assigned successfully.",
      },
    };
  });
}
