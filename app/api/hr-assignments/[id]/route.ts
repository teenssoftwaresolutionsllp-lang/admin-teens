import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import {
  HR_PERMISSION_CATALOG,
  isValidModuleAction,
  logHrAuditEvent,
  type HrSpecialization,
} from "@/lib/hr-permissions";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RouteContext = { params: Promise<{ id: string }> };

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
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  const role = String(profile?.role ?? "").toLowerCase();
  if (error || !["hr", "ceo"].includes(role)) {
    return {
      error: "Only HR and CEO can modify HR role assignments.",
      status: 403 as const,
    };
  }

  return { user, role: role as "hr" | "ceo" };
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const auth = await verifyHrOrCeo();
    if ("error" in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "Invalid assignment ID." },
        { status: 400 }
      );
    }

    const admin = await createAdminClient();
    const { data: existing, error: fetchError } = await admin
      .from("hr_role_assignments")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (fetchError) throw fetchError;
    if (!existing) {
      return NextResponse.json(
        { error: "HR role assignment not found." },
        { status: 404 }
      );
    }

    const body = await request.json();
    const actionType = String(body.action ?? "update").toLowerCase();

    if (actionType === "revoke" || actionType === "suspend" || actionType === "activate") {
      const nextStatus =
        actionType === "revoke"
          ? "revoked"
          : actionType === "suspend"
            ? "suspended"
            : "active";

      if (existing.status === "revoked" && nextStatus === "active") {
        return NextResponse.json(
          { error: "Revoked assignments cannot be reactivated. Create a new assignment instead." },
          { status: 400 }
        );
      }

      const revokeReason = body.reason ? String(body.reason).trim() : null;

      const updatePayload: Record<string, unknown> = {
        status: nextStatus,
        updated_at: new Date().toISOString(),
      };

      if (nextStatus === "revoked") {
        updatePayload.revoked_by = auth.user.id;
        updatePayload.revoked_at = new Date().toISOString();
        updatePayload.revoke_reason = revokeReason;
      }

      const { data: updated, error: updateError } = await admin
        .from("hr_role_assignments")
        .update(updatePayload)
        .eq("id", id)
        .select("*")
        .single();

      if (updateError) throw updateError;

      // Keep legacy boolean flags on employees synced so login/workspace checks remain accurate
      const { data: activeAssignments } = await admin
        .from("hr_role_assignments")
        .select("hr_role")
        .eq("employee_id", existing.employee_id)
        .eq("status", "active");

      const activeRoles = new Set((activeAssignments ?? []).map((a) => a.hr_role));
      await admin
        .from("employees")
        .update({
          is_payroll_hr: activeRoles.has("payroll"),
          is_onboarding_hr: activeRoles.has("onboarding"),
          is_recruitment_hr: activeRoles.has("recruitment"),
          is_attendance_hr: activeRoles.has("attendance"),
          is_hr: activeRoles.size > 0,
        })
        .eq("id", existing.employee_id);

      await logHrAuditEvent({
        actorUserId: auth.user.id,
        targetEmployeeId: existing.employee_id,
        assignmentId: id,
        eventType: `assignment_${nextStatus}`,
        metadata: {
          hrRole: existing.hr_role,
          reason: revokeReason,
        },
      });

      return NextResponse.json({
        success: true,
        message: `Assignment marked as ${nextStatus}.`,
        assignment: updated,
      });
    }

    // Otherwise update scope, departments, expiry, or permissions
    const scopeType =
      body.scope_type !== undefined
        ? String(body.scope_type).trim()
        : existing.scope_type;

    if (scopeType !== "department" && scopeType !== "company_wide") {
      return NextResponse.json(
        { error: "Scope type must be 'department' or 'company_wide'." },
        { status: 400 }
      );
    }

    const expiresAt =
      body.expires_at !== undefined
        ? body.expires_at
          ? String(body.expires_at).trim()
          : null
        : existing.expires_at;

    if (
      expiresAt &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) || expiresAt < existing.effective_from)
    ) {
      return NextResponse.json(
        { error: "expires_at must be a valid date on or after effective_from." },
        { status: 400 }
      );
    }

    const departmentIds: string[] = Array.isArray(body.department_ids)
      ? [
          ...new Set(
            (body.department_ids as unknown[])
              .map((d) => String(d ?? "").trim())
              .filter((d) => UUID_REGEX.test(d))
          ),
        ]
      : [];

    if (scopeType === "department" && Array.isArray(body.department_ids) && departmentIds.length === 0) {
      return NextResponse.json(
        { error: "Select at least one department for department-specific scope." },
        { status: 400 }
      );
    }

    const { error: updateErr } = await admin
      .from("hr_role_assignments")
      .update({
        scope_type: scopeType,
        expires_at: expiresAt,
        notes: body.notes !== undefined ? String(body.notes ?? "").trim() || null : existing.notes,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);

    if (updateErr) throw updateErr;

    if (scopeType === "company_wide") {
      await admin
        .from("hr_assignment_departments")
        .delete()
        .eq("assignment_id", id);
    } else if (Array.isArray(body.department_ids)) {
      await admin
        .from("hr_assignment_departments")
        .delete()
        .eq("assignment_id", id);

      if (departmentIds.length > 0) {
        await admin.from("hr_assignment_departments").insert(
          departmentIds.map((deptId) => ({
            assignment_id: id,
            department_id: deptId,
          }))
        );
      }
    }

    let updatedPermissionKeys: string[] | undefined;

    if (Array.isArray(body.permissions)) {
      const hrRole = existing.hr_role as HrSpecialization;
      const allowedModulesForRole = new Set(
        HR_PERMISSION_CATALOG.filter((m) => m.specialization === hrRole).map(
          (m) => m.module
        )
      );

      const validPermissions: Array<{ module: string; action: string }> = [];
      const seen = new Set<string>();

      for (const item of body.permissions as unknown[]) {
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
        if (!seen.has(key)) {
          seen.add(key);
          validPermissions.push({ module: mod, action: act });
        }
      }

      if (validPermissions.length === 0) {
        return NextResponse.json(
          { error: "Select at least one granular permission." },
          { status: 400 }
        );
      }

      await admin
        .from("hr_assignment_permissions")
        .delete()
        .eq("assignment_id", id);

      await admin.from("hr_assignment_permissions").insert(
        validPermissions.map((p) => ({
          assignment_id: id,
          module: p.module,
          action: p.action,
        }))
      );

      updatedPermissionKeys = Array.from(seen);
    }

    await logHrAuditEvent({
      actorUserId: auth.user.id,
      targetEmployeeId: existing.employee_id,
      assignmentId: id,
      eventType: "assignment_updated",
      metadata: {
        hrRole: existing.hr_role,
        scopeType,
        departmentIds,
        expiresAt,
        permissions: updatedPermissionKeys,
      },
    });

    return NextResponse.json({
      success: true,
      message: "HR role assignment updated successfully.",
    });
  } catch (error) {
    console.error("HR Assignments PATCH error:", error);
    return NextResponse.json(
      { error: "Failed to update HR role assignment." },
      { status: 500 }
    );
  }
}
