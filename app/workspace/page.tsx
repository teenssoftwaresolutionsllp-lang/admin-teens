import { createClient, createAdminClient } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  BriefcaseBusiness,
  Users,
  Briefcase,
  ShieldCheck,
  ArrowRight,
  UserRound,
} from "lucide-react";

export const dynamic = "force-dynamic";

export default async function WorkspacePage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    console.error("Workspace profile lookup failed:", profileError);
    redirect("/portal");
  }

  const role = String(
    profile?.role || user.user_metadata?.role || "employee"
  ).toLowerCase();

  if (role === "hr" || role === "ceo") redirect("/dashboard");
  if (role !== "employee") redirect("/portal");

  const adminClient = await createAdminClient();

  const employeeFields = `
    id,
    is_reporting_manager,
    is_bench_manager,
    is_manager,
    is_hr,
    is_payroll_hr,
    is_onboarding_hr,
    is_recruitment_hr,
    is_attendance_hr
  `;

  let { data: employee, error: employeeError } = await adminClient
    .from("employees")
    .select(employeeFields)
    .eq("user_id", user.id)
    .maybeSingle();

  if (employeeError) {
    console.error("Workspace employee lookup failed:", employeeError);
    redirect("/portal");
  }

  if (!employee && user.email) {
    const result = await adminClient
      .from("employees")
      .select(employeeFields)
      .eq("email", user.email)
      .maybeSingle();

    employee = result.data;
    employeeError = result.error;
  }

  if (employeeError || !employee) {
    console.error("Workspace employee lookup failed:", employeeError);
    redirect("/portal");
  }

  const isReportingManager = employee.is_reporting_manager === true;
  const isBenchManager = employee.is_bench_manager === true;
  const isManager = employee.is_manager === true;

  const isHR =
    employee.is_hr === true ||
    employee.is_payroll_hr === true ||
    employee.is_onboarding_hr === true ||
    employee.is_recruitment_hr === true ||
    employee.is_attendance_hr === true;

  if (!isReportingManager && !isBenchManager && !isManager && !isHR) {
    redirect("/portal");
  }

  const cardClass =
    "group rounded-2xl border border-slate-200 bg-white p-7 shadow-sm transition-all hover:border-indigo-300 hover:shadow-md";

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-5xl">
        <div className="text-center mb-10">
          <p className="text-sm font-semibold uppercase tracking-wider text-indigo-600">
            TEENS SOFTWARE SOLUTIONS
          </p>

          <h1 className="mt-3 text-3xl font-bold text-slate-900">
            Choose Your Workspace
          </h1>

          <p className="mt-3 text-slate-500">
            Select the workspace you want to access.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Link href="/portal" className={cardClass}>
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

          {isReportingManager && (
            <Link href="/manager" className={cardClass}>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <Users className="h-6 w-6" />
              </div>
              <h2 className="mt-5 text-lg font-bold text-slate-900">
                Reporting Manager Workspace
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Manage direct reports, projects, attendance and team requests.
              </p>
              <div className="mt-6 flex items-center gap-2 text-sm font-semibold text-indigo-600">
                Continue as Reporting Manager
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          )}

          {isBenchManager && (
            <Link href="/bench-workspace" className={cardClass}>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                <UserRound className="h-6 w-6" />
              </div>
              <h2 className="mt-5 text-lg font-bold text-slate-900">
                Bench Manager Workspace
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Monitor employees without project assignments and bench
                availability.
              </p>
              <div className="mt-6 flex items-center gap-2 text-sm font-semibold text-indigo-600">
                Continue as Bench Manager
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          )}

          {isManager && (
            <Link href="/manager-workspace" className={cardClass}>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
                <Briefcase className="h-6 w-6" />
              </div>
              <h2 className="mt-5 text-lg font-bold text-slate-900">
                Manager Workspace
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Access your Manager workspace.
              </p>
              <div className="mt-6 flex items-center gap-2 text-sm font-semibold text-indigo-600">
                Continue as Manager
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          )}

          {isHR && (
            <Link href="/hr-workspace" className={cardClass}>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <h2 className="mt-5 text-lg font-bold text-slate-900">
                HR Workspace
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Access your HR workspace.
              </p>
              <div className="mt-6 flex items-center gap-2 text-sm font-semibold text-indigo-600">
                Continue as HR
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          )}
        </div>
      </div>
    </main>
  );
}