import { createClient, createAdminClient } from "@/lib/supabase-server";
import type { UserRole } from "@/lib/types";
import {
  APPROVAL_OR_SENSITIVE_ACTIONS,
  HR_ACTIONS,
  HR_PERMISSION_CATALOG,
  HR_SPECIALIZATIONS,
  HR_SPECIALIZATION_LABELS,
  VALID_MODULES,
  isValidModuleAction,
  permissionKey,
  type HrAction,
  type HrModuleDefinition,
  type HrSpecialization,
} from "@/lib/hr-permission-catalog";

export {
  APPROVAL_OR_SENSITIVE_ACTIONS,
  HR_ACTIONS,
  HR_PERMISSION_CATALOG,
  HR_SPECIALIZATIONS,
  HR_SPECIALIZATION_LABELS,
  VALID_MODULES,
  isValidModuleAction,
  permissionKey,
};
export type { HrAction, HrModuleDefinition, HrSpecialization };
export type PermissionScope =
  | { scopeType: "company_wide"; departmentIds: null }
  | { scopeType: "department"; departmentIds: string[] };

export interface ActiveHrAssignment {
  id: string;
  hrRole: string;
  scopeType: "department" | "company_wide";
  effectiveFrom: string;
  expiresAt: string | null;
  departmentIds: string[];
  permissions: Array<{ module: string; action: HrAction }>;
}

export interface HrAccessContext {
  authenticated: true;
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  isFullHrOrCeo: boolean;
  isPromotedHR: boolean;
  employeeId: string | null;
  employeeDepartmentId: string | null;
  employeeDesignation: string | null;
  assignments: ActiveHrAssignment[];
  specializations: HrSpecialization[];
  /** Keyed by `${module}:${action}` */
  permissionMap: Record<string, PermissionScope>;
}

function getIndiaTodayDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function getOperationalPermissionsForRole(
  hrRole: HrSpecialization
): Array<{ module: string; action: HrAction }> {
  const perms: Array<{ module: string; action: HrAction }> = [];
  for (const mod of HR_PERMISSION_CATALOG) {
    if (mod.specialization !== hrRole) continue;
    for (const action of mod.actions) {
      if (!APPROVAL_OR_SENSITIVE_ACTIONS.has(action)) {
        perms.push({ module: mod.module, action });
      }
    }
  }
  // Legacy Onboarding HR promotions without granular permission records
  // included sending offer letters and onboarding links.
  if (hrRole === "onboarding") {
    perms.push(
      { module: "onboarding.offers", action: "execute" },
      { module: "onboarding.links", action: "execute" }
    );
  }
  return perms;
}

/**
 * Resolves the authenticated user's HR access context from the database.
 * - `ceo` and `hr` profile roles receive full HR/CEO access.
 * - `employee` profile roles receive ONLY active, non-expired HR assignments
 *   (from `hr_role_assignments`, plus unsynced approved/applied `employee_promotions`).
 */
