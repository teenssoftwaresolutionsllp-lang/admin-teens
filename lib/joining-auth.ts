import { createAdminClient } from "@/lib/supabase-server";
import { requireHrPermission, type HrAction } from "@/lib/hr-permissions";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveDepartmentId(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  candidate: { department_id?: string | null; department?: string | null }
): Promise<string | null> {
  if (candidate.department_id) return candidate.department_id;
  if (!candidate.department) return null;

  const normalized =
    candidate.department.trim().toLowerCase() === "human resources"
      ? "hr"
      : candidate.department.trim().toLowerCase();

  const { data: depts } = await admin.from("departments").select("id, name");
  const match = (depts ?? []).find(
    (d) => d.name.trim().toLowerCase() === normalized
  );
  return match?.id ?? null;
}

/**
 * Verifies that the authenticated user has `action` on `module` for the
 * target joining candidate's department.
 */
export async function requireJoiningCandidatePermission(
  candidateId: string,
  module: string,
  action: HrAction
) {
  if (!UUID_PATTERN.test(candidateId)) {
    return {
      ok: false as const,
      status: 400 as const,
      error: "Invalid candidate ID.",
    };
  }

  const admin = await createAdminClient();
  const { data: candidate, error } = await admin
    .from("joining_candidates")
    .select("id, department_id, department")
    .eq("id", candidateId)
    .maybeSingle();

  if (error || !candidate) {
    return {
      ok: false as const,
      status: 404 as const,
      error: "Joining candidate not found.",
    };
  }

  const departmentId = await resolveDepartmentId(admin, candidate);

  const guard = await requireHrPermission(module, action, {
    targetDepartmentId: departmentId,
  });

  if (!guard.ok) {
    return {
      ok: false as const,
      status: guard.status,
      error: guard.error,
    };
  }

  return {
    ok: true as const,
    admin,
    context: guard.context,
    candidate,
    departmentId,
  };
}
