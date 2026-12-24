import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { BriefcaseBusiness, Users, ArrowRight } from "lucide-react";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";

export default async function WorkspacePage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const account = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query<{ role: string | null }>(
        `SELECT role
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId]
      );

      const employeeResult = await client.query<{
        is_reporting_manager: boolean | null;
        is_bench_manager: boolean | null;
      }>(
        `SELECT is_reporting_manager, is_bench_manager
         FROM public.employees
         WHERE user_id = $1
         LIMIT 1`,
        [actorId]
      );

      return {
        role: String(profileResult.rows[0]?.role || "").toLowerCase(),
        isReportingManager:
          employeeResult.rows[0]?.is_reporting_manager === true,
        isBenchManager:
          employeeResult.rows[0]?.is_bench_manager === true,
      };
    }
  );

  if (account.role === "ceo" || account.role === "hr") {
    redirect("/dashboard");
  }

  if (account.role !== "employee") {
    redirect("/portal");
  }

  if (!account.isReportingManager && !account.isBenchManager) {
    redirect("/portal");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-3xl">
        <div className="mb-10 text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-indigo-600">
            TEENS SOFTWARE SOLUTIONS
          </p>
          <h1 className="mt-3 text-3xl font-bold text-slate-900">
            Choose Your Workspace
          </h1>
          <p className="mt-3 text-slate-500">
            Select the employee or manager workspace you want to access.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <Link
            href="/portal"
            className="group rounded-2xl border border-slate-200 bg-white p-7 shadow-sm transition-all hover:border-indigo-300 hover:shadow-md"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <BriefcaseBusiness className="h-6 w-6" />
            </div>
            <h2 className="mt-5 text-lg font-bold text-slate-900">
              Employee Portal
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Access your profile, attendance, leave requests, payslips and
              other employee services.
            </p>
            <div className="mt-6 flex items-center gap-2 text-sm font-semibold text-indigo-600">
              Continue as Employee
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </div>
          </Link>

{account.isReportingManager && (
          <Link
            href="/manager"
            className="group rounded-2xl border border-slate-200 bg-white p-7 shadow-sm transition-all hover:border-indigo-300 hover:shadow-md"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Users className="h-6 w-6" />
            </div>
            <h2 className="mt-5 text-lg font-bold text-slate-900">
              Reporting Manager Portal
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Access your team workspace to manage direct reports and review
              team-related requests.
            </p>
            <div className="mt-6 flex items-center gap-2 text-sm font-semibold text-indigo-600">
              Continue as Reporting Manager
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </div>
          </Link>
          )}

          {account.isBenchManager && (
            <Link
              href="/bench-workspace"
              className="group rounded-2xl border border-slate-200 bg-white p-7 shadow-sm transition-all hover:border-indigo-300 hover:shadow-md"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
                <Users className="h-6 w-6" />
              </div>
              <h2 className="mt-5 text-lg font-bold text-slate-900">
                Bench Manager Workspace
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Review unassigned employees, attendance, leave and WFH requests.
              </p>
              <div className="mt-6 flex items-center gap-2 text-sm font-semibold text-indigo-600">
                Continue as Bench Manager
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          )}

        </div>
      </div>
    </main>
  );
}
