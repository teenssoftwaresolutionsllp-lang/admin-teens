import { redirect } from "next/navigation";
import Link from "next/link";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import {
  Settings,
  User,
  ShieldCheck,
  ArrowLeft,
} from "lucide-react";

export const dynamic = "force-dynamic";

export default async function ManagerSettingsPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const profile = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const result = await client.query(
        `SELECT role, email
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId]
      );

      const row = result.rows[0];

      if (String(row?.role || "").toLowerCase() !== "employee") {
        return null;
      }

      return row;
    }
  );

  if (!profile) {
    redirect("/portal");
  }

  return (
    <div className="min-h-screen bg-[#f5f6f8] p-5 sm:p-7">

      {/* HEADER */}
      <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Settings className="h-6 w-6 text-purple-700" />

            <h1 className="text-2xl font-bold text-slate-900">
              Account Settings
            </h1>
          </div>

          <p className="mt-2 text-sm text-slate-500">
            Manage your reporting manager account settings.
          </p>
        </div>

        <Link
          href="/manager"
          className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Dashboard
        </Link>
      </div>

      {/* SETTINGS CONTENT */}
      <div className="max-w-3xl space-y-5">

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
              <User className="h-5 w-5" />
            </div>

            <div>
              <h2 className="text-base font-bold text-slate-900">
                Profile Settings
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                View and update your employee profile.
              </p>
            </div>
          </div>

          <Link
            href="/portal/profile"
            className="mt-5 inline-flex rounded-lg bg-purple-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-purple-800"
          >
            Open My Profile
          </Link>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <ShieldCheck className="h-5 w-5" />
            </div>

            <div>
              <h2 className="text-base font-bold text-slate-900">
                Account Information
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                Your account is using reporting manager access.
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-lg bg-slate-50 p-4">
            <p className="text-xs text-slate-500">
              Account email
            </p>

            <p className="mt-1 break-all text-sm font-semibold text-slate-800">
              {profile.email || "Not available"}
            </p>

            <p className="mt-4 text-xs text-slate-500">
              Workspace
            </p>

            <p className="mt-1 text-sm font-semibold text-slate-800">
              Reporting Manager Workspace
            </p>
          </div>
        </div>

      </div>
    </div>
  );
}