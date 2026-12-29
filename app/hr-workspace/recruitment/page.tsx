import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { isValidModuleAction } from "@/lib/hr-permission-catalog";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import RecruitmentWorkspaceClient from "../../../components/hr-workspace/RecruitmentWorkspaceClient";

export const dynamic = "force-dynamic";

export default async function HrRecruitmentPage() {
  const token = (await cookies()).get("hrms_access_token")?.value;
  if (!token || !(await verifyCognitoAccessToken(token))) redirect("/login");

  const access = await withCognitoTransaction(token, async (client, actorId) => {
    const employee = await client.query(
      `SELECT id FROM public.employees WHERE user_id = $1 LIMIT 1`,
      [actorId]
    );
    if (!employee.rows[0]) return { permissions: [] as string[] };

    const result = await client.query(
      `SELECT DISTINCT p.module, p.action
         FROM public.hr_role_assignments a
         JOIN public.hr_assignment_permissions p ON p.assignment_id = a.id
        WHERE a.employee_id = $1
          AND a.hr_role = 'recruitment'
          AND a.status = 'active'
          AND a.effective_from <= CURRENT_DATE
          AND (a.expires_at IS NULL OR a.expires_at >= CURRENT_DATE)
        ORDER BY p.module, p.action`,
      [employee.rows[0].id]
    );

    return {
      permissions: result.rows
        .filter((row: { module: string; action: string }) =>
          row.module.startsWith("recruitment.") &&
          isValidModuleAction(row.module, row.action)
        )
        .map((row: { module: string; action: string }) => `${row.module}:${row.action}`),
    };
  });

  if (!access.permissions.some((permission) => permission.endsWith(":view"))) {
    return (
      <AccessDeniedCard
        title="Recruitment Access Denied"
        message="You do not have active Recruitment HR view permissions."
      />
    );
  }

  return <RecruitmentWorkspaceClient grantedPermissions={access.permissions} />;
}
