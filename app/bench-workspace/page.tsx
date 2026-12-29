import { createClient, createAdminClient } from "@/lib/supabase-server";
import Link from "next/link";
import BenchManagerWFHRequests from "@/components/manager/BenchManagerWFHRequests";
import BenchManagerLeaveActions from "@/components/manager/BenchManagerLeaveActions";
import BenchDashboardCards from "@/components/manager/BenchDashboardCards";
import { redirect } from "next/navigation";
import { BriefcaseBusiness, Plane, CalendarCheck } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function BenchWorkspacePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) redirect("/portal");

  const role = String(profile.role || "").toLowerCase();
  if (role !== "employee") {
    redirect(role === "hr" || role === "ceo" ? "/dashboard" : "/portal");
  }

  const admin = await createAdminClient();
  const { data: benchManager } = await admin
    .from("employees")
    .select("id, user_id, first_name, last_name, is_bench_manager")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!benchManager || benchManager.is_bench_manager !== true) {
    redirect("/portal");
  }

  const { data: benchEmployees } = await admin
    .from("employees")
    .select("id, employee_id, first_name, last_name, designation, status")
    .or(
      `reporting_manager_id.is.null,reporting_manager_id.eq.${benchManager.id}`
    )
    .or("is_reporting_manager.is.null,is_reporting_manager.eq.false")
    .or("is_manager.is.null,is_manager.eq.false")
    .or("is_bench_manager.is.null,is_bench_manager.eq.false")
    .order("first_name");

  const employees = benchEmployees || [];
  const teamIds = employees.map((e) => e.id);
  const employeeNameMap = new Map(
    employees.map((e) => [
      e.id,
      `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() || "Employee",
    ])
  );

  const { data: leaveRequestsData } =
    teamIds.length > 0
      ? await admin
          .from("leave_requests")
          .select(
            "id, employee_id, start_date, end_date, total_days, reason, status, manager_reviewed_at, created_at"
          )
          .in("employee_id", teamIds)
          .order("created_at", { ascending: false })
          .limit(20)
      : { data: [] };

  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const pendingLeaves = (leaveRequestsData || []).filter(
    (l) =>
      !l.manager_reviewed_at &&
      (!l.end_date || l.end_date >= today) &&
      ["pending", "pending_manager"].includes(
        String(l.status || "").trim().toLowerCase()
      )
  );

  const { data: wfhData } =
    teamIds.length > 0
      ? await admin
          .from("wfh_requests")
          .select("id, employee_id, request_date, reason, status, created_at")
          .in("employee_id", teamIds)
          .order("created_at", { ascending: false })
          .limit(20)
      : { data: [] };

  const wfhRequests = (wfhData || [])
    .filter(
      (w) =>
        (!w.request_date || w.request_date >= today) &&
        ["pending", "pending_manager"].includes(
          String(w.status || "").trim().toLowerCase()
        )
    )
    .map((w) => ({
      ...w,
      employeeName: employeeNameMap.get(w.employee_id) || "Employee",
    }));

  return (
    <div className="space-y-6">

      {/* Live Database Summary Cards with Date Filter */}
      <BenchDashboardCards
        managerName={
          `${benchManager.first_name ?? ""} ${benchManager.last_name ?? ""}`.trim() ||
          "Bench Manager"
        }
        pendingLeavesCount={pendingLeaves.length}
        pendingWfhCount={
          wfhRequests.filter(
            (w) =>
              (!w.request_date || w.request_date >= today) &&
              ["pending", "pending_manager"].includes(
                String(w.status || "").trim().toLowerCase()
              )
          ).length
        }
      />

      {/* Existing Leave & WFH Quick Actions Preserved */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Plane className="h-4 w-4 text-indigo-600" />
              Pending Leave Requests ({pendingLeaves.length})
            </h2>
            <Link
              href="/bench-workspace/leaves"
              className="text-xs font-medium text-indigo-600 hover:underline"
            >
              View all
            </Link>
          </div>
          {pendingLeaves.length === 0 ? (
            <div className="rounded-xl border border-gray-200 bg-white p-8 text-center">
              <p className="text-sm font-medium text-gray-900">
                No pending leave requests
              </p>
              <p className="mt-1 text-sm text-gray-500">
                New team leave requests will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {pendingLeaves.slice(0, 5).map((leave) => (
                <div
                  key={leave.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-100 p-3"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      {employeeNameMap.get(leave.employee_id) || "Employee"}
                    </div>
                    <div className="text-xs text-slate-500">
                      {leave.start_date} to {leave.end_date} ({leave.total_days} days)
                    </div>
                  </div>
                  <BenchManagerLeaveActions leaveId={leave.id} />
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <CalendarCheck className="h-4 w-4 text-indigo-600" />
              Pending Work From Home Requests ({wfhRequests.length})
            </h2>
            <Link
              href="/bench-workspace/leaves"
              className="text-xs font-medium text-indigo-600 hover:underline"
            >
              View all
            </Link>
          </div>
          <BenchManagerWFHRequests requests={wfhRequests} showToggle={false} />
        </section>
      </div>
    </div>
  );
}
