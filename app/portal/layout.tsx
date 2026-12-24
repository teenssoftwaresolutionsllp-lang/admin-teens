import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Profile, UserRole } from "@/lib/types";

import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

import { EmployeeFilterProvider } from "@/components/dashboard/EmployeeFilterProvider";
import PortalShell from "@/components/PortalShell";

export const dynamic = "force-dynamic";

export default async function PortalLayout({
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
        `SELECT profile_photo_url, designation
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

  const dbProfile = account.profile;
  const employeeRole: UserRole = "employee";

  const profile: Profile = {
    id: dbProfile.id,
    email: dbProfile.email || "",
    full_name: dbProfile.full_name || "Employee",
    role: employeeRole,
    avatar_url: dbProfile.avatar_url ?? null,
    created_at: dbProfile.created_at,
    updated_at: dbProfile.updated_at,
  };

  const employeePhotoUrl: string | null =
    account.employee?.profile_photo_url ?? null;

  const employeeDesignation: string | null =
    account.employee?.designation ?? null;

  return (
    <EmployeeFilterProvider>
      <PortalShell
        profile={profile}
        employeePhotoUrl={employeePhotoUrl}
        employeeDesignation={employeeDesignation}
      >
        {children}
      </PortalShell>
    </EmployeeFilterProvider>
);
}
