import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import Link from "next/link";
import BenchManagerWFHRequests from "@/components/manager/BenchManagerWFHRequests";
import BenchManagerLeaveActions from "@/components/manager/BenchManagerLeaveActions";
import BenchDashboardCards from "@/components/manager/BenchDashboardCards";
import {
  Users,
  BriefcaseBusiness,
  ArrowLeft,
  UserRound,
  Plane,
  CalendarCheck,
  House,
} from "lucide-react";

export const dynamic = "force-dynamic";

export default async function BenchWorkspacePage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const dashboardData = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query(
        `SELECT role
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId]
      );

      const role = String(profileResult.rows[0]?.role || "").toLowerCase();

      if (role !== "employee") {
        return { accessDenied: true as const, redirectTo:
          role === "hr" || role === "ceo" ? "/dashboard" : "/portal" };
      }

      const managerResult = await client.query(
        `SELECT id, user_id, first_name, last_name, is_bench_manager
         FROM public.employees
         WHERE user_id = $1
         LIMIT 1`,
        [actorId]
      );

      const benchManager = managerResult.rows[0];

      if (!benchManager || benchManager.is_bench_manager !== true) {
        return { accessDenied: true as const, redirectTo: "/workspace" };
      }

      // Preserve the Dev Bench Manager's exact unassigned-employee scope.
      const employeesResult = await client.query(
        `SELECT id, employee_id, first_name, last_name,
                designation, status
         FROM public.employees
         WHERE reporting_manager_id IS NULL
           AND COALESCE(is_reporting_manager, FALSE) = FALSE
           AND COALESCE(is_manager, FALSE) = FALSE
           AND COALESCE(is_bench_manager, FALSE) = FALSE
         ORDER BY first_name ASC`
      );

      const employees = employeesResult.rows;
      const teamIds = employees.map((employee: any) => employee.id);

      const leaveResult = teamIds.length > 0
        ? await client.query(
            `SELECT id, employee_id, start_date::text AS start_date,
                    end_date::text AS end_date, total_days, reason,
                    status, created_at
             FROM public.leave_requests
             WHERE employee_id = ANY($1::uuid[])
             ORDER BY created_at DESC
             LIMIT 20`,
            [teamIds]
          )
        : { rows: [] };

      const wfhResult = teamIds.length > 0
        ? await client.query(
            `SELECT id, employee_id, request_date::text AS request_date,
                    reason, status, created_at
             FROM public.wfh_requests
             WHERE employee_id = ANY($1::uuid[])
             ORDER BY created_at DESC
             LIMIT 20`,
            [teamIds]
          )
        : { rows: [] };

      return {
        accessDenied: false as const,
        employees,
        manager: managerResult.rows[0],
        leaveRequests: leaveResult.rows,
        wfhRequests: wfhResult.rows,
      };
    }
  );

  if (dashboardData.accessDenied) {
    redirect(dashboardData.redirectTo);
  }

  const employees = dashboardData.employees;
  const employeeNameMap = new Map(
    employees.map((employee: any) => [
      employee.id,
      `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim() || "Employee",
    ])
  );

  const leaveRequests = dashboardData.leaveRequests.filter(
    (leave: any) =>
      String(leave.status || "").trim().toLowerCase() === "pending_manager"
  );

  const pendingWFHRequests = dashboardData.wfhRequests
    .filter(
      (request: any) =>
        String(request.status || "").trim().toLowerCase() === "pending_manager"
    )
    .map((request: any) => ({
      ...request,
      employeeName: employeeNameMap.get(request.employee_id) || "Employee",
    }));

  const activeEmployees = employees.filter((employee: any) =>
    ["active", "on_notice"].includes(String(employee.status || "").toLowerCase())
  );

  // 9. DASHBOARD UI
  // =========================================

  return (
    <main className="min-h-screen bg-[#f5f6f8] p-5 sm:p-7">
      <div className="mx-auto mb-6 max-w-7xl">
        <BenchDashboardCards
          managerName={`${dashboardData.manager.first_name ?? ""} ${dashboardData.manager.last_name ?? ""}`.trim() || "Bench Manager"}
          pendingLeavesCount={leaveRequests.length}
          pendingWfhCount={pendingWFHRequests.length}
        />
      </div>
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