export async function getHrAccessContext(): Promise<HrAccessContext | null> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return null;
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, full_name, email")
    .eq("id", user.id)
    .maybeSingle();

  const role = String(profile?.role ?? "employee").toLowerCase() as UserRole;
  const fullName =
    profile?.full_name ||
    user.user_metadata?.full_name ||
    user.email?.split("@")[0] ||
    "User";
  const email = profile?.email || user.email || "";

  const admin = await createAdminClient();

  let { data: employee } = await admin
    .from("employees")
    .select(
      "id, department_id, designation, is_payroll_hr, is_onboarding_hr, is_recruitment_hr, is_attendance_hr"
    )
    .eq("user_id", user.id)
    .maybeSingle();

  if (!employee && email) {
    const byEmail = await admin
      .from("employees")
      .select(
        "id, department_id, designation, is_payroll_hr, is_onboarding_hr, is_recruitment_hr, is_attendance_hr"
      )
      .eq("email", email)
      .maybeSingle();
    employee = byEmail.data;
  }

  if (role === "ceo" || role === "hr") {
    return {
      authenticated: true,
      userId: user.id,
      email,
      fullName,
      role,
      isFullHrOrCeo: true,
      isPromotedHR: false,
      employeeId: employee?.id ?? null,
      employeeDepartmentId: employee?.department_id ?? null,
      employeeDesignation: employee?.designation ?? null,
      assignments: [],
      specializations: [...HR_SPECIALIZATIONS],
      permissionMap: {},
    };
  }

  if (role !== "employee" || !employee?.id) {
    return {
      authenticated: true,
      userId: user.id,
      email,
      fullName,
      role,
      isFullHrOrCeo: false,
      isPromotedHR: false,
      employeeId: employee?.id ?? null,
      employeeDepartmentId: employee?.department_id ?? null,
      employeeDesignation: employee?.designation ?? null,
      assignments: [],
      specializations: [],
      permissionMap: {},
    };
  }

  const today = getIndiaTodayDate();

  // Load all hr_role_assignments for this employee so we know both active
  // assignments and any promotion/role that was suspended or revoked.
  const { data: rawAssignments, error: assignmentError } = await admin
    .from("hr_role_assignments")
    .select(
      `
      id,
      promotion_id,
      hr_role,
      scope_type,
      status,
      effective_from,
      expires_at,
      departments:hr_assignment_departments(department_id),
      permissions:hr_assignment_permissions(module, action)
    `
    )
    .eq("employee_id", employee.id);

  const managedPromotionIds = new Set<string>();
  const managedRoles = new Set<string>();
  const assignments: ActiveHrAssignment[] = [];

  if (!assignmentError && rawAssignments) {
    for (const row of rawAssignments) {
      if (row.promotion_id) {
        managedPromotionIds.add(row.promotion_id);
      }
      managedRoles.add(row.hr_role);

      const isEffective = row.effective_from <= today;
      const isNotExpired = !row.expires_at || row.expires_at >= today;

      if (row.status === "active" && isEffective && isNotExpired) {
        assignments.push({
          id: row.id,
          hrRole: row.hr_role,
          scopeType:
            row.scope_type === "company_wide" ? "company_wide" : "department",
          effectiveFrom: row.effective_from,
          expiresAt: row.expires_at ?? null,
          departmentIds: (row.departments ?? []).map(
            (d: { department_id: string }) => d.department_id
          ),
          permissions: (row.permissions ?? []).map(
            (p: { module: string; action: string }) => ({
              module: p.module,
              action: p.action as HrAction,
            })
          ),
        });
      }
    }
  } else if (assignmentError) {
    console.error(
      "[HR Permissions] Failed to load hr_role_assignments:",
      assignmentError.message
    );
  }

  // Backward compatibility: resolve approved/applied employee_promotions whose
  // assignments have not yet been materialized in hr_role_assignments.
  const { data: approvedPromotions } = await admin
    .from("employee_promotions")
    .select("id, hr_roles, hr_role_scopes, effective_date, status")
    .eq("employee_id", employee.id)
    .in("status", ["approved", "applied"])
    .lte("effective_date", today);

  for (const promo of approvedPromotions ?? []) {
    if (managedPromotionIds.has(promo.id)) continue;
    const promoRoles = Array.isArray(promo.hr_roles) ? promo.hr_roles : [];
    const scopesObj =
      promo.hr_role_scopes && typeof promo.hr_role_scopes === "object"
        ? (promo.hr_role_scopes as Record<string, Record<string, unknown>>)
        : {};

    for (const rawRole of promoRoles) {
      if (!HR_SPECIALIZATIONS.includes(rawRole as HrSpecialization)) continue;
      const hrRole = rawRole as HrSpecialization;
      if (managedRoles.has(hrRole)) continue;

      const scopeData = scopesObj[hrRole];
      const isCompanyWide = scopeData?.scope === "all";
      const expiresAt =
        typeof scopeData?.expires_at === "string" ? scopeData.expires_at : null;
      if (expiresAt && expiresAt < today) continue;

      const deptIdsFromArray = Array.isArray(scopeData?.department_ids)
        ? (scopeData.department_ids as unknown[])
            .filter((d): d is string => typeof d === "string" && d.length > 0)
        : [];
      const singleDeptId =
        typeof scopeData?.department_id === "string" &&
        scopeData.department_id.length > 0
          ? [scopeData.department_id]
          : [];
      const resolvedDeptIds =
        deptIdsFromArray.length > 0
          ? deptIdsFromArray
          : singleDeptId.length > 0
            ? singleDeptId
            : employee.department_id
              ? [employee.department_id]
              : [];

      const rawPerms = Array.isArray(scopeData?.permissions)
        ? (scopeData.permissions as Array<{ module?: string; action?: string }>)
        : [];
      const validExplicitPerms = rawPerms
        .filter(
          (p): p is { module: string; action: HrAction } =>
            typeof p?.module === "string" &&
            typeof p?.action === "string" &&
            isValidModuleAction(p.module, p.action)
        )
        .map((p) => ({ module: p.module, action: p.action }));

      const resolvedPerms =
        validExplicitPerms.length > 0
          ? validExplicitPerms
          : getOperationalPermissionsForRole(hrRole);

      managedRoles.add(hrRole);
      assignments.push({
        id: `promo-${promo.id}-${hrRole}`,
        hrRole,
        scopeType: isCompanyWide ? "company_wide" : "department",
        effectiveFrom: promo.effective_date,
        expiresAt,
        departmentIds: isCompanyWide ? [] : resolvedDeptIds,
        permissions: resolvedPerms,
      });
    }
  }

  // Fallback for legacy employees.is_*_hr boolean flags not yet represented
  // by hr_role_assignments or employee_promotions.
  const legacyFlagMap: Array<[boolean | null | undefined, HrSpecialization]> = [
    [employee.is_recruitment_hr, "recruitment"],
    [employee.is_onboarding_hr, "onboarding"],
    [employee.is_attendance_hr, "attendance"],
    [employee.is_payroll_hr, "payroll"],
  ];

  for (const [flag, hrRole] of legacyFlagMap) {
    if (flag === true && !managedRoles.has(hrRole)) {
      assignments.push({
        id: `legacy-${employee.id}-${hrRole}`,
        hrRole,
        scopeType: "department",
        effectiveFrom: today,
        expiresAt: null,
        departmentIds: employee.department_id ? [employee.department_id] : [],
        permissions: getOperationalPermissionsForRole(hrRole),
      });
    }
  }

  // Merge permissions across all active assignments without privilege escalation.
  const permissionMap: Record<string, PermissionScope> = {};
  const specializationSet = new Set<HrSpecialization>();

  for (const assignment of assignments) {
    if (
      HR_SPECIALIZATIONS.includes(assignment.hrRole as HrSpecialization) &&
      assignment.permissions.length > 0
    ) {
      specializationSet.add(assignment.hrRole as HrSpecialization);
    }

    for (const perm of assignment.permissions) {
      const key = permissionKey(perm.module, perm.action);
      const existing = permissionMap[key];

      if (assignment.scopeType === "company_wide") {
        permissionMap[key] = {
          scopeType: "company_wide",
          departmentIds: null,
        };
      } else if (!existing) {
        permissionMap[key] = {
          scopeType: "department",
          departmentIds: [...new Set(assignment.departmentIds)],
        };
      } else if (existing.scopeType === "department") {
        permissionMap[key] = {
          scopeType: "department",
          departmentIds: [
            ...new Set([...existing.departmentIds, ...assignment.departmentIds]),
          ],
        };
      }
    }
  }

  const isPromotedHR = Object.keys(permissionMap).length > 0;

  // Every promoted HR receives baseline read-only view access to:
  // Employee Directory, Attendance & Shifts, Leave Management, and Events & Holiday Calendar,
  // strictly scoped to company-wide (if any assignment is company-wide) or their assigned departments.
  if (isPromotedHR) {
    const hasCompanyWide = assignments.some(
      (a) => a.scopeType === "company_wide"
    );
    const baselineDeptIds = [
      ...new Set(assignments.flatMap((a) => a.departmentIds)),
    ];
    const baselineScope: PermissionScope = hasCompanyWide
      ? { scopeType: "company_wide", departmentIds: null }
      : { scopeType: "department", departmentIds: baselineDeptIds };

    const baselineViewKeys = [
      "employees.directory:view",
      "attendance.logs:view",
      "attendance.reports:view",
      "leave.requests:view",
      "events.calendar:view",
    ];

    for (const key of baselineViewKeys) {
      const existing = permissionMap[key];
      if (!existing) {
        permissionMap[key] = baselineScope;
      } else if (baselineScope.scopeType === "company_wide") {
        permissionMap[key] = { scopeType: "company_wide", departmentIds: null };
      } else if (existing.scopeType === "department") {
        permissionMap[key] = {
          scopeType: "department",
          departmentIds: [
            ...new Set([
              ...existing.departmentIds,
              ...baselineScope.departmentIds,
            ]),
          ],
        };
      }
    }
  }

  return {
    authenticated: true,
    userId: user.id,
    email,
    fullName,
    role,
    isFullHrOrCeo: false,
    isPromotedHR,
    employeeId: employee.id,
    employeeDepartmentId: employee.department_id ?? null,
    employeeDesignation: employee.designation ?? null,
    assignments,
    specializations: Array.from(specializationSet),
    permissionMap,
  };
}

