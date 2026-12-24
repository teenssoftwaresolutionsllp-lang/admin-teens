import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Profile, UserRole } from "@/lib/types";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import PortalShell from "@/components/PortalShell";

export const dynamic = "force-dynamic";

export default async function BenchWorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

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
        `SELECT profile_photo_url, designation, is_bench_manager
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

  const role = String(account.profile.role || "").toLowerCase();

  if (role !== "employee") {
    redirect(role === "ceo" || role === "hr" ? "/dashboard" : "/portal");
  }

  if (account.employee?.is_bench_manager !== true) {
    redirect("/workspace");
  }

  const employeePhotoUrl =
    account.employee.profile_photo_url ?? account.profile.avatar_url ?? null;

  const profile: Profile = {
    id: account.profile.id,
    email: account.profile.email,
    full_name: account.profile.full_name,
    role: "employee" as UserRole,
    avatar_url: employeePhotoUrl,
    created_at: account.profile.created_at,
    updated_at: account.profile.updated_at,
  };

  return (
    <PortalShell
      profile={profile}
      employeePhotoUrl={employeePhotoUrl}
      employeeDesignation={account.employee.designation ?? null}
      restrictedResignedAccess={false}
      isBenchManager
    >
      {children}
    </PortalShell>
  );
}
