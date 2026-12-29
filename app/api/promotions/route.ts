import { NextRequest, NextResponse } from "next/server";
import type { PoolClient } from "pg";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { getMonthlyCtc } from "@/lib/payroll/master-payroll-engine";
import {
  HR_PERMISSION_CATALOG,
  HR_SPECIALIZATIONS,
  isValidModuleAction,
  type HrSpecialization,
} from "@/lib/hr-permission-catalog";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface NormalizedSpec {
  hrRole: HrSpecialization;
  scopeType: "department" | "company_wide";
  departmentIds: string[];
  expiresAt: string | null;
  permissions: Array<{ module: string; action: string }>;
}

async function getRole(client: PoolClient, actorId: string) {
  const result = await client.query(
    `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
    [actorId]
  );
  return String(result.rows[0]?.role || "").toLowerCase();
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get("hrms_access_token")?.value;
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const role = await getRole(client, actorId);
      if (!["hr", "ceo"].includes(role)) {
        return { status: 403, body: { error: "Only HR and CEO can access promotions." } };
      }

      const [promotionsResult, assignmentsResult, departmentsResult] =
        await Promise.all([
          client.query(
            `SELECT p.*,
                    jsonb_build_object(
                      'id', e.id, 'employee_id', e.employee_id,
                      'first_name', e.first_name, 'last_name', e.last_name,
                      'email', e.email, 'designation', e.designation,
                      'salary', e.salary, 'status', e.status
                    ) AS employee,
                    CASE WHEN d.id IS NULL THEN NULL
                      ELSE jsonb_build_object('id', d.id, 'name', d.name)
                    END AS designation
             FROM public.employee_promotions p
             JOIN public.employees e ON e.id = p.employee_id
             LEFT JOIN public.designations d ON d.id = p.new_designation_id
             ORDER BY p.created_at DESC`
          ),
          client.query(
            `SELECT a.id, a.promotion_id, a.hr_role, a.scope_type,
                    a.status, a.effective_from, a.expires_at,
                    COALESCE((
                      SELECT jsonb_agg(jsonb_build_object(
                        'department_id', ad.department_id,
                        'department', jsonb_build_object('id', d.id, 'name', d.name)
                      ))
                      FROM public.hr_assignment_departments ad
                      JOIN public.departments d ON d.id = ad.department_id
                      WHERE ad.assignment_id = a.id
                    ), '[]'::jsonb) AS departments,
                    COALESCE((
                      SELECT jsonb_agg(jsonb_build_object(
                        'module', ap.module, 'action', ap.action
                      ))
                      FROM public.hr_assignment_permissions ap
                      WHERE ap.assignment_id = a.id
                    ), '[]'::jsonb) AS permissions
             FROM public.hr_role_assignments a
             WHERE a.promotion_id IS NOT NULL`
          ),
          client.query(`SELECT id, name FROM public.departments ORDER BY name`),
        ]);

      const assignmentsByPromotion = new Map<string, unknown[]>();
      for (const assignment of assignmentsResult.rows) {
        const id = String(assignment.promotion_id);
        const list = assignmentsByPromotion.get(id) || [];
        list.push(assignment);
        assignmentsByPromotion.set(id, list);
      }

      return {
        status: 200,
        body: {
          success: true,
          promotions: promotionsResult.rows.map((promotion) => ({
            ...promotion,
            hr_assignments: assignmentsByPromotion.get(String(promotion.id)) || [],
          })),
          departments: departmentsResult.rows,
        },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("[Promotions GET]", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Failed to load promotion requests." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const token = request.cookies.get("hrms_access_token")?.value;
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid body");
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const employeeId = String(body.employee_id ?? "").trim();
  const designationName = String(body.new_designation_name ?? "").trim();
  const effectiveDate = String(body.effective_date ?? "").trim();

  if (!UUID_REGEX.test(employeeId) || !designationName || !effectiveDate) {
    return NextResponse.json({
      error: "Employee, new designation, and effective date are required.",
    }, { status: 400 });
  }

  const parsedDate = new Date(`${effectiveDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== effectiveDate) {
    return NextResponse.json({ error: "Invalid effective date." }, { status: 400 });
  }

  const isHrDesignation = designationName.toLowerCase() === "hr";
  const requestedRoles = body.hr_roles ?? [];
  if (!Array.isArray(requestedRoles)) {
    return NextResponse.json({ error: "HR roles must be provided as an array." }, { status: 400 });
  }

  const invalidRole = requestedRoles.some(
    (role) => typeof role !== "string" ||
      !HR_SPECIALIZATIONS.includes(role as HrSpecialization)
  );
  if (isHrDesignation && invalidRole) {
    return NextResponse.json({ error: "One or more selected HR specializations are invalid." }, { status: 400 });
  }

  const hrRoles: HrSpecialization[] = isHrDesignation
    ? [...new Set(requestedRoles as string[])] as HrSpecialization[]
    : [];

  if (isHrDesignation && !hrRoles.length) {
    return NextResponse.json({
      error: "Select at least one HR specialization for an HR designation.",
    }, { status: 400 });
  }

  const scopesInput = body.hr_role_scopes ?? {};
  const permissionsInput = body.hr_role_permissions ?? {};
  if (!scopesInput || typeof scopesInput !== "object" || Array.isArray(scopesInput) ||
      !permissionsInput || typeof permissionsInput !== "object" || Array.isArray(permissionsInput)) {
    return NextResponse.json({ error: "HR scopes and permissions must be objects." }, { status: 400 });
  }

  const scopes = scopesInput as Record<string, unknown>;
  const permissionMap = permissionsInput as Record<string, unknown>;
  const normalizedSpecs: NormalizedSpec[] = [];
  const departmentIds = new Set<string>();

  if (isHrDesignation) {
    for (const hrRole of hrRoles) {
      const rawScope = scopes[hrRole];
      if (!rawScope || typeof rawScope !== "object" || Array.isArray(rawScope)) {
        return NextResponse.json({ error: `Access scope is required for ${hrRole.replace("_", " ")} HR.` }, { status: 400 });
      }

      const scope = rawScope as Record<string, unknown>;
      const mode = String(scope.scope ?? "").trim();
      let scopeType: "department" | "company_wide";
      let selectedDepartments: string[] = [];

      if (mode === "all" || mode === "company_wide") {
        scopeType = "company_wide";
      } else if (mode === "department") {
        scopeType = "department";
        const rawDepartments = Array.isArray(scope.department_ids)
          ? scope.department_ids
          : typeof scope.department_id === "string" ? [scope.department_id] : [];

        selectedDepartments = [...new Set(rawDepartments.map((id) => String(id).trim()))];
        if (!selectedDepartments.length || selectedDepartments.some((id) => !UUID_REGEX.test(id))) {
          return NextResponse.json({ error: `Select valid departments for ${hrRole.replace("_", " ")} HR.` }, { status: 400 });
        }
        selectedDepartments.forEach((id) => departmentIds.add(id));
      } else {
        return NextResponse.json({ error: `Invalid access scope for ${hrRole.replace("_", " ")} HR.` }, { status: 400 });
      }

      const expiresAt = scope.expires_at ? String(scope.expires_at).trim() : null;
      if (expiresAt) {
        const expiry = new Date(`${expiresAt}T00:00:00.000Z`);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) ||
            Number.isNaN(expiry.getTime()) ||
            expiry.toISOString().slice(0, 10) !== expiresAt ||
            expiresAt < effectiveDate) {
          return NextResponse.json({ error: `Invalid expiry date for ${hrRole.replace("_", " ")} HR.` }, { status: 400 });
        }
      }

      const rawPermissions = Array.isArray(permissionMap[hrRole])
        ? permissionMap[hrRole] as unknown[]
        : Array.isArray(scope.permissions) ? scope.permissions as unknown[] : [];

      const allowedModules = new Set(
        HR_PERMISSION_CATALOG.filter((item) => item.specialization === hrRole)
          .map((item) => item.module)
      );
      const validPermissions: Array<{ module: string; action: string }> = [];
      const seen = new Set<string>();

      for (const item of rawPermissions) {
        if (!item || typeof item !== "object") continue;
        const permission = item as Record<string, unknown>;
        const module = String(permission.module ?? "").trim();
        const action = String(permission.action ?? "").trim();
        if (!allowedModules.has(module) || !isValidModuleAction(module, action)) {
          return NextResponse.json({ error: `Invalid module/action permission (${module}:${action}) for ${hrRole}.` }, { status: 400 });
        }
        const key = `${module}:${action}`;
        if (!seen.has(key)) {
          seen.add(key);
          validPermissions.push({ module, action });
        }
      }

      if (!validPermissions.length) {
        return NextResponse.json({ error: `Select at least one granular permission for ${hrRole.replace("_", " ")} HR.` }, { status: 400 });
      }

      normalizedSpecs.push({
        hrRole, scopeType, departmentIds: selectedDepartments,
        expiresAt, permissions: validPermissions,
      });
    }
  }

  let newAnnualCtc: number | null = null;
  if (body.new_annual_ctc !== undefined && body.new_annual_ctc !== null && body.new_annual_ctc !== "") {
    newAnnualCtc = Number(body.new_annual_ctc);
    if (!Number.isFinite(newAnnualCtc) || newAnnualCtc <= 0) {
      return NextResponse.json({ error: "New annual CTC must be greater than zero." }, { status: 400 });
    }
  }

  try {
    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const role = await getRole(client, actorId);
      if (role !== "hr") {
        return { status: 403, body: { error: "Only HR can create promotion requests." } };
      }

      if (departmentIds.size) {
        const departments = await client.query(
          `SELECT id FROM public.departments WHERE id = ANY($1::uuid[])`,
          [[...departmentIds]]
        );
        if (departments.rows.length !== departmentIds.size) {
          return { status: 400, body: { error: "One or more selected departments do not exist." } };
        }
      }

      const employeeResult = await client.query(
        `SELECT id, user_id, employee_id, first_name, last_name,
                designation, salary, status
         FROM public.employees WHERE id = $1 FOR UPDATE`,
        [employeeId]
      );
      const employee = employeeResult.rows[0];
      if (!employee) return { status: 404, body: { error: "Employee not found." } };
      if (String(employee.status ?? "").toLowerCase() !== "active") {
        return { status: 400, body: { error: "Only active employees can receive promotion requests." } };
      }

      let designationResult = await client.query(
        `SELECT id, name, is_active FROM public.designations
         WHERE lower(trim(name)) = lower(trim($1)) LIMIT 1`,
        [designationName]
      );
      let designation = designationResult.rows[0];

      if (designation && !designation.is_active) {
        return { status: 400, body: { error: "This designation exists but is inactive. Please activate it first." } };
      }
      if (!designation) {
        const created = await client.query(
          `INSERT INTO public.designations(name, is_active, sort_order)
           VALUES ($1, TRUE, 0)
           ON CONFLICT (lower(name)) DO UPDATE
             SET name = EXCLUDED.name
           RETURNING id, name, is_active`,
          [designationName]
        );
        designation = created.rows[0];
      }

      if (!designation) {
        return { status: 400, body: { error: "Unable to resolve the selected designation." } };
      }

      if (!isHrDesignation &&
          String(employee.designation ?? "").trim().toLowerCase() === String(designation.name).trim().toLowerCase()) {
        return { status: 400, body: { error: "Employee already has this designation." } };
      }

      const existing = await client.query(
        `SELECT id FROM public.employee_promotions
         WHERE employee_id = $1 AND effective_date = $2::date
           AND status IN ('pending','approved') LIMIT 1`,
        [employeeId, effectiveDate]
      );
      if (existing.rows.length) {
        return { status: 409, body: { error: "A pending or approved promotion already exists for this employee and effective date." } };
      }

      const oldMonthlyCtc = getMonthlyCtc(employee.salary);
      const scopesPayload: Record<string, unknown> = {};
      for (const spec of normalizedSpecs) {
        scopesPayload[spec.hrRole] = {
          scope: spec.scopeType === "company_wide" ? "all" : "department",
          department_id: spec.departmentIds[0] ?? null,
          department_ids: spec.departmentIds,
          expires_at: spec.expiresAt,
          permissions: spec.permissions,
        };
      }

      const promotionResult = await client.query(
        `INSERT INTO public.employee_promotions
          (employee_id, old_designation, new_designation_id,
           new_designation_name, old_monthly_ctc, new_annual_ctc,
           effective_date, hr_roles, hr_role_scopes, status, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8::text[],$9::jsonb,'pending',$10)
         RETURNING *`,
        [
          employeeId, employee.designation ?? null, designation.id,
          designation.name, oldMonthlyCtc, newAnnualCtc, effectiveDate,
          hrRoles, JSON.stringify(scopesPayload), actorId,
        ]
      );
      const promotion = promotionResult.rows[0];

      for (const spec of normalizedSpecs) {
        const assignmentResult = await client.query(
          `INSERT INTO public.hr_role_assignments
            (employee_id, promotion_id, hr_role, scope_type, status,
             effective_from, expires_at, assigned_by, notes)
           VALUES ($1,$2,$3,$4,'pending',$5::date,$6::date,$7,$8)
           RETURNING id`,
          [
            employeeId, promotion.id, spec.hrRole, spec.scopeType,
            effectiveDate, spec.expiresAt, actorId,
            `Requested via promotion to ${designation.name}`,
          ]
        );
        const assignmentId = assignmentResult.rows[0].id;

        if (spec.scopeType === "department" && spec.departmentIds.length) {
          await client.query(
            `INSERT INTO public.hr_assignment_departments(assignment_id, department_id)
             SELECT $1, unnest($2::uuid[])`,
            [assignmentId, spec.departmentIds]
          );
        }

        for (const permission of spec.permissions) {
          await client.query(
            `INSERT INTO public.hr_assignment_permissions(assignment_id, module, action)
             VALUES ($1,$2,$3)`,
            [assignmentId, permission.module, permission.action]
          );
        }

        await client.query(
          `INSERT INTO public.hr_permission_audit_logs
            (actor_user_id, target_employee_id, assignment_id, event_type, metadata)
           VALUES ($1,$2,$3,$4,$5::jsonb)`,
          [
            actorId, employeeId, assignmentId, "promotion_assignment_requested",
            JSON.stringify({
              promotionId: promotion.id, hrRole: spec.hrRole,
              scopeType: spec.scopeType, departmentIds: spec.departmentIds,
              permissions: spec.permissions.map((p) => `${p.module}:${p.action}`),
              effectiveDate, expiresAt: spec.expiresAt,
            }),
          ]
        );
      }

      const ceos = await client.query(
        `SELECT id FROM public.profiles WHERE lower(role) = 'ceo'`
      );
      const employeeName =
        `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim() ||
        employee.employee_id || "Employee";

      for (const ceo of ceos.rows) {
        await client.query(
          `INSERT INTO public.notifications
            (employee_id, recipient_user_id, title, message, type, is_read)
           VALUES ($1,$2,$3,$4,$5,FALSE)`,
          [
            employee.id, ceo.id, "Promotion Approval Required",
            `${employeeName} (${employee.employee_id}) has a promotion request from ${employee.designation ?? "—"} to ${designation.name}, effective ${effectiveDate}. Please review and approve or reject it.`,
            "promotion",
          ]
        );
      }

      return {
        status: 201,
        body: {
          success: true,
          message: "Promotion request created successfully.",
          promotion,
        },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("[Promotions POST]", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Failed to create promotion request." }, { status: 500 });
  }
}
