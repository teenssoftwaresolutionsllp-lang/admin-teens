
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

import { redirect } from "next/navigation";
import Link from "next/link";

import ManagerLeaveActions from "@/components/manager/ApprovalManagerLeave";

import {
  ArrowLeft,
  CalendarDays,
  Plane,
  Users,
  Clock,
  CheckCircle2,
  XCircle,
  History,
  ChevronDown,
} from "lucide-react";

function normalizeStatus(status?: string | null) {
  return String(status || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function formatDate(value?: string | null) {
  if (!value) return "—";

  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString(
    "en-IN",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }
  );
}

function formatDateTime(value?: string | null) {
  if (!value) return "—";

  return new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getStatusStyle(status?: string | null) {
  const value = normalizeStatus(status);

  if (value === "pending_manager") {
    return "bg-amber-50 text-amber-700";
  }

  if (value === "pending" || value === "pending_hr") {
    return "bg-blue-50 text-blue-700";
  }

  if (value === "approved") {
    return "bg-emerald-50 text-emerald-700";
  }

  if (value === "rejected" || value === "cancelled") {
    return "bg-red-50 text-red-700";
  }

  return "bg-slate-100 text-slate-600";
}

function getStatusLabel(status?: string | null) {
  const value = normalizeStatus(status);

  const labels: Record<string, string> = {
    pending_manager: "Pending Your Approval",
    pending: "Waiting for HR",
    pending_hr: "Waiting for HR",
    approved: "Approved",
    rejected: "Rejected",
    cancelled: "Cancelled",
  };

  return labels[value] || status || "Unknown";
}

export default async function ManagerLeavesPage() {
  // AUTHENTICATION
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // VERIFY PROFILE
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

  const admin = await createAdminClient();

  // VERIFY REPORTING MANAGER
  const { data: manager, error: managerError } = await admin
    .from("employees")
    .select("id, first_name, is_reporting_manager")
    .eq("user_id", user.id)
    .maybeSingle();

  if (
    managerError ||
    !manager ||
    manager.is_reporting_manager !== true
  ) {
    redirect("/portal");
  }

  // GET DIRECT TEAM MEMBERS
  const { data: teamData, error: teamError } = await admin
    .from("employees")
    .select(
      "id, first_name, last_name, status, planned_last_working_date, exit_date"
    )
    .eq("reporting_manager_id", manager.id);

  if (teamError) {
    console.error("Manager leave team fetch error:", teamError.message);
  }

  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  // ACTIVE TEAM FILTER
  const teamMembers = (teamData || []).filter((member) => {
    const status = normalizeStatus(member.status);

    if (["terminated", "inactive", "laid_off"].includes(status)) {
      return false;
    }

    const lastWorkingDate =
      member.planned_last_working_date || member.exit_date;

    if (
      lastWorkingDate &&
      today > String(lastWorkingDate).slice(0, 10)
    ) {
      return false;
    }

    return true;
  });

  const teamIds = teamMembers.map((member) => member.id);

  // EMPLOYEE NAME LOOKUP
  const employeeNameMap = new Map(
    teamMembers.map((member) => [
      member.id,
      [member.first_name, member.last_name].filter(Boolean).join(" ") ||
        "Employee",
    ])
  );

  // GET ALL TEAM LEAVE REQUESTS
  // Do not filter only pending_manager here.
  // History requires previously reviewed requests too.
  const { data: leaveData, error: leaveError } =
    teamIds.length > 0
      ? await admin
          .from("leave_requests")
          .select(
            `
              id,
              employee_id,
              start_date,
              end_date,
              total_days,
              is_half_day,
              reason,
              status,
              rejection_reason,
              manager_reviewed_by,
              manager_reviewed_at,
              manager_rejection_reason,
              created_at
            `
          )
          .in("employee_id", teamIds)
          .order("created_at", { ascending: false })
          .limit(500)
      : { data: [], error: null };

  if (leaveError) {
    console.error("Manager leaves fetch error:", leaveError.message);
  }

  const leaveRequests = leaveData || [];

  // PENDING REQUESTS
  const pendingRequests = leaveRequests.filter(
    (leave) => normalizeStatus(leave.status) === "pending_manager"
  );

  // HISTORY:
  // The API stores the logged-in manager's user ID in manager_reviewed_by.
  const historyRequests = leaveRequests.filter(
    (leave) =>
      leave.manager_reviewed_by === user.id &&
      Boolean(leave.manager_reviewed_at)
  );

  // MANAGER REJECTED REQUESTS
  // manager_rejection_reason is set by the manager's rejection API.
  const rejectedHistory = historyRequests.filter(
    (leave) => Boolean(leave.manager_rejection_reason)
  );

  // MANAGER APPROVED REQUESTS
  // These may currently be pending HR, or may have a later HR decision.
  const approvedHistory = historyRequests.filter(
    (leave) => !leave.manager_rejection_reason
  );

  return (
    <div className="min-h-full w-full min-w-0 overflow-x-hidden bg-[#f5f6f8] p-3 text-slate-900 sm:p-5 lg:p-6">
      <div className="mx-auto w-full max-w-7xl">

        {/* HEADER */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
              <Plane className="h-5 w-5" />
            </div>

            <div className="min-w-0">
              <h1 className="text-lg font-bold sm:text-xl">
                Team Leaves
              </h1>

              <p className="mt-1 text-xs text-slate-500">
                Review team leave requests and view your approval history.
              </p>
            </div>
          </div>

          <Link
            href="/manager"
            className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Dashboard
          </Link>
        </div>

        {/* SUMMARY */}
        <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">
                Pending Your Approval
              </p>
              <Clock className="h-5 w-5 text-amber-600" />
            </div>

            <p className="mt-2 text-2xl font-bold text-amber-600">
              {pendingRequests.length}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">
                Approved History
              </p>
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            </div>

            <p className="mt-2 text-2xl font-bold text-emerald-600">
              {approvedHistory.length}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">
                Rejected History
              </p>
              <XCircle className="h-5 w-5 text-red-600" />
            </div>

            <p className="mt-2 text-2xl font-bold text-red-600">
              {rejectedHistory.length}
            </p>
          </div>
        </div>

        {/* PENDING REQUESTS */}
        <div className="mb-6 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4">
            <div>
  <h2 className="text-sm font-bold">
    Pending Leave Requests
  </h2>

  <p className="mt-1 text-xs text-slate-500">
    Review and approve or reject your team&apos;s requests.
  </p>
</div>
            <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
              {pendingRequests.length} Pending
            </span>
          </div>

          {pendingRequests.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <CalendarDays className="mx-auto mb-3 h-8 w-8 text-slate-300" />

              <p className="text-sm font-semibold text-slate-700">
                No pending leave requests
              </p>

              <p className="mt-1 text-xs text-slate-400">
                New requests from your team will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingRequests.map((leave) => (
                <div
                  key={leave.id}
                  className="p-4 transition hover:bg-slate-50/70"
                >
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900">
                        {employeeNameMap.get(leave.employee_id) ||
                          "Employee"}
                      </h3>

                      <p className="mt-1 text-xs text-slate-500">
                        {formatDate(leave.start_date)} –{" "}
                        {formatDate(leave.end_date)}
                      </p>

                      <p className="mt-1 text-xs text-slate-500">
                        {leave.total_days ?? 0} day(s)
                        {leave.is_half_day ? " · Half day" : ""}
                      </p>

                      <p className="mt-2 break-words text-xs text-slate-600">
                        {leave.reason || "No reason provided"}
                      </p>
                    </div>

                    <span
                      className={`inline-flex w-fit shrink-0 rounded-full px-3 py-1 text-[10px] font-semibold ${getStatusStyle(
                        leave.status
                      )}`}
                    >
                      {getStatusLabel(leave.status)}
                    </span>
                  </div>

                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <p className="mb-2 text-xs font-medium text-amber-700">
                      This request is waiting for your approval.
                    </p>

                    <ManagerLeaveActions leaveId={leave.id} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* APPROVED HISTORY */}
        <div className="mb-6 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />

              <div>
                <h2 className="text-sm font-bold">
                  Approved History
                </h2>

                <p className="mt-1 text-xs text-slate-500">
                  Leave requests approved by you and forwarded to HR.
                </p>
              </div>
            </div>

            <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              {approvedHistory.length} Approved
            </span>
          </div>

          {approvedHistory.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <History className="mx-auto mb-3 h-8 w-8 text-slate-300" />

              <p className="text-sm font-semibold text-slate-700">
                No approved history
              </p>

              <p className="mt-1 text-xs text-slate-400">
                Leave requests approved by you will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {approvedHistory.map((leave) => (
                <details key={leave.id} className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 p-4 transition hover:bg-slate-50">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                        <CheckCircle2 className="h-5 w-5" />
                      </div>

                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">
                          {employeeNameMap.get(leave.employee_id) ||
                            "Employee"}
                        </p>

                        <p className="mt-1 text-xs text-slate-500">
                          {formatDate(leave.start_date)} –{" "}
                          {formatDate(leave.end_date)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="rounded-full bg-emerald-50 px-3 py-1 text-[10px] font-semibold text-emerald-700">
                        Approved by You
                      </span>

                      <ChevronDown className="h-4 w-4 text-slate-400 transition group-open:rotate-180" />
                    </div>
                  </summary>

                  <div className="border-t border-slate-100 bg-slate-50/70 p-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <p className="text-[11px] font-medium text-slate-400">
                          Employee
                        </p>
                        <p className="mt-1 text-sm font-semibold text-slate-800">
                          {employeeNameMap.get(leave.employee_id) ||
                            "Employee"}
                        </p>
                      </div>

                      <div>
                        <p className="text-[11px] font-medium text-slate-400">
                          Leave Duration
                        </p>
                        <p className="mt-1 text-sm font-semibold text-slate-800">
                          {leave.total_days} day(s)
                          {leave.is_half_day ? " · Half day" : ""}
                        </p>
                      </div>

                      <div>
                        <p className="text-[11px] font-medium text-slate-400">
                          Start Date
                        </p>
                        <p className="mt-1 text-sm font-semibold text-slate-800">
                          {formatDate(leave.start_date)}
                        </p>
                      </div>

                      <div>
                        <p className="text-[11px] font-medium text-slate-400">
                          End Date
                        </p>
                        <p className="mt-1 text-sm font-semibold text-slate-800">
                          {formatDate(leave.end_date)}
                        </p>
                      </div>

                      <div>
                        <p className="text-[11px] font-medium text-slate-400">
                          Manager Decision
                        </p>
                        <p className="mt-1 text-sm font-semibold text-emerald-700">
                          Approved
                        </p>
                      </div>

                      <div>
                        <p className="text-[11px] font-medium text-slate-400">
                          Decision Date
                        </p>
                        <p className="mt-1 text-sm font-semibold text-slate-800">
                          {formatDateTime(leave.manager_reviewed_at)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4">
                      <p className="text-[11px] font-medium text-slate-400">
                        Employee Reason
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">
                        {leave.reason || "No reason provided"}
                      </p>
                    </div>

                    <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-3">
                      <p className="text-xs font-semibold text-blue-800">
                        Current Leave Status
                      </p>

                      <p className="mt-1 text-xs text-blue-700">
                        {getStatusLabel(leave.status)}
                      </p>
                    </div>
                  </div>
                </details>
              ))}
            </div>
          )}
        </div>

        {/* REJECTED HISTORY */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4">
            <div className="flex items-center gap-2">
              <XCircle className="h-5 w-5 text-red-600" />

              <div>
                <h2 className="text-sm font-bold">
                  Rejected History
                </h2>

                <p className="mt-1 text-xs text-slate-500">
                  Leave requests rejected by you.
                </p>
              </div>
            </div>

            <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">
              {rejectedHistory.length} Rejected
            </span>
          </div>

          {rejectedHistory.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <History className="mx-auto mb-3 h-8 w-8 text-slate-300" />

              <p className="text-sm font-semibold text-slate-700">
                No rejected history
              </p>

              <p className="mt-1 text-xs text-slate-400">
                Leave requests rejected by you will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {rejectedHistory.map((leave) => (
                <details key={leave.id} className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 p-4 transition hover:bg-slate-50">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600">
                        <XCircle className="h-5 w-5" />
                      </div>

                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">
                          {employeeNameMap.get(leave.employee_id) ||
                            "Employee"}
                        </p>

                        <p className="mt-1 text-xs text-slate-500">
                          {formatDate(leave.start_date)} –{" "}
                          {formatDate(leave.end_date)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="rounded-full bg-red-50 px-3 py-1 text-[10px] font-semibold text-red-700">
                        Rejected by You
                      </span>

                      <ChevronDown className="h-4 w-4 text-slate-400 transition group-open:rotate-180" />
                    </div>
                  </summary>

                  <div className="border-t border-slate-100 bg-slate-50/70 p-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <p className="text-[11px] font-medium text-slate-400">
                          Employee
                        </p>
                        <p className="mt-1 text-sm font-semibold text-slate-800">
                          {employeeNameMap.get(leave.employee_id) ||
                            "Employee"}
                        </p>
                      </div>

                      <div>
                        <p className="text-[11px] font-medium text-slate-400">
                          Leave Duration
                        </p>
                        <p className="mt-1 text-sm font-semibold text-slate-800">
                          {leave.total_days} day(s)
                          {leave.is_half_day ? " · Half day" : ""}
                        </p>
                      </div>

                      <div>
                        <p className="text-[11px] font-medium text-slate-400">
                          Start Date
                        </p>
                        <p className="mt-1 text-sm font-semibold text-slate-800">
                          {formatDate(leave.start_date)}
                        </p>
                      </div>

                      <div>
                        <p className="text-[11px] font-medium text-slate-400">
                          End Date
                        </p>
                        <p className="mt-1 text-sm font-semibold text-slate-800">
                          {formatDate(leave.end_date)}
                        </p>
                      </div>

                      <div>
                        <p className="text-[11px] font-medium text-slate-400">
                          Manager Decision
                        </p>
                        <p className="mt-1 text-sm font-semibold text-red-700">
                          Rejected
                        </p>
                      </div>

                      <div>
                        <p className="text-[11px] font-medium text-slate-400">
                          Decision Date
                        </p>
                        <p className="mt-1 text-sm font-semibold text-slate-800">
                          {formatDateTime(leave.manager_reviewed_at)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4">
                      <p className="text-[11px] font-medium text-slate-400">
                        Employee Reason
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">
                        {leave.reason || "No reason provided"}
                      </p>
                    </div>

                    <div className="mt-4 rounded-lg border border-red-100 bg-red-50 p-3">
                      <p className="text-xs font-semibold text-red-800">
                        Manager Rejection Reason
                      </p>

                      <p className="mt-1 whitespace-pre-wrap break-words text-xs text-red-700">
                        {leave.manager_rejection_reason ||
                          "No rejection reason provided"}
                      </p>
                    </div>
                  </div>
                </details>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
