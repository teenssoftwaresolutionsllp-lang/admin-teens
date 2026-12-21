import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import {
  HR_PERMISSION_CATALOG,
  HR_SPECIALIZATIONS,
  getOperationalPermissionsForRole,
  isValidModuleAction,
  logHrAuditEvent,
  type HrAction,
  type HrSpecialization,
} from "@/lib/hr-permissions";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function verifyHrOrCeo() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Unauthorized.", status: 401 as const };
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role, full_name")
    .eq("id", user.id)
    .maybeSingle();

  const role = String(profile?.role ?? "").toLowerCase();
  if (error || !["hr", "ceo"].includes(role)) {
    return {
      error: "Only HR and CEO can manage HR role assignments.",
      status: 403 as const,
    };
  }

  return { user, role: role as "hr" | "ceo", fullName: profile?.full_name ?? "HR/CEO" };
}

export async function GET() {
  try {
    const auth = await verifyHrOrCeo();
    if ("error" in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const admin = await createAdminClient();

    const [assignmentsRes, departmentsRes, auditRes, promotionsRes] =
      await Promise.all([
        admin
          .from("hr_role_assignments")
          .select(
            `
          *,
          employee:employees(
            id,
            employee_id,
            first_name,
            last_name,
            email,
            designation,
            department_id,
            status
          ),
          departments:hr_assignment_departments(
            department_id,
            department:departments(id, name)
          ),
          permissions:hr_assignment_permissions(
            id,
            module,
            action
          )
        `
          )
          .order("created_at", { ascending: false }),
        admin.from("departments").select("id, name").order("name"),
        admin
          .from("hr_permission_audit_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(50),
        admin
          .from("employee_promotions")
          .select(
            `
            id,
            employee_id,
            hr_roles,
            hr_role_scopes,
            effective_date,
            status,
            created_at,
            employee:employees(
              id,
              employee_id,
              first_name,
              last_name,
              email,
              designation,
              department_id,
              status
            )
          `
          )
          .in("status", ["pending", "approved", "applied"])
          .order("created_at", { ascending: false }),
      ]);

    if (assignmentsRes.error) throw assignmentsRes.error;
    if (departmentsRes.error) throw departmentsRes.error;

    const departmentsList = departmentsRes.data ?? [];
    const deptById = new Map<string, { id: string; name: string }>(
      departmentsList.map((d) => [d.id, d])
    );

    const existingAssignments = assignmentsRes.data ?? [];
    const managedPromoRoleKeys = new Set<string>();
    for (const row of existingAssignments) {
      if (row.promotion_id) {
        managedPromoRoleKeys.add(`${row.promotion_id}::${row.hr_role}`);
      }
    }

    const mergedAssignments: unknown[] = [...existingAssignments];

    // Include unsynced employee_promotions (including pending & future-dated effective_date)
    if (!promotionsRes.error) {
      for (const promo of promotionsRes.data ?? []) {
        const promoRoles = Array.isArray(promo.hr_roles) ? promo.hr_roles : [];
        if (promoRoles.length === 0) continue;

        const scopesObj =
          promo.hr_role_scopes && typeof promo.hr_role_scopes === "object"
            ? (promo.hr_role_scopes as Record<string, Record<string, unknown>>)
            : {};

        const emp = Array.isArray(promo.employee)
          ? promo.employee[0]
          : promo.employee;

        for (const rawRole of promoRoles) {
          if (!HR_SPECIALIZATIONS.includes(rawRole as HrSpecialization)) continue;
          const hrRole = rawRole as HrSpecialization;
          if (managedPromoRoleKeys.has(`${promo.id}::${hrRole}`)) continue;

          const scopeData = scopesObj[hrRole];
          const isCompanyWide = scopeData?.scope === "all";
          const expiresAt =
            typeof scopeData?.expires_at === "string"
              ? scopeData.expires_at
              : null;

          const deptIdsFromArray = Array.isArray(scopeData?.department_ids)
            ? (scopeData.department_ids as unknown[]).filter(
                (d): d is string => typeof d === "string" && d.length > 0
              )
            : [];
          const singleDeptId =
            typeof scopeData?.department_id === "string" &&
            scopeData.department_id.length > 0
              ? [scopeData.department_id]
              : [];
          const resolvedDeptIds = isCompanyWide
            ? []
            : deptIdsFromArray.length > 0
              ? deptIdsFromArray
              : singleDeptId.length > 0
                ? singleDeptId
                : emp?.department_id
                  ? [emp.department_id]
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

          mergedAssignments.push({
            id: `promo-${promo.id}-${hrRole}`,
            employee_id: promo.employee_id,
            promotion_id: promo.id,
            hr_role: hrRole,
            scope_type: isCompanyWide ? "company_wide" : "department",
            status: promo.status === "pending" ? "pending" : "active",
            effective_from: promo.effective_date,
            expires_at: expiresAt,
            revoke_reason: null,
            notes: "Loaded from employee promotion",
            created_at: promo.created_at,
            employee: emp ?? null,
            departments: resolvedDeptIds.map((deptId) => ({
              department_id: deptId,
              department: deptById.get(deptId) ?? null,
            })),
            permissions: resolvedPerms.map((p, idx) => ({
              id: `promo-perm-${promo.id}-${hrRole}-${idx}`,
              module: p.module,
              action: p.action,
            })),
          });
        }
      }
    }

    return NextResponse.json({
      success: true,
      assignments: mergedAssignments,
      departments: departmentsList,
      auditLogs: auditRes.data ?? [],
    });
  } catch (error) {
    console.error("HR Assignments GET error:", error);
    return NextResponse.json(
      { error: "Failed to load HR role assignments." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await verifyHrOrCeo();
    if ("error" in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await request.json();

    const employeeId = String(body.employee_id ?? "").trim();
    const hrRole = String(body.hr_role ?? "").trim() as HrSpecialization;
    const scopeType = String(body.scope_type ?? "").trim();
    const effectiveFrom =
      String(body.effective_from ?? "").trim() ||
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
    const expiresAt = body.expires_at ? String(body.expires_at).trim() : null;
    const notes = body.notes ? String(body.notes).trim() : null;

    if (!UUID_REGEX.test(employeeId)) {
      return NextResponse.json(
        { error: "Valid employee_id is required." },
        { status: 400 }
      );
    }

    if (!HR_SPECIALIZATIONS.includes(hrRole)) {
      return NextResponse.json(
        { error: "Invalid specialized HR role." },
        { status: 400 }
      );
    }

    if (scopeType !== "department" && scopeType !== "company_wide") {
      return NextResponse.json(
        { error: "Scope type must be 'department' or 'company_wide'." },
        { status: 400 }
      );
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
      return NextResponse.json(
        { error: "Invalid effective_from date format (YYYY-MM-DD)." },
        { status: 400 }
      );
    }

    if (expiresAt) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) || expiresAt < effectiveFrom) {
        return NextResponse.json(
          { error: "expires_at must be a valid date on or after effective_from." },
          { status: 400 }
        );
      }
    }

    const rawDeptIds: unknown[] = Array.isArray(body.department_ids)
      ? body.department_ids
      : [];
    const departmentIds = [
      ...new Set(
        rawDeptIds
          .map((id) => String(id ?? "").trim())
          .filter((id) => UUID_REGEX.test(id))
      ),
    ];

    if (scopeType === "department" && departmentIds.length === 0) {
      return NextResponse.json(
        { error: "Select at least one department for department-specific scope." },
        { status: 400 }
      );
    }

    const rawPermissions: unknown[] = Array.isArray(body.permissions)
      ? body.permissions
      : [];

    const allowedModulesForRole = new Set(
      HR_PERMISSION_CATALOG.filter((m) => m.specialization === hrRole).map(
        (m) => m.module
      )
    );

    const validPermissions: Array<{ module: string; action: string }> = [];
    const seenPermKeys = new Set<string>();

    for (const item of rawPermissions) {
      if (!item || typeof item !== "object") continue;
      const mod = String((item as Record<string, unknown>).module ?? "").trim();
      const act = String((item as Record<string, unknown>).action ?? "").trim();
      if (!allowedModulesForRole.has(mod) || !isValidModuleAction(mod, act)) {
        return NextResponse.json(
          { error: `Invalid module/action permission (${mod}:${act}) for ${hrRole}.` },
          { status: 400 }
        );
      }
      const key = `${mod}:${act}`;
      if (!seenPermKeys.has(key)) {
        seenPermKeys.add(key);
        validPermissions.push({ module: mod, action: act });
      }
    }

    if (validPermissions.length === 0) {
      return NextResponse.json(
        { error: "Select at least one granular permission." },
        { status: 400 }
      );
    }

    const admin = await createAdminClient();

    // Verify employee exists & is active
    const { data: employee, error: empError } = await admin
      .from("employees")
      .select("id, user_id, first_name, last_name, employee_id, status")
      .eq("id", employeeId)
      .maybeSingle();

    if (empError) throw empError;
    if (!employee) {
      return NextResponse.json({ error: "Employee not found." }, { status: 404 });
    }
    if (String(employee.status ?? "").toLowerCase() !== "active") {
      return NextResponse.json(
        { error: "Only active employees can receive HR role assignments." },
        { status: 400 }
      );
    }
    if (employee.user_id && employee.user_id === auth.user.id && auth.role !== "ceo") {
      return NextResponse.json(
        { error: "You cannot assign HR permissions to yourself." },
        { status: 403 }
      );
    }

    // Verify departments exist if department-scoped
    if (scopeType === "department") {
      const { data: validDepts, error: deptError } = await admin
        .from("departments")
        .select("id")
        .in("id", departmentIds);

      if (deptError) throw deptError;
      if ((validDepts ?? []).length !== departmentIds.length) {
        return NextResponse.json(
          { error: "One or more selected departments do not exist." },
          { status: 400 }
        );
      }
    }

    // Insert assignment (independent of employee's profile role, designation, or department)
    const { data: assignment, error: insertError } = await admin
      .from("hr_role_assignments")
      .insert({
        employee_id: employeeId,
        hr_role: hrRole,
        scope_type: scopeType,
        status: "active",
        effective_from: effectiveFrom,
        expires_at: expiresAt,
        assigned_by: auth.user.id,
        approved_by: auth.role === "ceo" ? auth.user.id : null,
        notes,
      })
      .select("*")
      .single();

    if (insertError) throw insertError;

    if (scopeType === "department" && departmentIds.length > 0) {
      const { error: deptInsertError } = await admin
        .from("hr_assignment_departments")
        .insert(
          departmentIds.map((deptId) => ({
            assignment_id: assignment.id,
            department_id: deptId,
          }))
        );
      if (deptInsertError) throw deptInsertError;
    }

    const { error: permInsertError } = await admin
      .from("hr_assignment_permissions")
      .insert(
        validPermissions.map((p) => ({
          assignment_id: assignment.id,
          module: p.module,
          action: p.action,
        }))
      );

    if (permInsertError) throw permInsertError;

    await logHrAuditEvent({
      actorUserId: auth.user.id,
      targetEmployeeId: employee.id,
      assignmentId: assignment.id,
      eventType: "assignment_created",
      metadata: {
        hrRole,
        scopeType,
        departmentIds,
        permissionCount: validPermissions.length,
        permissions: validPermissions.map((p) => `${p.module}:${p.action}`),
        effectiveFrom,
        expiresAt,
      },
    });

    if (employee.user_id) {
      await admin.from("notifications").insert({
        employee_id: employee.id,
        recipient_user_id: employee.user_id,
        title: "New HR Workspace Assignment",
        message: `You have been assigned ${hrRole.replace("_", " ")} responsibilities (${scopeType === "company_wide" ? "Company-Wide" : `${departmentIds.length} department(s)`}) effective ${effectiveFrom}.`,
        type: "promotion",
        is_read: false,
      });
    }

    return NextResponse.json(
      {
        success: true,
        message: "HR role assignment created successfully.",
        assignment,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("HR Assignments POST error:", error);
    return NextResponse.json(
      { error: "Failed to create HR role assignment." },
      { status: 500 }
    );
  }
}
