import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import PolicyManagement from "@/components/PolicyManagement";

export const dynamic = "force-dynamic";

export default async function Policies() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const result = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query<{ role: string | null }>(
        `SELECT role
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId]
      );

      const role = String(profileResult.rows[0]?.role || "").toLowerCase();

      if (role !== "hr" && role !== "ceo") {
        return { authorized: false as const, policies: [] };
      }

      const policiesResult = await client.query(
        `SELECT *
         FROM public.policies
         ORDER BY created_at DESC`
      );

      return {
        authorized: true as const,
        policies: policiesResult.rows,
      };
    }
  );

  if (!result.authorized) {
    redirect("/portal");
  }

  return (
    <main className="p-6 md:p-8">
      <PolicyManagement initialPolicies={result.policies} />
    </main>
  );
}
