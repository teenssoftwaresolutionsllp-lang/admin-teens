import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";
import PayrollManager from "@/components/admin/PayrollManager";
import {
  Banknote,
  ClipboardList,
  Users,
  CalendarDays,
} from "lucide-react";

export const dynamic = "force-dynamic";

export default async function HRWorkspacePage() {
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

  if (profileError || !profile) {
    console.error("HR workspace profile lookup failed:", profileError);
    redirect("/portal");
  }

  if (profile.role === "hr" || profile.role === "ceo") {
    redirect("/dashboard");
  }

  if (profile.role !== "employee") {
    redirect("/portal");
  }

  const admin = await createAdminClient();

  let { data: employee, error: employeeError } = await admin
    .from("employees")
    .select(
      "is_hr, is_payroll_hr, is_onboarding_hr, is_recruitment_hr, is_attendance_hr"
    )
    .eq("user_id", user.id)
    .maybeSingle();

  if (!employee && user.email) {
    const result = await admin
      .from("employees")
      .select(
        "is_hr, is_payroll_hr, is_onboarding_hr, is_recruitment_hr, is_attendance_hr"
      )
      .eq("email", user.email)
      .maybeSingle();

    employee = result.data;
    employeeError = result.error;
  }

  if (employeeError || !employee) {
    console.error("HR workspace permission lookup failed:", employeeError);
    redirect("/portal");
  }

  const isPayrollHR = employee.is_payroll_hr === true;
  const isOnboardingHR = employee.is_onboarding_hr === true;
  const isRecruitmentHR = employee.is_recruitment_hr === true;
  const isAttendanceHR = employee.is_attendance_hr === true;

  const hasModuleAccess =
    isPayrollHR ||
    isOnboardingHR ||
    isRecruitmentHR ||
    isAttendanceHR;

  if (!hasModuleAccess) {
    redirect("/portal");
  }

  const employeeName =
    profile.full_name ||
    user.user_metadata?.full_name ||
    "HR Team Member";

  const [components, payslips, employees] = isPayrollHR
    ? await Promise.all([
        DataStore.getSalaryComponents(),
        DataStore.getPayslips(),
        DataStore.getEmployees(),
      ])
    : [[], [], []];

  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-7xl">
        <header className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-indigo-600">
              TEENS SOFTWARE SOLUTIONS
            </p>

            <h1 className="mt-2 text-2xl font-bold text-slate-900">
              HR Workspace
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

        <section className="mt-6">
          <h2 className="text-lg font-semibold text-slate-900">
            Your Assigned HR Modules
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            You can access only the HR modules assigned to your account.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {isPayrollHR && (
              <div className="rounded-xl border border-indigo-200 bg-white p-5 shadow-sm">
                <Banknote className="h-6 w-6 text-indigo-600" />
                <h3 className="mt-3 font-semibold text-slate-900">
                  Payroll HR
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Manage payroll processing and employee salary components.
                </p>
              </div>
            )}

            {isOnboardingHR && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <ClipboardList className="h-6 w-6 text-emerald-600" />
                <h3 className="mt-3 font-semibold text-slate-900">
                  Onboarding HR
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Onboarding workspace access assigned.
                </p>
              </div>
            )}

            {isRecruitmentHR && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <Users className="h-6 w-6 text-violet-600" />
                <h3 className="mt-3 font-semibold text-slate-900">
                  Recruitment HR
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Recruitment workspace access assigned.
                </p>
              </div>
            )}

            {isAttendanceHR && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <CalendarDays className="h-6 w-6 text-amber-600" />
                <h3 className="mt-3 font-semibold text-slate-900">
                  Attendance HR
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Attendance workspace access assigned.
                </p>
              </div>
            )}
          </div>
        </section>

        {isPayrollHR && (
          <section className="mt-8">
            <h2 className="mb-4 text-lg font-semibold text-slate-900">
              Payroll Management
            </h2>

            <PayrollManager
              initialComponents={components}
              initialPayslips={payslips}
              employees={employees}
              role="employee"
              isPayrollHR={true}
            />
          </section>
        )}

        {(isOnboardingHR || isRecruitmentHR || isAttendanceHR) && (
          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold text-slate-900">
              Additional HR Modules
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              Your assigned module permissions are active. Their dedicated
              workspace screens will be connected here next.
            </p>
          </section>
        )}

        <div className="mt-8">
          <Link
            href="/portal"
            className="text-sm font-semibold text-indigo-600 hover:text-indigo-700"
          >
            Go to Employee Portal
          </Link>
        </div>
      </div>
    </main>
  );
}
