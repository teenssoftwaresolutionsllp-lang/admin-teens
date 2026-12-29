import { cookies } from "next/headers";
import type { PoolClient } from "pg";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { HR_PERMISSION_CATALOG } from "@/lib/hr-permission-catalog";

export type HrPageContext = {
  actorId: string;
  employeeId: string;
  role: string;
  permissions: Array<{ module: string; action: string; scopeType: string; departmentId: string | null }>;
};

export function hasHrPagePermission(ctx: HrPageContext, module: string, action: string) {
  return ctx.permissions.some((p) => p.module === module && p.action === action);
}

export function getHrPageDepartmentScope(ctx: HrPageContext, module: string, action: string): string[] | null {
  const rows = ctx.permissions.filter((p) => p.module === module && p.action === action);
  if (rows.some((p) => p.scopeType === "company_wide")) return null;
  return [...new Set(rows.map((p) => p.departmentId).filter((id): id is string => Boolean(id)))];
}

export function getHrPageDepartmentScopeForActions(
  ctx: HrPageContext,
  module: string,
  actions: string[]
): string[] | null {
  const rows = ctx.permissions.filter(
    (p) => p.module === module && actions.includes(p.action)
  );
  if (rows.some((p) => p.scopeType === "company_wide")) return null;
  return [...new Set(rows.map((p) => p.departmentId).filter((id): id is string => Boolean(id)))];
}

export async function withHrWorkspacePageData<T>(
  run: (client: PoolClient, ctx: HrPageContext) => Promise<T>
): Promise<T | null> {
  const token = (await cookies()).get("hrms_access_token")?.value;
  if (!token || !(await verifyCognitoAccessToken(token))) return null;

  return withCognitoTransaction(token, async (client, actorId) => {
    const profile = await client.query(
      `SELECT p.role, e.id AS employee_id
         FROM public.profiles p
         LEFT JOIN public.employees e ON e.user_id = p.id
        WHERE p.id = $1
        LIMIT 1`,
      [actorId]
    );
    const row = profile.rows[0];
    if (!row || (row.role !== "employee" && row.role !== "hr")) return null;

    if (row.role === "hr") {
      const ctx: HrPageContext = {
        actorId,
        employeeId: row.employee_id ?? actorId,
        role: row.role,
        permissions: HR_PERMISSION_CATALOG.flatMap((moduleDefinition) =>
          moduleDefinition.actions.map((action) => ({
            module: moduleDefinition.module,
            action,
            scopeType: "company_wide",
            departmentId: null,
          }))
        ),
      };
      return run(client, ctx);
    }

    if (!row.employee_id) return null;

    const result = await client.query(
      `SELECT ap.module, ap.action, a.scope_type, ad.department_id
         FROM public.hr_role_assignments a
         JOIN public.hr_assignment_permissions ap ON ap.assignment_id = a.id
         LEFT JOIN public.hr_assignment_departments ad ON ad.assignment_id = a.id
        WHERE a.employee_id = $1
          AND a.status = 'active'
          AND a.effective_from <= CURRENT_DATE
          AND (a.expires_at IS NULL OR a.expires_at >= CURRENT_DATE)`,
      [row.employee_id]
    );

    if (!result.rows.length) return null;

    const ctx: HrPageContext = {
      actorId,
      employeeId: row.employee_id,
      role: row.role,
      permissions: result.rows.map((p) => ({
        module: p.module,
        action: p.action,
        scopeType: p.scope_type,
        departmentId: p.department_id,
      })),
    };
    return run(client, ctx);
  });
}
