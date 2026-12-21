import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import { getMonthlyCtc } from "@/lib/payroll/master-payroll-engine";
import {
  HR_PERMISSION_CATALOG,
  HR_SPECIALIZATIONS,
  isValidModuleAction,
  logHrAuditEvent,
  type HrSpecialization,
} from "@/lib/hr-permissions";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LEGACY_HR_ROLES = new Set([
  "payroll",
  "onboarding",
  "recruitment",
  "attendance",
]);

interface NormalizedHrAssignmentSpec {
  hrRole: HrSpecialization;
  scopeType: "department" | "company_wide";
  departmentIds: string[];
  expiresAt: string | null;
  permissions: Array<{ module: string; action: string }>;
}

async function verifyAccess() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Unauthorized", status: 401 };
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  const role = String(profile?.role ?? "").toLowerCase();

  if (error || !["hr", "ceo"].includes(role)) {
    return { error: "Only HR and CEO can access promotions.", status: 403 };
  }

  return { user, role };
}

// GET: HR and CEO can view promotion history, requests, and departments.
export async function GET() {
  try {
    const auth = await verifyAccess();

    if ("error" in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const admin = await createAdminClient();

    const [promotionsRes, assignmentsRes, departmentsRes] = await Promise.all([
      admin
        .from("employee_promotions")
        .select(`
          *,
          employee:employees(
            id,
            employee_id,
            first_name,
            last_name,
            email,
            designation,
            salary,
            status
          ),
          designation:designations(
            id,
            name
          )
        `)
        .order("created_at", { ascending: false }),
      admin
        .from("hr_role_assignments")
        .select(`
          id,
          promotion_id,
          hr_role,
          scope_type,
          status,
          effective_from,
          expires_at,
          departments:hr_assignment_departments(
            department_id,
            department:departments(id, name)
          ),
          permissions:hr_assignment_permissions(module, action)
        `)
        .not("promotion_id", "is", null),
      admin.from("departments").select("id, name").order("name"),
    ]);

    if (promotionsRes.error) throw promotionsRes.error;
    if (departmentsRes.error) throw departmentsRes.error;

    const assignmentsByPromo = new Map<string, unknown[]>();
    if (!assignmentsRes.error) {
      for (const a of assignmentsRes.data ?? []) {
        if (!a.promotion_id) continue;
        const existing = assignmentsByPromo.get(a.promotion_id) ?? [];
        existing.push(a);
        assignmentsByPromo.set(a.promotion_id, existing);
      }
    }

    const promotions = (promotionsRes.data ?? []).map((p) => ({
      ...p,
      hr_assignments: assignmentsByPromo.get(p.id) ?? [],
    }));

    return NextResponse.json({
      success: true,
      promotions,
      departments: departmentsRes.data ?? [],
    });
  } catch (error) {
    console.error("Promotion GET error:", error);

    return NextResponse.json(
      { error: "Failed to load promotion requests." },
      { status: 500 }
    );
  }
}

// POST: HR creates a promotion request.
export async function POST(request: Request) {
  try {
    const auth = await verifyAccess();

    if ("error" in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    if (auth.role !== "hr") {
      return NextResponse.json(
        { error: "Only HR can create promotion requests." },
        { status: 403 }
      );
    }

    const body = await request.json();

    const employeeId = String(body.employee_id ?? "").trim();
    const designationName = String(body.new_designation_name ?? "").trim();
    const effectiveDate = String(body.effective_date ?? "").trim();

    if (!employeeId || !designationName || !effectiveDate) {
      return NextResponse.json(
        {
          error: "Employee, new designation, and effective date are required.",
        },
        { status: 400 }
      );
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
      return NextResponse.json(
        { error: "Invalid effective date." },
        { status: 400 }
      );
    }

    const parsedDate = new Date(`${effectiveDate}T00:00:00.000Z`);

    if (
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== effectiveDate
    ) {
      return NextResponse.json(
        { error: "Invalid effective date." },
        { status: 400 }
      );
    }

    const isHrDesignation = designationName.toLowerCase() === "hr";

    const requestedHrRoles: unknown = body.hr_roles ?? [];

    if (!Array.isArray(requestedHrRoles)) {
      return NextResponse.json(
        { error: "HR roles must be provided as an array." },
        { status: 400 }
      );
    }

    const hrRoles: HrSpecialization[] = isHrDesignation
      ? [...new Set(requestedHrRoles.map((r) => String(r ?? "").trim()))].filter(
          (r): r is HrSpecialization =>
            HR_SPECIALIZATIONS.includes(r as HrSpecialization)
        )
      : [];

    if (
      isHrDesignation &&
      requestedHrRoles.some(
        (role) =>
          typeof role !== "string" ||
          !HR_SPECIALIZATIONS.includes(role as HrSpecialization)
      )
    ) {
      return NextResponse.json(
        { error: "One or more selected HR specializations are invalid." },
        { status: 400 }
      );
    }

    if (isHrDesignation && hrRoles.length === 0) {
      return NextResponse.json(
        {
          error:
            "Select at least one HR specialization for an HR designation.",
        },
        { status: 400 }
      );
    }

    const rawScopesInput: unknown = body.hr_role_scopes ?? {};
    const rawPermsInput: unknown = body.hr_role_permissions ?? {};

    if (
      !rawScopesInput ||
      typeof rawScopesInput !== "object" ||
      Array.isArray(rawScopesInput)
    ) {
      return NextResponse.json(
        { error: "HR department scopes must be an object." },
        { status: 400 }
      );
    }

    if (
      !rawPermsInput ||
      typeof rawPermsInput !== "object" ||
      Array.isArray(rawPermsInput)
    ) {
      return NextResponse.json(
        { error: "HR permissions must be an object." },
        { status: 400 }
      );
    }

    const rawScopes = rawScopesInput as Record<string, unknown>;
    const rawPerms = rawPermsInput as Record<string, unknown>;

    const normalizedSpecs: NormalizedHrAssignmentSpec[] = [];
    const allReferencedDeptIds = new Set<string>();

    if (isHrDesignation) {
      for (const hrRole of hrRoles) {
        const scopeValue = rawScopes[hrRole];
        if (
          !scopeValue ||
          typeof scopeValue !== "object" ||
          Array.isArray(scopeValue)
        ) {
          return NextResponse.json(
            {
              error: `Access scope is required for ${hrRole.replace("_", " ")} HR.`,
            },
            { status: 400 }
          );
        }

        const scopeObj = scopeValue as Record<string, unknown>;
        const scopeMode = String(scopeObj.scope ?? "").trim();

        let scopeType: "department" | "company_wide";
        let departmentIds: string[] = [];

        if (scopeMode === "all" || scopeMode === "company_wide") {
          scopeType = "company_wide";
        } else if (scopeMode === "department") {
          scopeType = "department";
          const deptList = Array.isArray(scopeObj.department_ids)
            ? scopeObj.department_ids
            : typeof scopeObj.department_id === "string"
              ? [scopeObj.department_id]
              : [];

          departmentIds = [
            ...new Set(
              deptList
                .map((d) => String(d ?? "").trim())
                .filter((d) => UUID_REGEX.test(d))
            ),
          ];

          if (departmentIds.length === 0) {
            return NextResponse.json(
              {
                error: `Select at least one department for ${hrRole.replace("_", " ")} HR.`,
              },
              { status: 400 }
            );
          }

          departmentIds.forEach((id) => allReferencedDeptIds.add(id));
        } else {
          return NextResponse.json(
            {
              error: `Invalid access scope for ${hrRole.replace("_", " ")} HR.`,
            },
            { status: 400 }
          );
        }

        const expiresAt = scopeObj.expires_at
          ? String(scopeObj.expires_at).trim()
          : null;

        if (
          expiresAt &&
          (!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) || expiresAt < effectiveDate)
        ) {
          return NextResponse.json(
            {
              error: `Expiry date for ${hrRole.replace("_", " ")} HR must be on or after the effective date.`,
            },
            { status: 400 }
          );
        }

        const rolePermsRaw = Array.isArray(rawPerms[hrRole])
          ? (rawPerms[hrRole] as unknown[])
          : Array.isArray(scopeObj.permissions)
            ? (scopeObj.permissions as unknown[])
            : [];

        const allowedModulesForRole = new Set(
          HR_PERMISSION_CATALOG.filter((m) => m.specialization === hrRole).map(
            (m) => m.module
          )
        );

        const validPermissions: Array<{ module: string; action: string }> = [];
        const seen = new Set<string>();

        for (const item of rolePermsRaw) {
          if (!item || typeof item !== "object") continue;
          const mod = String((item as Record<string, unknown>).module ?? "").trim();
          const act = String((item as Record<string, unknown>).action ?? "").trim();
          if (!allowedModulesForRole.has(mod) || !isValidModuleAction(mod, act)) {
            return NextResponse.json(
              {
                error: `Invalid module/action permission (${mod}:${act}) for ${hrRole}.`,
              },
              { status: 400 }
            );
          }
          const key = `${mod}:${act}`;
          if (!seen.has(key)) {
            seen.add(key);
            validPermissions.push({ module: mod, action: act });
          }
        }

        if (validPermissions.length === 0) {
          return NextResponse.json(
            {
              error: `Select at least one granular permission for ${hrRole.replace("_", " ")} HR.`,
            },
            { status: 400 }
          );
        }

        normalizedSpecs.push({
          hrRole,
          scopeType,
          departmentIds,
          expiresAt,
          permissions: validPermissions,
        });
      }
    }

    let newAnnualCtc: number | null = null;

    if (
      body.new_annual_ctc !== undefined &&
      body.new_annual_ctc !== null &&
      body.new_annual_ctc !== ""
    ) {
      newAnnualCtc = Number(body.new_annual_ctc);

      if (!Number.isFinite(newAnnualCtc) || newAnnualCtc <= 0) {
        return NextResponse.json(
          { error: "New annual CTC must be greater than zero." },
          { status: 400 }
        );
      }
    }

    const admin = await createAdminClient();

    if (allReferencedDeptIds.size > 0) {
      const deptIdArray = Array.from(allReferencedDeptIds);
      const { data: validDepartments, error: deptError } = await admin
        .from("departments")
        .select("id")
        .in("id", deptIdArray);

      if (deptError) throw deptError;
      if ((validDepartments ?? []).length !== deptIdArray.length) {
        return NextResponse.json(
          { error: "One or more selected departments do not exist." },
          { status: 400 }
        );
      }
    }

    // Always fetch the latest employee record from the database.
    const { data: employee, error: employeeError } = await admin
      .from("employees")
      .select("id, user_id, employee_id, first_name, last_name, designation, salary, status")
      .eq("id", employeeId)
      .maybeSingle();

    if (employeeError) throw employeeError;

    if (!employee) {
      return NextResponse.json(
        { error: "Employee not found." },
        { status: 404 }
      );
    }

    if (String(employee.status ?? "").toLowerCase() !== "active") {
      return NextResponse.json(
        { error: "Only active employees can receive promotion requests." },
        { status: 400 }
      );
    }

    const { data: allDesignations, error: designationsError } = await admin
      .from("designations")
      .select("id, name, is_active");

    if (designationsError) throw designationsError;

    const matchingDesignation = (allDesignations ?? []).find(
      (item) =>
        item.name.trim().toLowerCase() === designationName.toLowerCase()
    );

    if (matchingDesignation && !matchingDesignation.is_active) {
      return NextResponse.json(
        {
          error:
            "This designation exists but is inactive. Please activate it first.",
        },
        { status: 400 }
      );
    }

    let designation = matchingDesignation;

    if (!designation) {
      const { data: createdDesignation, error: createDesignationError } =
        await admin
          .from("designations")
          .insert({
            name: designationName,
            is_active: true,
            sort_order: 0,
          })
          .select("id, name, is_active")
          .single();

      if (createDesignationError?.code === "23505") {
        const { data: refreshedDesignations, error: refreshError } = await admin
          .from("designations")
          .select("id, name, is_active");

        if (refreshError) throw refreshError;

        designation = (refreshedDesignations ?? []).find(
          (item) =>
            item.name.trim().toLowerCase() === designationName.toLowerCase() &&
            item.is_active
        );

        if (!designation) throw createDesignationError;
      } else if (createDesignationError) {
        throw createDesignationError;
      } else {
        designation = createdDesignation;
      }
    }

    if (!designation) {
      return NextResponse.json(
        { error: "Unable to resolve the selected designation." },
        { status: 400 }
      );
    }

    if (
      !isHrDesignation &&
      String(employee.designation ?? "").trim().toLowerCase() ===
        designation.name.trim().toLowerCase()
    ) {
      return NextResponse.json(
        { error: "Employee already has this designation." },
        { status: 400 }
      );
    }

    // Protect against an existing pending or approved request.
    const { data: existing, error: existingError } = await admin
      .from("employee_promotions")
      .select("id")
      .eq("employee_id", employeeId)
      .eq("effective_date", effectiveDate)
      .in("status", ["pending", "approved"])
      .limit(1);

    if (existingError) throw existingError;

    if (existing && existing.length > 0) {
      return NextResponse.json(
        {
          error:
            "A pending or approved promotion already exists for this employee and effective date.",
        },
        { status: 409 }
      );
    }

    const oldMonthlyCtc = getMonthlyCtc(employee.salary);

    const hrRoleScopesPayload: Record<string, unknown> = {};
    for (const spec of normalizedSpecs) {
      hrRoleScopesPayload[spec.hrRole] = {
        scope: spec.scopeType === "company_wide" ? "all" : "department",
        department_id: spec.departmentIds[0] ?? null,
        department_ids: spec.departmentIds,
        expires_at: spec.expiresAt,
        permissions: spec.permissions,
      };
    }

    let insertResult = await admin
      .from("employee_promotions")
      .insert({
        employee_id: employeeId,
        old_designation: employee.designation ?? null,
        new_designation_id: designation.id,
        new_designation_name: designation.name,
        old_monthly_ctc: oldMonthlyCtc,
        new_annual_ctc: newAnnualCtc,
        effective_date: effectiveDate,
        hr_roles: hrRoles,
        hr_role_scopes: hrRoleScopesPayload,
        status: "pending",
        created_by: auth.user.id,
      })
      .select("*")
      .single();

    // Fallback if a legacy DB check constraint restricts hr_roles or omits hr_role_scopes
    if (insertResult.error) {
      if (insertResult.error.code === "23514" || /hr_role_scopes/i.test(insertResult.error.message)) {
        const legacyRolesOnly = hrRoles.filter((r) => LEGACY_HR_ROLES.has(r));
        insertResult = await admin
          .from("employee_promotions")
          .insert({
            employee_id: employeeId,
            old_designation: employee.designation ?? null,
            new_designation_id: designation.id,
            new_designation_name: designation.name,
            old_monthly_ctc: oldMonthlyCtc,
            new_annual_ctc: newAnnualCtc,
            effective_date: effectiveDate,
            hr_roles: legacyRolesOnly,
            status: "pending",
            created_by: auth.user.id,
          })
          .select("*")
          .single();
      }
    }

    if (insertResult.error) {
      if (insertResult.error.code === "23505") {
        return NextResponse.json(
          { error: "A promotion already exists for this employee and date." },
          { status: 409 }
        );
      }
      throw insertResult.error;
    }

    const promotion = insertResult.data;

    // Create pending granular HR assignments tied to this promotion;
    // they become active only when the CEO approves the promotion.
    for (const spec of normalizedSpecs) {
      const { data: assignment, error: assignErr } = await admin
        .from("hr_role_assignments")
        .insert({
          employee_id: employeeId,
          promotion_id: promotion.id,
          hr_role: spec.hrRole,
          scope_type: spec.scopeType,
          status: "pending",
          effective_from: effectiveDate,
          expires_at: spec.expiresAt,
          assigned_by: auth.user.id,
          notes: `Requested via promotion to ${designation.name}`,
        })
        .select("id")
        .single();

      if (assignErr) throw assignErr;

      if (spec.scopeType === "department" && spec.departmentIds.length > 0) {
        const { error: deptErr } = await admin
          .from("hr_assignment_departments")
          .insert(
            spec.departmentIds.map((deptId) => ({
              assignment_id: assignment.id,
              department_id: deptId,
            }))
          );
        if (deptErr) throw deptErr;
      }

      const { error: permErr } = await admin
        .from("hr_assignment_permissions")
        .insert(
          spec.permissions.map((p) => ({
            assignment_id: assignment.id,
            module: p.module,
            action: p.action,
          }))
        );
      if (permErr) throw permErr;

      await logHrAuditEvent({
        actorUserId: auth.user.id,
        targetEmployeeId: employeeId,
        assignmentId: assignment.id,
        eventType: "promotion_assignment_requested",
        metadata: {
          promotionId: promotion.id,
          hrRole: spec.hrRole,
          scopeType: spec.scopeType,
          departmentIds: spec.departmentIds,
          permissions: spec.permissions.map((p) => `${p.module}:${p.action}`),
          effectiveDate,
          expiresAt: spec.expiresAt,
        },
      });
    }

    // Notify all CEO users about the new promotion request.
    const { data: ceoRecipients, error: ceoRecipientsError } = await admin
      .from("profiles")
      .select("id")
      .eq("role", "ceo");

    if (ceoRecipientsError) {
      console.error(
        "[Promotion] Failed to fetch CEO notification recipients:",
        ceoRecipientsError.message
      );
    } else if (ceoRecipients && ceoRecipients.length > 0) {
      const employeeName =
        `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim() ||
        employee.employee_id;

      const notificationRows = ceoRecipients.map((recipient) => ({
        employee_id: employee.id,
        recipient_user_id: recipient.id,
        title: "Promotion Approval Required",
        message: `${employeeName} (${employee.employee_id}) has a promotion request from ${employee.designation ?? "—"} to ${designation.name}, effective ${effectiveDate}. Please review and approve or reject it.`,
        type: "promotion",
        is_read: false,
      }));

      const { error: notificationError } = await admin
        .from("notifications")
        .insert(notificationRows);

      if (notificationError) {
        console.error(
          "[Promotion] CEO notification insert failed:",
          notificationError.message
        );
      }
    }

    return NextResponse.json(
      {
        success: true,
        message: "Promotion request created successfully.",
        promotion,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Promotion POST error:", error);

    return NextResponse.json(
      { error: "Failed to create promotion request." },
      { status: 500 }
    );
  }
}
