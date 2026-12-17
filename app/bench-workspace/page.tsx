
import { createClient, createAdminClient } from "@/lib/supabase-server";
import Link from "next/link";
import BenchManagerWFHRequests from "@/components/manager/BenchManagerWFHRequests";
import BenchManagerLeaveActions from "@/components/manager/BenchManagerLeaveActions";
import {
  House,
  Users,
  BriefcaseBusiness,
  ArrowLeft,
  UserRound,
  Plane,
  CalendarCheck,
} from "lucide-react";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function BenchWorkspacePage() {
  // =========================================
  // 1. AUTHENTICATION
  // =========================================

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // =========================================
  // 2. PROFILE VALIDATION
  // =========================================

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    redirect("/portal");
  }

  const role = String(profile.role || "").toLowerCase();

  if (role !== "employee") {
    redirect(
      role === "hr" || role === "ceo" ? "/dashboard" : "/portal"
    );
  }

  // =========================================
  // 3. BENCH MANAGER VALIDATION
  // =========================================

  const admin = await createAdminClient();

  const { data: benchManager, error: benchManagerError } = await admin
    .from("employees")
    .select("id, user_id, is_bench_manager")
    .eq("user_id", user.id)
    .maybeSingle();

  if (
    benchManagerError ||
    !benchManager ||
    benchManager.is_bench_manager !== true
  ) {
    console.error(
      "Bench Manager employee lookup failed:",
      benchManagerError?.message
    );

    redirect("/portal");
  }

  // =========================================
  // 4. BENCH EMPLOYEE QUERY
  // =========================================

  const { data: benchEmployees, error } = await admin
    .from("employees")
    .select("id, employee_id, first_name, last_name, designation, status")
    .is("reporting_manager_id", null)
    .or("is_reporting_manager.is.null,is_reporting_manager.eq.false")
    .or("is_manager.is.null,is_manager.eq.false")
    .or("is_bench_manager.is.null,is_bench_manager.eq.false")
    .order("first_name");

  if (error) {
    console.error("Bench employee lookup failed:", {
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
    });

    throw new Error(
      `Unable to load bench employees: ${error.message}`
    );
  }

  const employees = benchEmployees || [];

  // =========================================
  // 5. BENCH TEAM EMPLOYEE DATA
  // =========================================

  const teamIds = employees.map((employee) => employee.id);

  const employeeNameMap = new Map(
    employees.map((employee) => [
      employee.id,
      `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim() ||
        "Employee",
    ])
  );

  // =========================================
  // 6. BENCH TEAM LEAVE REQUESTS
  // =========================================

  const {
    data: leaveRequestsData,
    error: leaveRequestsError,
  } = teamIds.length > 0
    ? await admin
        .from("leave_requests")
        .select(
          "id, employee_id, start_date, end_date, total_days, reason, status, created_at"
        )
        .in("employee_id", teamIds)
        .order("created_at", { ascending: false })
        .limit(20)
    : { data: [], error: null };

  if (leaveRequestsError) {
    console.error(
      "Bench Manager leave requests error:",
      leaveRequestsError.message
    );
  }

  const leaveRequests = (leaveRequestsData || []).filter(
    (leave) =>
      String(leave.status || "").trim().toLowerCase() ===
      "pending_manager"
  );

  // =========================================
  // 7. BENCH TEAM WFH REQUESTS
  // =========================================

  const {
    data: wfhRequestsData,
    error: wfhRequestsError,
  } = teamIds.length > 0
    ? await admin
        .from("wfh_requests")
        .select(
          "id, employee_id, request_date, reason, status, created_at"
        )
        .in("employee_id", teamIds)
        .order("created_at", { ascending: false })
        .limit(20)
    : { data: [], error: null };

  if (wfhRequestsError) {
    console.error(
      "Bench Manager WFH requests error:",
      wfhRequestsError.message
    );
  }

  const pendingWFHRequests = (wfhRequestsData || [])
    .filter(
      (request) =>
        String(request.status || "").trim().toLowerCase() ===
        "pending_manager"
    )
    .map((request) => ({
      ...request,
      employeeName:
        employeeNameMap.get(request.employee_id) || "Employee",
    }));

  // =========================================
  // 8. EMPLOYEE COUNTS
  // =========================================

  const activeEmployees = employees.filter((employee) =>
    ["active", "on_notice"].includes(
      String(employee.status || "").toLowerCase()
    )
  );

  // =========================================
  // 9. DASHBOARD UI
  // =========================================

  return (
    <main className="min-h-screen bg-[#f5f6f8] p-5 sm:p-7">
      <div className="mx-auto max-w-7xl">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-indigo-600">
              TEENS SOFTWARE SOLUTIONS
            </p>

            <h1 className="mt-2 text-2xl font-bold text-slate-900 sm:text-3xl">
              Bench Manager Workspace
            </h1>

            <p className="mt-2 text-sm text-slate-500">
              Monitor employees who are currently not assigned to a project.
            </p>
          </div>

          <Link
            href="/workspace"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Switch Workspace
          </Link>
        </header>

        {/* SUMMARY CARDS */}

        <section className="mb-7 grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-500">
                  Employees Without Projects
                </p>

                <p className="mt-2 text-3xl font-bold text-slate-900">
                  {employees.length}
                </p>
              </div>

              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <Users className="h-6 w-6" />
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-500">
                  Active / On Notice
                </p>

                <p className="mt-2 text-3xl font-bold text-slate-900">
                  {activeEmployees.length}
                </p>
              </div>

              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <BriefcaseBusiness className="h-6 w-6" />
              </div>
            </div>
          </div>
        </section>

        {/* ATTENDANCE & TIMESHEETS */}

        <section className="mb-7">
          <Link
            href="/bench-workspace/attendance-timesheet"
            className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50/30"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <CalendarCheck className="h-6 w-6" />
            </div>

            <div>
              <h2 className="font-bold text-slate-900">
                Attendance & Timesheets
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                Review team attendance, daily timesheets, and regularization requests.
              </p>
            </div>
          </Link>
        </section>

        {/* BENCH EMPLOYEES */}

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-6 py-5">
            <h2 className="text-lg font-bold text-slate-900">
              Bench Employees
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              Employees whose project assignment is currently empty.
            </p>
          </div>

          {employees.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <UserRound className="mx-auto h-10 w-10 text-slate-300" />

              <p className="mt-3 font-semibold text-slate-700">
                No bench employees found
              </p>

              <p className="mt-1 text-sm text-slate-500">
                Employees without a project assignment will appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-6 py-4 font-semibold">Employee</th>
                    <th className="px-6 py-4 font-semibold">Employee ID</th>
                    <th className="px-6 py-4 font-semibold">Designation</th>
                    <th className="px-6 py-4 font-semibold">Status</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {employees.map((employee) => (
                    <tr key={employee.id} className="hover:bg-slate-50">
                      <td className="px-6 py-4 font-medium text-slate-900">
                        {[employee.first_name, employee.last_name]
                          .filter(Boolean)
                          .join(" ") || "—"}
                      </td>

                      <td className="px-6 py-4 text-slate-600">
                        {employee.employee_id || "—"}
                      </td>

                      <td className="px-6 py-4 text-slate-600">
                        {employee.designation || "—"}
                      </td>

                      <td className="px-6 py-4">
                        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium capitalize text-slate-700">
                          {employee.status || "Unknown"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* BENCH TEAM LEAVE REQUESTS */}

        <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Bench Team Leave Requests
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                Review leave requests submitted by unassigned employees.
              </p>
            </div>

            <span className="rounded-full bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-700">
              {leaveRequests.length} Awaiting Your Review
            </span>
          </div>

          {leaveRequests.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center">
              <Plane className="mx-auto mb-2 h-8 w-8 text-slate-300" />

              <p className="text-sm font-medium text-slate-600">
                No leave requests
              </p>

              <p className="mt-1 text-xs text-slate-400">
                Bench employees&apos; pending leave requests will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {leaveRequests.map((leave) => (
                <div
                  key={leave.id}
                  className="rounded-xl border border-slate-100 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-orange-50 text-orange-600">
                        <Plane className="h-4 w-4" />
                      </div>

                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">
                          {employeeNameMap.get(leave.employee_id) || "Employee"}
                        </p>

                        <p className="mt-1 text-xs text-slate-500">
                          {leave.start_date} - {leave.end_date}
                        </p>

                        <p className="mt-1 text-xs text-slate-400">
                          {leave.reason || "No reason provided"}
                        </p>
                      </div>
                    </div>

                    <div className="text-right">
                      <span className="rounded-full bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-700">
                        Pending Manager
                      </span>

                      <p className="mt-2 text-xs text-slate-400">
                        {leave.total_days ?? 0} day(s)
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 border-t border-slate-100 pt-3">
                    <p className="mb-2 text-xs font-medium text-orange-700">
                      This request is waiting for your approval.
                    </p>

                    <BenchManagerLeaveActions leaveId={leave.id} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* BENCH TEAM WFH REQUESTS */}

        <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <House className="h-5 w-5 text-indigo-600" />

                <h2 className="text-lg font-bold text-slate-900">
                  Bench Team WFH Requests
                </h2>
              </div>

              <p className="mt-1 text-sm text-slate-500">
                Review WFH requests submitted by unassigned employees.
              </p>
            </div>

            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              {pendingWFHRequests.length} Awaiting Your Review
            </span>
          </div>

          <BenchManagerWFHRequests requests={pendingWFHRequests} />
        </section>
      </div>
    </main>
  );
}
