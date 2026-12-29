
"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import Header from "@/components/Header";
import Sidebar from "@/components/Sidebar";
import {
  createClient as createSupabaseBrowserClient,
} from "@/lib/supabase-browser";
import type { Profile } from "@/lib/types";

import {
  CalendarDays,
  House,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  Search,
  UserRound,
  FileText,
  AlertCircle,
  Check,
  X,
} from "lucide-react";

type RequestStatus = "pending" | "approved" | "rejected";

type TabType = "leave" | "wfh";

type EmployeeInfo = {
  id?: string;
  employee_id?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  designation?: string;
};

type ApprovalRequest = {
  id: string;
  employee_id?: string;
  employee_name?: string;
  employee_email?: string;
  employee_code?: string;
  employee_designation?: string;
  request_type?: string;
  start_date?: string;
  end_date?: string;
  request_date?: string;
  total_days?: number;
  reason?: string;
  status: string;
  created_at?: string;
  document_url?: string;
};

type RawRequest = {
  id: string;
  employee_id?: string;
  employee?: EmployeeInfo | null;
  employee_name?: string;
  employee_email?: string;
  employee_code?: string;
  employee_designation?: string;
  request_type?: string;
  leave_type?: string | { name?: string; title?: string } | null;
  leave_type_name?: string;
  start_date?: string;
  end_date?: string;
  request_date?: string;
  total_days?: number;
  totalDays?: number;
  days?: number;
  reason?: string;
  status: string;
  created_at?: string;
  document_url?: string;
  supporting_document_url?: string;
};

type ApiResponse = {
  success?: boolean;
  error?: string;
  message?: string;
  requests?: RawRequest[];
  data?: RawRequest[];
  employeeNotificationSent?: boolean;
  hrNotificationSent?: boolean;
};

const API = {
  leave: "/api/project-manager/approvals/leaves",
  wfh: "/api/project-manager/approvals/wfh",
};

async function readApiResponse(
  response: Response,
  apiName: string
): Promise<ApiResponse> {
  const contentType = response.headers.get("content-type") || "";
  const responseText = await response.text();

  if (!contentType.includes("application/json")) {
    const preview = responseText
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200);

    throw new Error(
      `${apiName} API returned an invalid response. HTTP ${response.status}. ${preview}`
    );
  }

  try {
    return JSON.parse(responseText) as ApiResponse;
  } catch {
    throw new Error(`${apiName} API returned invalid JSON.`);
  }
}

function normalizeStatus(status: string): RequestStatus | null {
  const value = String(status ?? "").trim().toLowerCase();

  if (value === "approved") return "approved";
  if (value === "rejected") return "rejected";

  if (
    value === "pending" ||
    value === "pending_manager" ||
    value === "pending_project_manager"
  ) {
    return "pending";
  }

  return null;
}

function normalizeRequest(
  item: RawRequest,
  tab: TabType
): ApprovalRequest {
  const employee = item.employee;

  const employeeName =
    item.employee_name ||
    `${employee?.first_name ?? ""} ${employee?.last_name ?? ""}`.trim();

  const leaveType =
    typeof item.leave_type === "string"
      ? item.leave_type
      : item.leave_type?.name || item.leave_type?.title || "";

  const requestDate = item.request_date || "";

  return {
    id: item.id,
    employee_id: item.employee_id || employee?.id,
    employee_name: employeeName || "Unknown Employee",
    employee_email: item.employee_email || employee?.email || "",
    employee_code:
      item.employee_code || employee?.employee_id || "",
    employee_designation:
      item.employee_designation || employee?.designation || "",
    request_type:
      item.request_type ||
      item.leave_type_name ||
      leaveType ||
      (tab === "wfh" ? "Work From Home" : "Leave"),
    start_date: item.start_date || requestDate,
    end_date: item.end_date || requestDate,
    request_date: requestDate,
    total_days:
      item.total_days ?? item.totalDays ?? item.days,
    reason: item.reason || "",
    status: item.status,
    created_at: item.created_at,
    document_url:
      item.document_url || item.supporting_document_url || "",
  };
}

function extractRequests(data: ApiResponse): RawRequest[] {
  if (Array.isArray(data.requests)) {
    return data.requests;
  }

  if (Array.isArray(data.data)) {
    return data.data;
  }

  return [];
}

