import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { success: false, error: "Unauthorized." },
        { status: 401 }
      );
    }

    let body: Record<string, unknown>;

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

    const requestedManagerId =
      typeof body.managerEmployeeId === "string"
        ? body.managerEmployeeId.trim()
        : "";

    const bulkEmployeeIds = Array.isArray(body.employeeIds)
      ? [...new Set(body.employeeIds.filter((id): id is string => typeof id === "string").map((id) => id.trim()).filter(Boolean))]
      : [];

    if (bulkEmployeeIds.length > 0) {
      if (bulkEmployeeIds.length > 200 || !requestedManagerId) {
        return NextResponse.json(
          { success: false, error: "Select a manager and no more than 200 employees." },
          { status: 400 }
        );
      }

      const bulkResult = await withCognitoTransaction(accessToken, async (client, actorId) => {
        const profile = await client.query(
          "SELECT role FROM public.profiles WHERE id = $1 LIMIT 1", [actorId]
        );
        const bulkRole = String(profile.rows[0]?.role ?? "").toLowerCase();
        const bulkAdmin = ["hr", "ceo"].includes(bulkRole);
        const bulkDelegated = await client.query(
          `SELECT
             COALESCE(bool_or(a.scope_type = 'company_wide'), FALSE) AS company_wide,
             COALESCE(array_agg(DISTINCT ad.department_id)
               FILTER (WHERE ad.department_id IS NOT NULL), ARRAY[]::uuid[]) AS department_ids,
             COUNT(*) > 0 AS can_edit
           FROM public.employees me
           JOIN public.hr_role_assignments a ON a.employee_id = me.id
           JOIN public.hr_assignment_permissions ap ON ap.assignment_id = a.id
           LEFT JOIN public.hr_assignment_departments ad ON ad.assignment_id = a.id
           WHERE me.user_id = $1
             AND a.status = 'active'
             AND a.effective_from <= CURRENT_DATE
             AND (a.expires_at IS NULL OR a.expires_at >= CURRENT_DATE)
             AND ap.module IN ('employees.profiles', 'employees.lifecycle')
             AND ap.action = 'edit'`,
          [actorId]
        );
        const bulkScope = bulkDelegated.rows[0];
        if (!bulkAdmin && bulkScope?.can_edit !== true) {
          return { status: 403, body: { success: false, error: "You do not have permission to perform bulk assignments." } };
        }

        const managerResult = await client.query(
          `SELECT id, user_id, is_reporting_manager FROM public.employees WHERE id = $1 LIMIT 1`,
          [requestedManagerId]
        );
        const manager = managerResult.rows[0];
        if (!manager || manager.is_reporting_manager !== true || !manager.user_id) {
          return { status: 400, body: { success: false, error: "Selected Reporting Manager is not active." } };
        }
        if (bulkEmployeeIds.includes(requestedManagerId)) {
          return { status: 400, body: { success: false, error: "A manager cannot be assigned to themselves." } };
        }

        const assignedIds: string[] = [];
        const pendingIds: string[] = [];

        for (const id of bulkEmployeeIds) {
          const employeeResult = await client.query(
            `SELECT id, reporting_manager_id, department_id FROM public.employees WHERE id = $1 FOR UPDATE`,
            [id]
          );
          const employee = employeeResult.rows[0];
          if (!employee) {
            return { status: 404, body: { success: false, error: "An employee in the selection was not found." } };
          }
          if (
            !bulkAdmin &&
            bulkScope?.company_wide !== true &&
            !(bulkScope?.department_ids ?? []).includes(employee.department_id)
          ) {
            return { status: 403, body: { success: false, error: "You do not have permission to manage an employee outside your assigned department scope." } };
          }
          if (employee.reporting_manager_id === manager.id) {
            assignedIds.push(id);
            continue;
          }

          if (employee.reporting_manager_id) {
            const transfer = await client.query(
              `INSERT INTO public.reporting_manager_transfer_requests
                (employee_id, from_manager_id, to_manager_id, requested_by, reason, status)
               VALUES ($1, $2, $3, $4, $5, 'pending')
               ON CONFLICT (employee_id) WHERE status = 'pending' DO NOTHING
               RETURNING id`,
              [id, employee.reporting_manager_id, manager.id, actorId,
               typeof body.reason === "string" ? body.reason.trim().slice(0, 2000) : "Bulk reporting manager change requested by HR/CEO."]
            );
            if (transfer.rows[0]) pendingIds.push(id);
            else {
              return { status: 409, body: { success: false, error: "A transfer request is already pending for one or more selected employees." } };
            }
          } else {
            await client.query(
              `UPDATE public.employees SET reporting_manager_id = $1 WHERE id = $2 AND reporting_manager_id IS NULL`,
              [manager.id, id]
            );
            await client.query(
              `INSERT INTO public.reporting_manager_history
                (employee_id, previous_manager_id, new_manager_id, action, changed_by, note)
               VALUES ($1, NULL, $2, 'assigned', $3, 'Bulk assignment by HR/CEO')`,
              [id, manager.id, actorId]
            );
            assignedIds.push(id);
          }
        }

        return {
          status: pendingIds.length ? 202 : 200,
          body: {
            success: true,
            assignedIds,
            pendingIds,
            message: pendingIds.length
              ? `${assignedIds.length} assigned; ${pendingIds.length} transfer request(s) submitted for approval.`
              : `${assignedIds.length} employee(s) assigned successfully.`,
          },
        };
      });

      return NextResponse.json(bulkResult.body, {
        status: bulkResult.status,
        headers: { "Cache-Control": "no-store, max-age=0" },
      });
    }

    if (!employeeId) {
      return NextResponse.json(
        { success: false, error: "Employee ID is required." },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query(
          `
            SELECT role
            FROM public.profiles
            WHERE id = $1
            LIMIT 1
          `,
          [actorId]
        );

        const profile = profileResult.rows[0];

        if (!profile) {
          return {
            status: 403,
            body: {
              success: false,
              error: "Unable to verify permissions.",
            },
          };
        }

        const role = String(profile.role || "").toLowerCase();
        const adminRole = ["hr", "ceo"].includes(role);
        const delegated = await client.query(
          `SELECT
             COALESCE(bool_or(a.scope_type = 'company_wide'), FALSE) AS company_wide,
             COALESCE(array_agg(DISTINCT ad.department_id)
               FILTER (WHERE ad.department_id IS NOT NULL), ARRAY[]::uuid[]) AS department_ids,
             COUNT(*) > 0 AS can_edit
           FROM public.employees me
           JOIN public.hr_role_assignments a ON a.employee_id = me.id
           JOIN public.hr_assignment_permissions ap ON ap.assignment_id = a.id
           LEFT JOIN public.hr_assignment_departments ad ON ad.assignment_id = a.id
           WHERE me.user_id = $1
             AND a.status = 'active'
             AND a.effective_from <= CURRENT_DATE
             AND (a.expires_at IS NULL OR a.expires_at >= CURRENT_DATE)
             AND ap.module IN ('employees.profiles', 'employees.lifecycle')
             AND ap.action = 'edit'`,
          [actorId]
        );
        const delegatedHr = delegated.rows[0]?.can_edit === true;
        const isAdmin = adminRole || delegatedHr;
        const delegatedScope = adminRole || delegated.rows[0]?.company_wide
          ? null
          : delegated.rows[0]?.department_ids ?? [];

        if (!isAdmin && role !== "employee") {
          return {
            status: 403,
            body: {
              success: false,
              error: "You are not authorized.",
            },
          };
        }

        let managerId = requestedManagerId;

        if (!isAdmin) {
          if (requestedManagerId) {
            return {
              status: 403,
              body: {
                success: false,
                error:
                  "You cannot assign employees on behalf of another manager.",
              },
            };
          }

          const currentManagerResult = await client.query(
            `
              SELECT id, project_id, is_reporting_manager
              FROM public.employees
              WHERE user_id = $1
              LIMIT 1
            `,
            [actorId]
          );

          const currentManager = currentManagerResult.rows[0];

          if (!currentManager) {
            return {
              status: 404,
              body: {
                success: false,
                error: "Employee record not found.",
              },
            };
          }

          if (currentManager.is_reporting_manager !== true) {
            return {
              status: 403,
              body: {
                success: false,
                error: "You are not authorized as a Reporting Manager.",
              },
            };
          }

          managerId = currentManager.id;
        }

        if (!managerId) {
          return {
            status: 400,
            body: {
              success: false,
              error: "Reporting Manager is required.",
            },
          };
        }

        const managerResult = await client.query(
          `
            SELECT id, user_id, project_id, is_reporting_manager
            FROM public.employees
            WHERE id = $1
            LIMIT 1
          `,
          [managerId]
        );

        const manager = managerResult.rows[0];

        if (!manager) {
          return {
            status: 404,
            body: {
              success: false,
              error: "Reporting Manager not found.",
            },
          };
        }

        if (
          manager.is_reporting_manager !== true ||
          !manager.user_id
        ) {
          return {
            status: 400,
            body: {
              success: false,
              error:
                "The selected employee is not an active Reporting Manager account.",
            },
          };
        }

        if (manager.id === employeeId) {
          return {
            status: 400,
            body: {
              success: false,
              error:
                "An employee cannot be their own Reporting Manager.",
            },
          };
        }

        const employeeResult = await client.query(
          `
            SELECT
              id,
              employee_id,
              first_name,
              last_name,
              project_id,
              reporting_manager_id
            FROM public.employees
            WHERE id = $1
            LIMIT 1
          `,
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

        if (delegatedHr && !adminRole) {
          const scopeCheck = await client.query(
            `SELECT department_id FROM public.employees WHERE id = $1`,
            [employee.id]
          );
          const departmentId = scopeCheck.rows[0]?.department_id;
          if (delegatedScope !== null && (!departmentId || !delegatedScope.includes(departmentId))) {
            return { status: 403, body: { success: false, error: "Employee is outside your assigned department scope." } };
          }
        }

        if (!isAdmin) {
          if (employee.reporting_manager_id) {
            return {
              status: 409,
              body: {
                success: false,
                error:
                  "This employee is already assigned to a Reporting Manager. A transfer request must be approved by HR/CEO.",
              },
            };
          }

          const isBenchEmployee = employee.project_id === null;

          const isSameProject =
            employee.project_id !== null &&
            employee.project_id === manager.project_id;

          if (!isBenchEmployee && !isSameProject) {
            return {
              status: 403,
              body: {
                success: false,
                error:
                  "You can only add employees from your own project or unassigned bench employees.",
              },
            };
          }
        }

        if (employee.reporting_manager_id === manager.id) {
          return {
            status: 200,
            body: {
              success: true,
              message:
                "Employee is already assigned to this Reporting Manager.",
              employeeId: employee.id,
              managerEmployeeId: manager.id,
            },
          };
        }

        // Existing manager changes must go through HR/CEO approval.
        if (isAdmin && employee.reporting_manager_id) {
          const reason =
            typeof body.reason === "string" && body.reason.trim()
              ? body.reason.trim().slice(0, 2000)
              : "Reporting manager change requested by HR/CEO.";

          const pendingResult = await client.query(
            `
              SELECT id
              FROM public.reporting_manager_transfer_requests
              WHERE employee_id = $1
                AND status = 'pending'
              LIMIT 1
            `,
            [employee.id]
          );

          if (pendingResult.rows.length) {
            return {
              status: 409,
              body: {
                success: false,
                error: "A reporting manager transfer request is already pending.",
              },
            };
          }

          const requestResult = await client.query(
            `
              INSERT INTO public.reporting_manager_transfer_requests
                (employee_id, from_manager_id, to_manager_id, requested_by, reason, status)
              VALUES ($1, $2, $3, $4, $5, 'pending')
              ON CONFLICT (employee_id) WHERE status = 'pending' DO NOTHING
              RETURNING id, employee_id, from_manager_id, to_manager_id, status, created_at
            `,
            [employee.id, employee.reporting_manager_id, manager.id, actorId, reason]
          );

          if (!requestResult.rows[0]) {
            return {
              status: 409,
              body: {
                success: false,
                error: "A reporting manager transfer request is already pending.",
              },
            };
          }

          return {
            status: 202,
            body: {
              success: true,
              message: "Transfer request submitted for HR/CEO approval.",
              transferRequest: requestResult.rows[0],
            },
          };
        }

        const updateResult = await client.query(
          `
            UPDATE public.employees
            SET reporting_manager_id = $1
            WHERE id = $2
              AND ($3::boolean = TRUE OR reporting_manager_id IS NULL)
            RETURNING
              id,
              employee_id,
              first_name,
              last_name,
              reporting_manager_id
          `,
          [manager.id, employee.id, isAdmin]
        );

        const updatedEmployee = updateResult.rows[0];

        if (!updatedEmployee) {
          return {
            status: 409,
            body: {
              success: false,
              error:
                "The employee assignment changed. Refresh and try again.",
            },
          };
        }

        return {
          status: 200,
          body: {
            success: true,
            message: "Reporting Manager assigned successfully.",
            employee: updatedEmployee,
            managerEmployeeId: manager.id,
          },
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error: unknown) {
    console.error("Reporting Manager assignment API error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Failed to process Reporting Manager assignment.",
      },
      { status: 500 }
    );
  }
}


export async function GET(request: NextRequest) {
  try {
    const token = request.cookies.get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const access = await client.query(
        `SELECT p.role FROM public.profiles p WHERE p.id = $1 LIMIT 1`, [actorId]
      );
      const role = String(access.rows[0]?.role ?? "").toLowerCase();
      const adminRole = ["hr", "ceo"].includes(role);
      const delegated = await client.query(
        `SELECT
           COALESCE(bool_or(a.scope_type = 'company_wide'), FALSE) AS company_wide,
           COALESCE(array_agg(DISTINCT ad.department_id)
             FILTER (WHERE ad.department_id IS NOT NULL), ARRAY[]::uuid[]) AS department_ids,
           COUNT(*) > 0 AS can_view
         FROM public.employees me
         JOIN public.hr_role_assignments a ON a.employee_id = me.id
         JOIN public.hr_assignment_permissions ap ON ap.assignment_id = a.id
         LEFT JOIN public.hr_assignment_departments ad ON ad.assignment_id = a.id
         WHERE me.user_id = $1
           AND a.status = 'active'
           AND a.effective_from <= CURRENT_DATE
           AND (a.expires_at IS NULL OR a.expires_at >= CURRENT_DATE)
           AND ap.module IN ('employees.profiles', 'employees.lifecycle')
           AND ap.action IN ('view', 'edit')`,
        [actorId]
      );
      const delegatedRow = delegated.rows[0];
      if (!adminRole && delegatedRow?.can_view !== true) {
        return { status: 403, body: { success: false, error: "Not authorized to view reporting manager assignments." } };
      }
      const scope = adminRole || delegatedRow?.company_wide
        ? null
        : delegatedRow?.department_ids ?? [];

      const [employees, departments, projects, history, transferRequests] = await Promise.all([
        client.query(
          `SELECT id, user_id, employee_id, first_name, last_name, email,
                  designation, status, department_id, project_id,
                  reporting_manager_id, reporting_manager, is_reporting_manager,
                  profile_photo_url
             FROM public.employees
            WHERE ($1::uuid[] IS NULL OR department_id = ANY($1::uuid[]))
            ORDER BY first_name, last_name`,
          [scope]
        ),
        client.query(
          `SELECT id, name FROM public.departments
            WHERE ($1::uuid[] IS NULL OR id = ANY($1::uuid[]))
            ORDER BY name`,
          [scope]
        ),
        client.query(`SELECT id, name FROM public.projects ORDER BY name`),
        client.query(
          `SELECT id, employee_id, previous_manager_id, new_manager_id,
                  action, changed_by, note, created_at
             FROM public.reporting_manager_history
            ORDER BY created_at DESC LIMIT 500`
        ),
        client.query(
          `SELECT id, employee_id, from_manager_id, to_manager_id, requested_by,
                  reason, status, review_note, created_at, reviewed_at
             FROM public.reporting_manager_transfer_requests
            ORDER BY created_at DESC LIMIT 500`
        ),
      ]);

      return {
        status: 200,
        body: {
          success: true,
          employees: employees.rows,
          departments: departments.rows,
          projects: projects.rows,
          history: history.rows,
          transferRequests: transferRequests.rows,
        },
      };
    });

    return NextResponse.json(result.body, {
      status: result.status,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("Reporting Manager assignments GET error:", error);
    return NextResponse.json({ success: false, error: "Failed to load assignment data." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const token = request.cookies.get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid request body." }, { status: 400 });
    }

    const ids = Array.isArray(body.employeeIds)
      ? [...new Set(body.employeeIds.filter((id): id is string => typeof id === "string").map((id) => id.trim()).filter(Boolean))]
      : typeof body.employeeId === "string" && body.employeeId.trim()
        ? [body.employeeId.trim()]
        : [];

    if (!ids.length || ids.length > 200) {
      return NextResponse.json({ success: false, error: "Provide between 1 and 200 employee IDs." }, { status: 400 });
    }

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const profile = await client.query(
        `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`, [actorId]
      );
      const role = String(profile.rows[0]?.role ?? "").toLowerCase();
      const adminRole = ["hr", "ceo"].includes(role);
      const delegated = await client.query(
        `SELECT
           COALESCE(bool_or(a.scope_type = 'company_wide'), FALSE) AS company_wide,
           COALESCE(array_agg(DISTINCT ad.department_id)
             FILTER (WHERE ad.department_id IS NOT NULL), ARRAY[]::uuid[]) AS department_ids,
           COUNT(*) > 0 AS can_edit
         FROM public.employees me
         JOIN public.hr_role_assignments a ON a.employee_id = me.id
         JOIN public.hr_assignment_permissions ap ON ap.assignment_id = a.id
         LEFT JOIN public.hr_assignment_departments ad ON ad.assignment_id = a.id
         WHERE me.user_id = $1
           AND a.status = 'active'
           AND a.effective_from <= CURRENT_DATE
           AND (a.expires_at IS NULL OR a.expires_at >= CURRENT_DATE)
           AND ap.module IN ('employees.profiles', 'employees.lifecycle')
           AND ap.action = 'edit'`,
        [actorId]
      );
      const delegatedRow = delegated.rows[0];
      if (!adminRole && delegatedRow?.can_edit !== true) {
        return { status: 403, body: { success: false, error: "Not authorized to unassign employees." } };
      }
      const scope = adminRole || delegatedRow?.company_wide
        ? null
        : delegatedRow?.department_ids ?? [];

      const removedIds: string[] = [];
      for (const id of ids) {
        const current = await client.query(
          `SELECT reporting_manager_id, department_id FROM public.employees WHERE id = $1 FOR UPDATE`,
          [id]
        );
        const employee = current.rows[0];
        if (!employee) continue;
        if (scope !== null && (!employee.department_id || !scope.includes(employee.department_id))) {
          return { status: 403, body: { success: false, error: "An employee is outside your assigned department scope." } };
        }
        if (!employee.reporting_manager_id) continue;

        await client.query(
          `UPDATE public.employees SET reporting_manager_id = NULL WHERE id = $1`,
          [id]
        );
        await client.query(
          `INSERT INTO public.reporting_manager_history
            (employee_id, previous_manager_id, new_manager_id, action, changed_by, note)
           VALUES ($1, $2, NULL, 'unassigned', $3, 'Reporting Manager removed')`,
          [id, employee.reporting_manager_id, actorId]
        );
        removedIds.push(id);
      }

      return {
        status: 200,
        body: { success: true, removedIds, message: `${removedIds.length} employee(s) unassigned.` },
      };
    });

    return NextResponse.json(result.body, {
      status: result.status,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("Reporting Manager assignments DELETE error:", error);
    return NextResponse.json({ success: false, error: "Failed to unassign employees." }, { status: 500 });
  }
}
