import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Profile, UserRole } from "@/lib/types";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import {
  HR_PERMISSION_CATALOG,
  APPROVAL_OR_SENSITIVE_ACTIONS,
} from "@/lib/hr-permission-catalog";
import HrWorkspaceShell from "@/components/hr-workspace/HrWorkspaceShell";

export const dynamic = "force-dynamic";

export default async function HrWorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const account = await withCognitoTransaction(accessToken, async (client, actorId) => {
    const profileResult = await client.query(
      `SELECT id, email, full_name, role, avatar_url, created_at, updated_at
       FROM public.profiles WHERE id = $1 LIMIT 1`,
      [actorId]
    );

    const employeeResult = await client.query(
      `SELECT id, department_id, is_hr, is_payroll_hr,
              is_onboarding_hr, is_recruitment_hr, is_attendance_hr
       FROM public.employees WHERE user_id = $1 LIMIT 1`,
      [actorId]
    );

    const employee = employeeResult.rows[0] ?? null;
    let departmentName: string | null = null;

    if (employee?.department_id) {
      const departmentResult = await client.query(
        `SELECT name FROM public.departments WHERE id = $1 LIMIT 1`,
        [employee.department_id]
      );
      departmentName = departmentResult.rows[0]?.name ?? null;
    }

    return {
      profile: profileResult.rows[0] ?? null,
      employee,
      departmentName,
    };
  });

  if (!account.profile) redirect("/login");

  const role = String(account.profile.role ?? "employee").toLowerCase();

  if (role === "ceo") redirect("/dashboard");

  if (role === "hr") {
    const profile: Profile = {
      id: account.profile.id,
      email: account.profile.email ?? "",
      full_name: account.profile.full_name ?? "HR Administrator",
      role: "hr" as UserRole,
      avatar_url: account.profile.avatar_url ?? null,
      created_at: account.profile.created_at,
      updated_at: account.profile.updated_at,
    };
    const grantedPermissions = HR_PERMISSION_CATALOG.flatMap((moduleDefinition) =>
      moduleDefinition.actions.map((action) => `${moduleDefinition.module}:${action}`)
    );

    return (
      <HrWorkspaceShell
        profile={profile}
        grantedPermissions={grantedPermissions}
        scopeSummary="Company-wide HR access"
      >
        {children}
      </HrWorkspaceShell>
    );
  }

  if (role !== "employee" || !account.employee) redirect("/portal");

  const employee = account.employee;
  const specializations = [
    employee.is_recruitment_hr === true ? "recruitment" : null,
    employee.is_onboarding_hr === true ? "onboarding" : null,
    employee.is_attendance_hr === true ? "attendance" : null,
    employee.is_payroll_hr === true ? "payroll" : null,
  ].filter((value): value is string => value !== null);

  if (specializations.length === 0) redirect("/portal");

  const grantedPermissions = new Set<string>();

  // Baseline read-only access for promoted HR, matching the dev permission model.
  [
    "employees.directory:view",
    "employees.profiles:view",
    "attendance.logs:view",
    "attendance.regularization:view",
    "attendance.shifts:view",
    "leave.requests:view",
    "leave.balances:view",
    "leave.policies:view",
    "leave.reports:view",
  ].forEach((permission) => grantedPermissions.add(permission));

  for (const moduleDefinition of HR_PERMISSION_CATALOG) {
    if (!specializations.includes(moduleDefinition.specialization)) continue;

    for (const action of moduleDefinition.actions) {
      if (!APPROVAL_OR_SENSITIVE_ACTIONS.has(action)) {
        grantedPermissions.add(`${moduleDefinition.module}:${action}`);
      }
    }
  }

  // Legacy onboarding HR operational permissions.
  if (employee.is_onboarding_hr === true) {
    grantedPermissions.add("onboarding.offers:execute");
    grantedPermissions.add("onboarding.links:execute");
  }

  const profile: Profile = {
    id: account.profile.id,
    email: account.profile.email ?? "",
    full_name: account.profile.full_name ?? "Employee",
    role: "employee" as UserRole,
    avatar_url: account.profile.avatar_url ?? null,
    created_at: account.profile.created_at,
    updated_at: account.profile.updated_at,
  };

  const scopeSummary = account.departmentName
    ? `Department access · ${account.departmentName}`
    : "Department access";

  return (
    <HrWorkspaceShell
      profile={profile}
      grantedPermissions={[...grantedPermissions]}
      scopeSummary={scopeSummary}
    >
      {children}
    </HrWorkspaceShell>
  );
}