/**
 * Checks whether the context grants `action` on `module` (and optionally for `targetDepartmentId`).
 */
export function hasPermission(
  ctx: HrAccessContext | null,
  module: string,
  action: HrAction,
  targetDepartmentId?: string | null
): boolean {
  if (!ctx) return false;
  if (ctx.isFullHrOrCeo) return true;

  const scope = ctx.permissionMap[permissionKey(module, action)];
  if (!scope) return false;

  if (scope.scopeType === "company_wide") return true;

  if (targetDepartmentId !== undefined) {
    if (!targetDepartmentId) return false;
    return scope.departmentIds.includes(targetDepartmentId);
  }

  return scope.departmentIds.length > 0;
}

/**
 * Checks whether the context grants ANY action on ANY module within a specialization.
 */
export function hasSpecializationAccess(
  ctx: HrAccessContext | null,
  specialization: HrSpecialization
): boolean {
  if (!ctx) return false;
  if (ctx.isFullHrOrCeo) return true;

  return HR_PERMISSION_CATALOG.some(
    (def) =>
      def.specialization === specialization &&
      def.actions.some((action) => hasPermission(ctx, def.module, action))
  );
}

/**
 * Returns `null` when the user has company-wide (or full HR/CEO) access for
 * `(module, action)`, or an array of allowed department UUIDs when department-scoped.
 */
