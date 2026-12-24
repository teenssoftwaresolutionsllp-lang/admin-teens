import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Profile, UserRole } from "@/lib/types";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { EmployeeFilterProvider } from "@/components/dashboard/EmployeeFilterProvider";
import PortalShell from "@/components/PortalShell";

export const dynamic = "force-dynamic";

export default async function ManagerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken) redirect("/login");

  const claims = await verifyCognitoAccessToken(accessToken);
  if (!claims) redirect("/login");

  const account = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query(
        `SELECT id, email, full_name, role, avatar_url, created_at, updated_at
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId]
      );

      const employeeResult = await client.query(
        `SELECT profile_photo_url, designation, is_reporting_manager
         FROM public.employees
         WHERE user_id = $1
         LIMIT 1`,
        [actorId]
      );

      return {
        profile: profileResult.rows[0] ?? null,
        employee: employeeResult.rows[0] ?? null,
      };
    }
  );

  if (!account.profile) redirect("/login");

  const role = String(account.profile.role).toLowerCase();

  if (role !== "employee") {
    redirect(role === "ceo" || role === "hr" ? "/dashboard" : "/login");
  }

  if (account.employee?.is_reporting_manager !== true) {
    redirect("/portal");
  }

  const employeeRole: UserRole = "employee";
  const employeePhotoUrl =
    account.employee.profile_photo_url ?? account.profile.avatar_url ?? null;
  const employeeDesignation = account.employee.designation ?? null;

  const profile: Profile = {
    id: account.profile.id,
    email: account.profile.email,
    full_name: account.profile.full_name,
    role: employeeRole,
    avatar_url: employeePhotoUrl,
    created_at: account.profile.created_at,
    updated_at: account.profile.updated_at,
  };

  return (
    <EmployeeFilterProvider>
      <PortalShell
        profile={profile}
        employeePhotoUrl={employeePhotoUrl}
        employeeDesignation={employeeDesignation}
        isReportingManager
      >
        {children}
      </PortalShell>
    </EmployeeFilterProvider>
  );
}
