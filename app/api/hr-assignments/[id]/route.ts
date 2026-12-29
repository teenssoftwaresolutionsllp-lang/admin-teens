import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { isValidModuleAction } from "@/lib/hr-permission-catalog";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dateOnly = (value: unknown) => value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: Context) {
  try {
    const token = request.cookies.get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const { id } = await context.params;
    if (!UUID_RE.test(id)) {
      return NextResponse.json({ success: false, error: "Invalid assignment ID." }, { status: 400 });
    }

    let body: Record<string, unknown>;
    try { body = await request.json(); }
    catch {
      return NextResponse.json({ success: false, error: "Invalid request body." }, { status: 400 });
    }

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const profile = await client.query(
        `SELECT role FROM public.profiles WHERE id = $1`,
        [actorId]
      );
      if (!["hr", "ceo"].includes(String(profile.rows[0]?.role ?? "").toLowerCase())) {
        return { status: 403, body: { success: false, error: "Only HR and CEO can manage assignments." } };
      }

      const currentResult = await client.query(
        `SELECT * FROM public.hr_role_assignments WHERE id = $1 FOR UPDATE`,
        [id]
      );
      const current = currentResult.rows[0];
      if (!current) {
        return { status: 404, body: { success: false, error: "Assignment not found." } };
      }

      const action = String(body.action ?? "").trim().toLowerCase();
      let updated: any;

      if (["revoke", "suspend", "activate"].includes(action)) {
        if (action === "activate" && current.status === "revoked") {
          return { status: 400, body: { success: false, error: "A revoked assignment cannot be reactivated." } };
        }

        const nextStatus = action === "revoke" ? "revoked" : action === "suspend" ? "suspended" : "active";
        const reason = body.reason == null ? null : String(body.reason).trim();

        const updateResult = await client.query(
          `UPDATE public.hr_role_assignments
           SET status = $2,
               revoked_by = CASE WHEN $2 = 'revoked' THEN $3 ELSE revoked_by END,
               revoked_at = CASE WHEN $2 = 'revoked' THEN now() ELSE revoked_at END,
               revoke_reason = CASE WHEN $2 = 'revoked' THEN $4 ELSE revoke_reason END,
               updated_at = now()
           WHERE id = $1
           RETURNING *`,
          [id, nextStatus, actorId, reason]
        );
        updated = updateResult.rows[0];

        const activeRolesResult = await client.query(
          `SELECT hr_role
           FROM public.hr_role_assignments
           WHERE employee_id = $1 AND status = 'active'`,
          [current.employee_id]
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
            current.employee_id,
            activeRoles.has("payroll"),
            activeRoles.has("onboarding"),
            activeRoles.has("recruitment"),
            activeRoles.has("attendance"),
            activeRoles.size > 0,
          ]
        );

        await client.query(
          `INSERT INTO public.hr_permission_audit_logs
           (actor_user_id, target_employee_id, assignment_id, event_type, metadata)
           VALUES ($1, $2, $3, $4, $5::jsonb)`,
          [
            actorId,
            current.employee_id,
            id,
            `assignment_${nextStatus}`,
            JSON.stringify({ hrRole: current.hr_role, reason }),
          ]
        );

        return {
          status: 200,
          body: { success: true, message: `Assignment marked as ${nextStatus}.`, assignment: updated },
        };
      }

      const scopeType = body.scope_type === undefined ? current.scope_type : String(body.scope_type);
      const effectiveFrom = body.effective_from === undefined ? dateOnly(current.effective_from) : String(body.effective_from);
      const expiresAt = body.expires_at === undefined
        ? current.expires_at == null ? null : dateOnly(current.expires_at)
        : body.expires_at === null || body.expires_at === "" ? null : String(body.expires_at);
      const notes = body.notes === undefined ? current.notes : body.notes === null ? null : String(body.notes).trim();

      if (!["department", "company_wide"].includes(scopeType)) {
        return { status: 400, body: { success: false, error: "Invalid scope_type." } };
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom) ||
          (expiresAt !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(expiresAt)))) {
        return { status: 400, body: { success: false, error: "Dates must use YYYY-MM-DD." } };
      }
      if (expiresAt && String(expiresAt) < effectiveFrom) {
        return { status: 400, body: { success: false, error: "Expiry date cannot be before effective date." } };
      }

      const departmentIds = scopeType === "company_wide"
        ? []
        : body.department_ids === undefined
          ? null
          : Array.isArray(body.department_ids) ? body.department_ids : [];
      const permissions = body.permissions === undefined
        ? null
        : Array.isArray(body.permissions) ? body.permissions : [];

      if (departmentIds && departmentIds.some((value) =>
        typeof value !== "string" || !UUID_RE.test(value)
      )) {
        return { status: 400, body: { success: false, error: "Invalid department ID." } };
      }
      if (departmentIds && new Set(departmentIds).size !== departmentIds.length) {
        return { status: 400, body: { success: false, error: "Duplicate department IDs are not allowed." } };
      }
      if (scopeType === "department" &&
          departmentIds !== null && departmentIds.length === 0) {
        return { status: 400, body: { success: false, error: "Select at least one department." } };
      }
      if (permissions && permissions.some((item: any) =>
        !item || typeof item.module !== "string" ||
        typeof item.action !== "string" ||
        !isValidModuleAction(item.module, item.action)
      )) {
        return { status: 400, body: { success: false, error: "Invalid module permission." } };
      }
      if (permissions) {
        const keys = permissions.map((item: any) => `${item.module}:${item.action}`);
        if (new Set(keys).size !== keys.length) {
          return { status: 400, body: { success: false, error: "Duplicate permissions are not allowed." } };
        }
      }

      if (departmentIds !== null && departmentIds.length) {
        const valid = await client.query(
          `SELECT id FROM public.departments WHERE id = ANY($1::uuid[])`,
          [departmentIds]
        );
        if (valid.rowCount !== departmentIds.length) {
          return { status: 400, body: { success: false, error: "One or more departments do not exist." } };
        }
      }
      if (scopeType === "department" && departmentIds === null) {
        const existingDepartments = await client.query(
          `SELECT 1 FROM public.hr_assignment_departments WHERE assignment_id = $1 LIMIT 1`,
          [id]
        );
        if (!existingDepartments.rowCount) {
          return { status: 400, body: { success: false, error: "Select at least one department." } };
        }
      }

      const updateResult = await client.query(
        `UPDATE public.hr_role_assignments
         SET scope_type = $2,
             effective_from = $3::date,
             expires_at = $4::date,
             notes = $5,
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [id, scopeType, effectiveFrom, expiresAt, notes]
      );
      updated = updateResult.rows[0];

      if (departmentIds !== null) {
        await client.query(
          `DELETE FROM public.hr_assignment_departments WHERE assignment_id = $1`,
          [id]
        );
        for (const departmentId of departmentIds) {
          await client.query(
            `INSERT INTO public.hr_assignment_departments (assignment_id, department_id)
             VALUES ($1, $2)`,
            [id, departmentId]
          );
        }
      }

      if (permissions !== null) {
        await client.query(
          `DELETE FROM public.hr_assignment_permissions WHERE assignment_id = $1`,
          [id]
        );
        for (const permission of permissions) {
          await client.query(
            `INSERT INTO public.hr_assignment_permissions (assignment_id, module, action)
             VALUES ($1, $2, $3)`,
            [id, permission.module, permission.action]
          );
        }
      }

      await client.query(
        `INSERT INTO public.hr_permission_audit_logs
         (actor_user_id, target_employee_id, assignment_id, event_type, metadata)
         VALUES ($1, $2, $3, 'assignment_updated', $4::jsonb)`,
        [
          actorId,
          current.employee_id,
          id,
          JSON.stringify({ scopeType, effectiveFrom, expiresAt, notes }),
        ]
      );

      return {
        status: 200,
        body: { success: true, message: "Assignment updated successfully.", assignment: updated },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("HR assignment PATCH error:", error);
    return NextResponse.json({ success: false, error: "Failed to update HR assignment." }, { status: 500 });
  }
}
