import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient, createAdminClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

export default async function ManagerWorkspacePage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, full_name")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    console.error("Manager workspace profile lookup failed:", profileError);
    redirect("/portal");
  }

  if (profile?.role && profile.role !== "employee") {
    redirect("/dashboard");
  }

  const admin = await createAdminClient();

  let { data: employee, error: employeeError } = await admin
    .from("employees")
    .select("is_manager")
    .eq("user_id", user.id)
    .maybeSingle();

  if (employeeError) {
    console.error("Manager workspace access lookup failed:", employeeError);
    redirect("/portal");
  }

  if (!employee && user.email) {
    const result = await admin
      .from("employees")
      .select("is_manager")
      .eq("email", user.email)
      .maybeSingle();

    employee = result.data;
    employeeError = result.error;
  }

  if (employeeError || employee?.is_manager !== true) {
    redirect("/portal");
  }

  const employeeName =
    profile?.full_name ||
    user.user_metadata?.full_name ||
    "Manager";

  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-indigo-600">
              TEENS SOFTWARE SOLUTIONS
            </p>

            <h1 className="mt-2 text-2xl font-bold text-slate-900">
              Manager Workspace
            </h1>

            <p className="mt-1 text-sm text-slate-500">
              Welcome, {employeeName}
            </p>
          </div>

          <Link
            href="/workspace"
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
          >
            Switch Workspace
          </Link>
        </header>

        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">
            Welcome to your Manager Workspace
          </h2>

          <p className="mt-2 text-sm leading-6 text-slate-500">
            Your Manager workspace is ready. Manager-specific features
            will be added here.
          </p>

          <Link
            href="/portal"
            className="mt-6 inline-flex rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
          >
            Go to Employee Portal
          </Link>
        </section>
      </div>
    </main>
  );
}
