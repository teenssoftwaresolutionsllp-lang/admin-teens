import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import ChangePasswordForm from "@/components/ChangePasswordForm";

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const account = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query(
        `SELECT role, must_change_password
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId]
      );

      const profile = profileResult.rows[0] ?? null;

      if (!profile) return null;

      let isReportingManager = false;

      if (profile.role === "employee") {
        const employeeResult = await client.query(
          `SELECT is_reporting_manager
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId]
        );
        isReportingManager =
          employeeResult.rows[0]?.is_reporting_manager === true;
      }

      return {
        role: profile.role,
        mustChangePassword: profile.must_change_password === true,
        isReportingManager,
      };
    }
  );

  if (!account) redirect("/login");

  if (account.role !== "employee") {
    redirect("/dashboard");
  }

  if (!account.mustChangePassword) {
    redirect(account.isReportingManager ? "/workspace" : "/portal");
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md">
        <ChangePasswordForm />
      </div>
    </main>
  );
}