function getStatusLabel(status: string): string {
  const normalized = normalizeStatus(status);

  switch (normalized) {
    case "pending":
      return "Pending";
    case "approved":
      return "Approved";
    case "rejected":
      return "Rejected";
    default:
      return status.replaceAll("_", " ");
  }
}

export default function ProjectManagerApprovalsPage() {
  const router = useRouter();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<TabType>("leave");
  const [statusFilter, setStatusFilter] =
    useState<RequestStatus>("pending");

  const [leaveRequests, setLeaveRequests] =
    useState<ApprovalRequest[]>([]);
  const [wfhRequests, setWfhRequests] =
    useState<ApprovalRequest[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");

  const [processingId, setProcessingId] = useState<string | null>(null);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [selectedRequest, setSelectedRequest] =
    useState<ApprovalRequest | null>(null);

  // Load logged-in Project Manager profile.
  useEffect(() => {
    let mounted = true;

    const loadProfile = async () => {
      try {
        const supabase = createSupabaseBrowserClient();

        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          router.replace("/login");
          return;
        }

        const { data: profileData, error: profileError } =
          await supabase
            .from("profiles")
            .select("*")
            .eq("id", user.id)
            .maybeSingle();

        if (profileError || !profileData) {
          console.error("Profile loading error:", profileError);
          router.replace("/login");
          return;
        }

        const currentProfile = {
          ...profileData,
          id: user.id,
          email: user.email ?? "",
          full_name:
            profileData.full_name ||
            user.user_metadata?.full_name ||
            "",
          role: "employee",
          avatar_url: profileData.avatar_url ?? null,
        } as Profile;

        if (mounted) {
          setProfile(currentProfile);
        }
      } catch (err) {
        console.error("Unable to load Project Manager profile:", err);
        router.replace("/login");
      } finally {
        if (mounted) {
          setProfileLoading(false);
        }
      }
    };

    void loadProfile();

    return () => {
      mounted = false;
    };
  }, [router]);

  // Fetch only actual database requests.
  const loadRequests = useCallback(async (showRefresh = false) => {
    try {
      if (showRefresh) {
        setRefreshing(true);
      }

      setError("");
      setSuccess("");

      const [leaveResponse, wfhResponse] = await Promise.all([
        fetch(API.leave, {
          method: "GET",
          credentials: "include",
          cache: "no-store",
        }),
        fetch(API.wfh, {
          method: "GET",
          credentials: "include",
          cache: "no-store",
        }),
      ]);

      const [leaveData, wfhData] = await Promise.all([
        readApiResponse(leaveResponse, "Leave"),
        readApiResponse(wfhResponse, "WFH"),
      ]);

      if (!leaveResponse.ok || leaveData.success === false) {
        throw new Error(
          leaveData.error || "Unable to load leave requests."
        );
      }

      if (!wfhResponse.ok || wfhData.success === false) {
        throw new Error(
          wfhData.error || "Unable to load WFH requests."
        );
      }

      // No mock data and no locally generated request records.
      const leaveItems = extractRequests(leaveData)
        .filter((item) => Boolean(item.id))
        .map((item) => normalizeRequest(item, "leave"))
        .filter(
          (item) => normalizeStatus(item.status) !== null
        );

      const wfhItems = extractRequests(wfhData)
        .filter((item) => Boolean(item.id))
        .map((item) => normalizeRequest(item, "wfh"))
        .filter(
          (item) => normalizeStatus(item.status) !== null
        );

      setLeaveRequests(leaveItems);
      setWfhRequests(wfhItems);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while loading requests."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Initial fetch.
  useEffect(() => {
    void Promise.resolve().then(() => loadRequests());
  }, [loadRequests]);

  const requests =
    activeTab === "leave" ? leaveRequests : wfhRequests;

  const filteredRequests = requests.filter((request) => {
    const matchesStatus =
      normalizeStatus(request.status) === statusFilter;

    const searchText = [
      request.employee_name,
      request.employee_email,
      request.employee_code,
      request.employee_designation,
      request.request_type,
      request.reason,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return (
      matchesStatus &&
      searchText.includes(search.trim().toLowerCase())
    );
  });

  const pendingCount = requests.filter(
    (item) => normalizeStatus(item.status) === "pending"
  ).length;

  const approvedCount = requests.filter(
    (item) => normalizeStatus(item.status) === "approved"
  ).length;

  const rejectedCount = requests.filter(
    (item) => normalizeStatus(item.status) === "rejected"
  ).length;

  // Approve or reject a real database request.
  const handleApproval = async (
    request: ApprovalRequest,
    action: "approve" | "reject"
  ) => {
    const normalizedStatus = normalizeStatus(request.status);

    if (normalizedStatus !== "pending") {
      setError(
        "This request has already been processed. Please refresh the page."
      );
      return;
    }

    let reason: string | undefined;

    if (action === "reject") {
      const enteredReason = window.prompt(
        "Please enter the rejection reason:"
      );

      if (enteredReason === null) return;

      reason = enteredReason.trim();

      if (!reason) {
        setError("Please provide a rejection reason.");
        return;
      }

      if (reason.length > 1000) {
        setError("Rejection reason cannot exceed 1000 characters.");
        return;
      }
    }

    const confirmed = window.confirm(
      `Are you sure you want to ${action} this ${
        activeTab === "leave" ? "leave" : "WFH"
      } request?`
    );

    if (!confirmed) return;

    try {
      setProcessingId(request.id);
      setError("");
      setSuccess("");

      const response = await fetch(
        `${API[activeTab]}/${encodeURIComponent(request.id)}`,
        {
          method: "PATCH",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ action, reason }),
        }
      );

      const result = await readApiResponse(
        response,
        activeTab === "leave" ? "Leave approval" : "WFH approval"
      );

      if (!response.ok || result.success === false) {
        throw new Error(
          result.error || `Unable to ${action} request.`
        );
      }

      if (activeTab === "leave") {
        const employeeSent =
          result.employeeNotificationSent === true;
        const hrSent =
          result.hrNotificationSent === true;

        if (employeeSent && hrSent) {
          setSuccess(
            action === "approve"
              ? "Leave approved successfully. Notifications sent to HR and employee."
              : "Leave rejected successfully. Notifications sent to HR and employee."
          );
        } else {
          setSuccess(
            action === "approve"
              ? "Leave approved successfully. One or more notifications could not be sent. Please check server logs."
              : "Leave rejected successfully. One or more notifications could not be sent. Please check server logs."
          );
        }
      } else {
        setSuccess(
          action === "approve"
            ? "WFH request approved successfully."
            : "WFH request rejected successfully."
        );
      }

      setSelectedRequest(null);

      // Reload real database records after processing.
      await loadRequests(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to process request."
      );
    } finally {
      setProcessingId(null);
    }
  };

  const formatDate = (date?: string) => {
    if (!date) return "-";

    const datePart = date.slice(0, 10);
    const parts = datePart.split("-");

    if (parts.length !== 3) return "-";

    const [year, month, day] = parts.map(Number);
    const parsed = new Date(year, month - 1, day);

    if (
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day
    ) {
      return "-";
    }

    return parsed.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const getStatusStyle = (status: string) => {
    const normalized = normalizeStatus(status);

    if (normalized === "approved") {
      return "bg-green-100 text-green-700";
    }

    if (normalized === "rejected") {
      return "bg-red-100 text-red-700";
    }

    return "bg-amber-100 text-amber-700";
  };

  const statusOptions: RequestStatus[] = [
    "pending",
    "approved",
    "rejected",
  ];

  if (profileLoading || !profile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6FB]">
        <div className="flex items-center gap-3 text-sm font-medium text-slate-600">
          <RefreshCw className="h-5 w-5 animate-spin" />
          Loading Project Manager workspace...
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] min-h-0 w-full overflow-hidden bg-[#F4F6FB]">
      <Sidebar
        role="employee"
        isProjectManager={true}
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
      />

      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <Header
          profile={profile}
          onMenuClick={() => setMobileOpen(true)}
        />

        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div className="mx-auto w-full max-w-[1600px] space-y-6 p-4 sm:p-6 lg:p-8">

            {/* Page heading */}
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">
                  Leave & WFH Approvals
                </h1>
                <p className="mt-1 text-sm text-slate-500">
                  Manage employee leave and work-from-home requests.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void loadRequests(true)}
                disabled={refreshing}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${
                    refreshing ? "animate-spin" : ""
                  }`}
                />
                Refresh
              </button>
            </div>

            {/* Error message */}
            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                <span className="break-words">{error}</span>
              </div>
            )}

            {/* Success message */}
            {success && (
              <div className="flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-700">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
                <span className="break-words">{success}</span>
              </div>
            )}

            {/* Request statistics */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <StatCard
                title="Pending Requests"
                value={pendingCount}
                icon={Clock}
                color="amber"
              />

              <StatCard
                title="Approved Requests"
                value={approvedCount}
                icon={CheckCircle2}
                color="green"
              />

              <StatCard
                title="Rejected Requests"
                value={rejectedCount}
                icon={XCircle}
                color="red"
              />
            </div>

            {/* Leave / WFH tabs */}
            <div className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("leave");
                    setStatusFilter("pending");
                    setSearch("");
                    setSelectedRequest(null);
                    setError("");
                    setSuccess("");
                  }}
                  className={`flex items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold transition ${
                    activeTab === "leave"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <CalendarDays className="h-4 w-4" />
                  Leave Requests
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("wfh");
                    setStatusFilter("pending");
                    setSearch("");
                    setSelectedRequest(null);
                    setError("");
                    setSuccess("");
                  }}
                  className={`flex items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold transition ${
                    activeTab === "wfh"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <House className="h-4 w-4" />
                  WFH Requests
                </button>
              </div>
            </div>

            {/* Request table */}
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-col gap-4 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap gap-2">
                  {statusOptions.map((status) => (
                    <button
                      type="button"
                      key={status}
                      onClick={() => setStatusFilter(status)}
                      className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                        statusFilter === status
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {status.charAt(0).toUpperCase() +
                        status.slice(1)}
                    </button>
                  ))}
                </div>

                <div className="relative w-full lg:max-w-xs">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search employee..."
                    className="w-full rounded-lg border border-slate-200 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  />
                </div>
              </div>

              {loading ? (
                <div className="flex items-center justify-center py-20 text-slate-500">
                  <RefreshCw className="mr-2 h-5 w-5 animate-spin" />
                  Loading requests...
                </div>
              ) : filteredRequests.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-4 py-20 text-center">
                  {activeTab === "leave" ? (
                    <CalendarDays className="mb-3 h-10 w-10 text-slate-300" />
                  ) : (
                    <House className="mb-3 h-10 w-10 text-slate-300" />
                  )}

                  <h3 className="font-semibold text-slate-700">
                    No {getStatusLabel(statusFilter).toLowerCase()} requests found
                  </h3>

                  <p className="mt-1 text-sm text-slate-400">
                    No matching records were returned by the server.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1000px] text-left">
                    <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-4">Employee</th>
                        <th className="px-5 py-4">Request Type</th>
                        <th className="px-5 py-4">Start Date</th>
                        <th className="px-5 py-4">End Date</th>
                        <th className="px-5 py-4">Duration</th>
                        <th className="px-5 py-4">Status</th>
                        <th className="px-5 py-4">Action</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100">
                      {filteredRequests.map((request) => {
                        const normalized =
                          normalizeStatus(request.status);

                        const canProcess = normalized === "pending";

                        return (
                          <tr
                            key={request.id}
                            className="hover:bg-slate-50"
                          >
                            <td className="px-5 py-4">
                              <div className="flex items-center gap-3">
                                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                                  <UserRound className="h-5 w-5" />
                                </div>

                                <div>
                                  <p className="font-semibold text-slate-800">
                                    {request.employee_name}
                                  </p>

                                  <p className="text-xs text-slate-500">
                                    {request.employee_email ||
                                      request.employee_code ||
                                      request.employee_designation ||
                                      "Employee"}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="px-5 py-4 text-sm text-slate-700">
                              {request.request_type ||
                                (activeTab === "leave"
                                  ? "Leave"
                                  : "WFH")}
                            </td>

                            <td className="px-5 py-4 text-sm text-slate-600">
                              {formatDate(request.start_date)}
                            </td>

                            <td className="px-5 py-4 text-sm text-slate-600">
                              {formatDate(request.end_date)}
                            </td>

                            <td className="px-5 py-4 text-sm text-slate-600">
                              {request.total_days != null
                                ? `${request.total_days} days`
                                : activeTab === "wfh"
                                  ? "1 day"
                                  : "-"}
                            </td>

                            <td className="px-5 py-4">
                              <span
                                className={`rounded-full px-3 py-1 text-xs font-semibold ${getStatusStyle(
                                  request.status
                                )}`}
                              >
                                {getStatusLabel(request.status)}
                              </span>
                            </td>

                            <td className="px-5 py-4">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedRequest(request)
                                  }
                                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                                >
                                  View
                                </button>

                                {canProcess && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleApproval(
                                          request,
                                          "approve"
                                        )
                                      }
                                      disabled={
                                        processingId === request.id
                                      }
                                      title="Approve"
                                      className="rounded-lg bg-green-600 p-2 text-white hover:bg-green-700 disabled:opacity-50"
                                    >
                                      {processingId === request.id ? (
                                        <RefreshCw className="h-4 w-4 animate-spin" />
                                      ) : (
                                        <Check className="h-4 w-4" />
                                      )}
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleApproval(
                                          request,
                                          "reject"
                                        )
                                      }
                                      disabled={
                                        processingId === request.id
                                      }
                                      title="Reject"
                                      className="rounded-lg bg-red-600 p-2 text-white hover:bg-red-700 disabled:opacity-50"
                                    >
                                      <X className="h-4 w-4" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Request details modal */}
      {selectedRequest && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 p-5">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Request Details
                </h2>

                <p className="text-sm text-slate-500">
                  {activeTab === "leave"
                    ? "Leave Request"
                    : "WFH Request"}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedRequest(null)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <Detail
                label="Employee"
                value={selectedRequest.employee_name || "Unknown Employee"}
              />

              <Detail
                label="Email"
                value={selectedRequest.employee_email || "-"}
              />

              <Detail
                label="Request Type"
                value={selectedRequest.request_type || "-"}
              />

              <Detail
                label="Start Date"
                value={formatDate(selectedRequest.start_date)}
              />

              <Detail
                label="End Date"
                value={formatDate(selectedRequest.end_date)}
              />

              <Detail
                label="Duration"
                value={
                  selectedRequest.total_days != null
                    ? `${selectedRequest.total_days} days`
                    : activeTab === "wfh"
                      ? "1 day"
                      : "-"
                }
              />

              <Detail
                label="Status"
                value={getStatusLabel(selectedRequest.status)}
              />

              <div>
                <p className="mb-1 text-xs font-semibold uppercase text-slate-400">
                  Reason
                </p>

                <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                  {selectedRequest.reason || "No reason provided."}
                </p>
              </div>

              {selectedRequest.document_url && (
                <a
                  href={selectedRequest.document_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-600 hover:underline"
                >
                  <FileText className="h-4 w-4" />
                  View Supporting Document
                </a>
              )}
            </div>

            <div className="flex justify-end gap-3 border-t border-slate-200 p-5">
              <button
                type="button"
                onClick={() => setSelectedRequest(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
              >
                Close
              </button>

              {normalizeStatus(selectedRequest.status) === "pending" && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void handleApproval(selectedRequest, "reject")
                    }
                    disabled={processingId === selectedRequest.id}
                    className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Reject
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void handleApproval(selectedRequest, "approve")
                    }
                    disabled={processingId === selectedRequest.id}
                    className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Approve
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({
  title,
  value,
  icon: Icon,
  color,
}: {
  title: string;
  value: number;
  icon: React.ElementType;
  color: "amber" | "green" | "red";
}) {
  const styles = {
    amber: "bg-amber-50 text-amber-600",
    green: "bg-green-50 text-green-600",
    red: "bg-red-50 text-red-600",
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-slate-500">
            {title}
          </p>

          <p className="mt-2 text-3xl font-bold text-slate-900">
            {value}
          </p>
        </div>

        <div className={`rounded-xl p-3 ${styles[color]}`}>
          <Icon className="h-6 w-6" />
        </div>
      </div>
    </div>
  );
}

function Detail({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
      <p className="text-sm text-slate-500">{label}</p>

      <p className="text-right text-sm font-semibold text-slate-800">
        {value}
      </p>
    </div>
  );
}
