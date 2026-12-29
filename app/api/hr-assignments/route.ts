import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import {
  HR_SPECIALIZATIONS,
  isValidModuleAction,
} from "@/lib/hr-permission-catalog";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getToken(request: NextRequest) {
  const token = request.cookies.get("hrms_access_token")?.value;
  if (!token || !(await verifyCognitoAccessToken(token))) return null;
  return token;
}

async function requireHr(client: any, actorId: string) {
  const result = await client.query(
    `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
    [actorId]
  );
  const role = String(result.rows[0]?.role ?? "").toLowerCase();
  return ["hr", "ceo"].includes(role) ? role : null;
}

export async function GET(request: NextRequest) {
  try {
    const token = await getToken(request);
    if (!token) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      if (!(await requireHr(client, actorId))) {
        return { status: 403, body: { success: false, error: "Only HR and CEO can view HR assignments." } };
      }

      const assignments = await client.query(
        `SELECT
           a.*,
           e.employee_id AS employee_code,
           e.first_name,
           e.last_name,
           e.email,
           e.department_id,
           d.name AS department_name,
           jsonb_build_object(
             'id', e.id,
             'employee_id', e.employee_id,
             'first_name', e.first_name,
             'last_name', e.last_name,
             'email', e.email,
             'department_id', e.department_id,
             'department_name', d.name
           ) AS employee
         FROM public.hr_role_assignments a
         JOIN public.employees e ON e.id = a.employee_id
         LEFT JOIN public.departments d ON d.id = e.department_id
         ORDER BY a.created_at DESC`
      );

      const assignmentIds = assignments.rows.map((row: any) => row.id);
      let departmentRows: any[] = [];
      let permissionRows: any[] = [];

      if (assignmentIds.length) {
        const departments = await client.query(
          `SELECT assignment_id, department_id
           FROM public.hr_assignment_departments
           WHERE assignment_id = ANY($1::uuid[])`,
          [assignmentIds]
        );
        departmentRows = departments.rows;

        const permissions = await client.query(
          `SELECT assignment_id, module, action
           FROM public.hr_assignment_permissions
           WHERE assignment_id = ANY($1::uuid[])
           ORDER BY module, action`,
          [assignmentIds]
        );
        permissionRows = permissions.rows;
      }

      const departments = await client.query(
        `SELECT id, name FROM public.departments ORDER BY name`
      );

      const audit = await client.query(
        `SELECT
           l.id, l.actor_user_id, l.target_employee_id, l.assignment_id,
           l.event_type, l.module, l.action, l.metadata, l.created_at,
           p.full_name AS actor_name
         FROM public.hr_permission_audit_logs l
         LEFT JOIN public.profiles p ON p.id = l.actor_user_id
         ORDER BY l.created_at DESC
         LIMIT 50`
      );

      const enriched = assignments.rows.map((row: any) => ({
        ...row,
        departments: departmentRows
          .filter((item) => item.assignment_id === row.id)
          .map((item) => item.department_id),
        permissions: permissionRows
          .filter((item) => item.assignment_id === row.id)
          .map((item) => ({ module: item.module, action: item.action })),
      }));

      return {
        status: 200,
        body: {
          success: true,
          assignments: enriched,
          departments: departments.rows,
          auditLogs: audit.rows,
        },
      };
    });

    return NextResponse.json(result.body, {
      status: result.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("HR assignments GET error:", error);
    return NextResponse.json({ success: false, error: "Failed to load HR assignments." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const token = await getToken(request);
    if (!token) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid request body." }, { status: 400 });
    }

    const employeeId = String(body.employee_id ?? "").trim();
    const hrRole = String(body.hr_role ?? "").trim();
    const scopeType = String(body.scope_type ?? "").trim();
    const notes = body.notes == null ? null : String(body.notes).trim();
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const effectiveFrom = String(body.effective_from ?? today).trim();
    const expiresAt = body.expires_at ? String(body.expires_at).trim() : null;
    const departmentIds = Array.isArray(body.department_ids) ? body.department_ids : [];
    const permissions = Array.isArray(body.permissions) ? body.permissions : [];

    if (!UUID_RE.test(employeeId)) {
      return NextResponse.json({ success: false, error: "Valid employee_id is required." }, { status: 400 });
    }
    if (!(HR_SPECIALIZATIONS as readonly string[]).includes(hrRole)) {
      return NextResponse.json({ success: false, error: "Invalid HR specialization." }, { status: 400 });
    }
    if (!["department", "company_wide"].includes(scopeType)) {
      return NextResponse.json({ success: false, error: "Invalid scope_type." }, { status: 400 });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom) ||
        (expiresAt !== null && !/^\d{4}-\d{2}-\d{2}$/.test(expiresAt))) {
      return NextResponse.json({ success: false, error: "Dates must use YYYY-MM-DD." }, { status: 400 });
    }
    if (expiresAt && expiresAt < effectiveFrom) {
      return NextResponse.json({ success: false, error: "Expiry date cannot be before the effective date." }, { status: 400 });
    }
    if (scopeType === "department" && departmentIds.length === 0) {
      return NextResponse.json({ success: false, error: "Select at least one department for department scope." }, { status: 400 });
    }
    if (departmentIds.some((id) => typeof id !== "string" || !UUID_RE.test(id))) {
      return NextResponse.json({ success: false, error: "Invalid department ID." }, { status: 400 });
    }
    if (new Set(departmentIds).size !== departmentIds.length) {
      return NextResponse.json({ success: false, error: "Duplicate department IDs are not allowed." }, { status: 400 });
    }
    if (permissions.some((item: any) =>
      !item || typeof item.module !== "string" ||
      typeof item.action !== "string" ||
      !isValidModuleAction(item.module, item.action)
    )) {
      return NextResponse.json({ success: false, error: "One or more module permissions are invalid." }, { status: 400 });
    }
    const permissionKeys = permissions.map((item: any) => `${item.module}:${item.action}`);
    if (new Set(permissionKeys).size !== permissionKeys.length) {
      return NextResponse.json({ success: false, error: "Duplicate permissions are not allowed." }, { status: 400 });
    }

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const role = await requireHr(client, actorId);
      if (!role) {
        return { status: 403, body: { success: false, error: "Only HR and CEO can create HR assignments." } };
      }

      const employeeResult = await client.query(
        `SELECT id, user_id, employee_id, first_name, last_name, status
         FROM public.employees
         WHERE id = $1
         FOR UPDATE`,
        [employeeId]
      );
      const employee = employeeResult.rows[0];
      if (!employee) {
        return { status: 404, body: { success: false, error: "Employee not found." } };
      }
      if (!["active", "on_notice"].includes(String(employee.status ?? "").toLowerCase())) {
        return { status: 400, body: { success: false, error: "Only active or on-notice employees can receive HR assignments." } };
      }
      if (employee.user_id === actorId && role !== "ceo") {
        return { status: 403, body: { success: false, error: "HR users cannot assign an HR role to themselves." } };
      }

      if (departmentIds.length) {
        const validDepartments = await client.query(
          `SELECT id FROM public.departments WHERE id = ANY($1::uuid[])`,
          [departmentIds]
        );
        if (validDepartments.rowCount !== departmentIds.length) {
          return { status: 400, body: { success: false, error: "One or more departments do not exist." } };
        }
      }

      const inserted = await client.query(
        `INSERT INTO public.hr_role_assignments
           (employee_id, hr_role, scope_type, status, effective_from, expires_at, assigned_by, notes)
         VALUES ($1, $2, $3, 'active', $4::date, $5::date, $6, $7)
         RETURNING *`,
        [employeeId, hrRole, scopeType, effectiveFrom, expiresAt, actorId, notes]
      );
      const assignment = inserted.rows[0];

      // Keep legacy workspace-entry flags synchronized with active assignments.
      const activeRolesResult = await client.query(
        `SELECT DISTINCT hr_role
           FROM public.hr_role_assignments
          WHERE employee_id = $1
            AND status = 'active'
            AND effective_from <= CURRENT_DATE
            AND (expires_at IS NULL OR expires_at >= CURRENT_DATE)`,
        [employeeId]
      );
      const activeRoles = new Set(activeRolesResult.rows.map((row: any) => row.hr_role));
      await client.query(
        `UPDATE public.employees
            SET is_payroll_hr = $2,
                is_onboarding_hr = $3,
                is_recruitment_hr = $4,
                is_attendance_hr = $5,
                is_hr = $6
          WHERE id = $1`,
        [
          employeeId,
          activeRoles.has("payroll"),
          activeRoles.has("onboarding"),
          activeRoles.has("recruitment"),
          activeRoles.has("attendance"),
          activeRoles.size > 0,
        ]
      );

      for (const departmentId of departmentIds) {
        await client.query(
          `INSERT INTO public.hr_assignment_departments (assignment_id, department_id)
           VALUES ($1, $2)`,
          [assignment.id, departmentId]
        );
      }

      for (const permission of permissions) {
        await client.query(
          `INSERT INTO public.hr_assignment_permissions (assignment_id, module, action)
           VALUES ($1, $2, $3)`,
          [assignment.id, permission.module, permission.action]
        );
      }

      await client.query(
        `INSERT INTO public.hr_permission_audit_logs
           (actor_user_id, target_employee_id, assignment_id, event_type, module, action, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
        [
          actorId,
          employeeId,
          assignment.id,
          "assignment_created",
          hrRole,
          "create",
          JSON.stringify({ scopeType, departmentIds, permissions }),
        ]
      );

      if (employee.user_id) {
        await client.query(
          `INSERT INTO public.notifications
             (recipient_user_id, employee_id, title, message, type, is_read)
           VALUES ($1, $2, $3, $4, $5, FALSE)`,
          [
            employee.user_id,
            employeeId,
            "HR Role Assigned",
            `You have been assigned the ${hrRole.replaceAll("_", " ")} HR specialization.`,
            "promotion",
          ]
        );
      }

      return {
        status: 201,
        body: { success: true, message: "HR assignment created successfully.", assignment },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("HR assignments POST error:", error);
    return NextResponse.json({ success: false, error: "Failed to create HR assignment." }, { status: 500 });
  }
}
