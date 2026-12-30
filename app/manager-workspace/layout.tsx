import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Profile, UserRole } from "@/lib/types";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import PortalShell from "@/components/PortalShell";

export const dynamic = "force-dynamic";

export default async function ProjectManagerWorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const account = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const result = await client.query(
        `SELECT p.id, p.email, p.full_name, p.role, p.avatar_url,
                p.created_at, p.updated_at,
                e.profile_photo_url, e.designation, e.is_manager
         FROM public.profiles p
         JOIN public.employees e ON e.user_id = p.id
         WHERE p.id = $1
         LIMIT 1`,
        [actorId]
      );
      return result.rows[0] ?? null;
    }
  );

  if (!account) redirect("/login");

  const role = String(account.role || "").toLowerCase();
  if (role !== "employee") {
    redirect(role === "ceo" || role === "hr" ? "/dashboard" : "/portal");
  }

  if (account.is_manager !== true) redirect("/workspace");

  const employeePhotoUrl =
    account.profile_photo_url ?? account.avatar_url ?? null;

  const profile: Profile = {
    id: account.id,
    email: account.email,
    full_name: account.full_name,
    role: "employee" as UserRole,
    avatar_url: employeePhotoUrl,
    created_at: account.created_at,
    updated_at: account.updated_at,
  };

  return (
    <PortalShell
      profile={profile}
      employeePhotoUrl={employeePhotoUrl}
      employeeDesignation={account.designation ?? null}
      restrictedResignedAccess={false}
      isProjectManager
    >
      {children}
    </PortalShell>
  );
}
