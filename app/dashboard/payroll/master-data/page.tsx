import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import PayrollMasterData from "@/components/admin/PayrollMasterData";

export const dynamic = "force-dynamic";

export default async function MasterDataPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const role = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const result = await client.query<{ role: string | null }>(
        `SELECT role
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId]
      );

      return String(result.rows[0]?.role ?? "").toLowerCase();
    }
  );

  if (role !== "ceo" && role !== "hr") {
    redirect("/dashboard");
  }

  return <PayrollMasterData />;
}