export function getAllowedDepartmentIds(
  ctx: HrAccessContext | null,
  module: string,
  action: HrAction
): string[] | null {
  if (!ctx) return [];
  if (ctx.isFullHrOrCeo) return null;

  const scope = ctx.permissionMap[permissionKey(module, action)];
  if (!scope) return [];

  return scope.scopeType === "company_wide" ? null : scope.departmentIds;
}

/**
 * Extracts a client-safe list of granted `"module:action"` strings for UI gating.
 */
export function getGrantedPermissionKeys(ctx: HrAccessContext): string[] {
  if (ctx.isFullHrOrCeo) {
    return HR_PERMISSION_CATALOG.flatMap((def) =>
      def.actions.map((action) => permissionKey(def.module, action))
    );
  }
  return Object.keys(ctx.permissionMap);
}

export async function logHrAuditEvent(params: {
  actorUserId: string | null;
  targetEmployeeId?: string | null;
  assignmentId?: string | null;
  eventType: string;
  module?: string | null;
  action?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const admin = await createAdminClient();
    await admin.from("hr_permission_audit_logs").insert({
      actor_user_id: params.actorUserId,
      target_employee_id: params.targetEmployeeId ?? null,
      assignment_id: params.assignmentId ?? null,
      event_type: params.eventType,
      module: params.module ?? null,
      action: params.action ?? null,
      metadata: params.metadata ?? {},
    });
  } catch (err) {
    console.error("[HR Audit] Failed to write audit log:", err);
  }
}

export type RequireHrPermissionResult =
  | { ok: true; context: HrAccessContext; allowedDepartmentIds: string[] | null }
  | { ok: false; status: 401 | 403; error: string };

/**
 * Server-side guard for API routes and Server Actions.
 * Enforces authentication, module+action permission, department scope,
 * and self-approval / self-modification prevention.
 */
export async function requireHrPermission(
  module: string,
  action: HrAction,
  options?: {
    targetDepartmentId?: string | null;
    targetEmployeeId?: string | null;
    preventSelfAction?: boolean;
  }
): Promise<RequireHrPermissionResult> {
  const context = await getHrAccessContext();

  if (!context) {
    return { ok: false, status: 401, error: "Unauthorized." };
  }

  const preventSelf =
    options?.preventSelfAction ??
    ["approve", "reject", "execute"].includes(action);

  if (
    preventSelf &&
    options?.targetEmployeeId &&
    context.employeeId &&
    options.targetEmployeeId === context.employeeId
  ) {
    await logHrAuditEvent({
      actorUserId: context.userId,
      targetEmployeeId: options.targetEmployeeId,
      eventType: "self_approval_blocked",
      module,
      action,
    });

    return {
      ok: false,
      status: 403,
      error: "You cannot approve, reject, or execute this action on your own record.",
    };
  }

  if (!hasPermission(context, module, action, options?.targetDepartmentId)) {
    await logHrAuditEvent({
      actorUserId: context.userId,
      targetEmployeeId: options?.targetEmployeeId ?? null,
      eventType: "access_denied",
      module,
      action,
      metadata: {
        targetDepartmentId: options?.targetDepartmentId ?? null,
      },
    });

    return {
      ok: false,
      status: 403,
      error: "You do not have permission to perform this action.",
    };
  }

  const allowedDepartmentIds = getAllowedDepartmentIds(context, module, action);

  return {
    ok: true,
    context,
    allowedDepartmentIds,
  };
}
