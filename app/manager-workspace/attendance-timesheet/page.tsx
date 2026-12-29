
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  FileCheck2,
  Home,
  RefreshCw,
  Search,
  Users,
  X,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import { createClient as createSupabaseBrowserClient } from "@/lib/supabase-browser";
import type { Profile } from "@/lib/types";

type ProjectOption = {
  id: string;
  name: string;
};

type AttendanceStatusFilter = "Present" | "Absent" | "Leave" | "WFH" | null;

type AttendanceItem = {
  id: string;
  employee: string;
  employeeId: string;
  date: string;
  projectId: string | null;
  projectName: string;
  projects: ProjectOption[];
  checkIn: string | null;
  checkOut: string | null;
  checkInFormatted: string | null;
  checkOutFormatted: string | null;
  workingHours: number;
  status: string;
  workMode: string;
  isLate: boolean;
  isRegularized: boolean;
  wfhRequestStatus: string | null;
  leaveApproved: boolean;
  timesheetSubmitted: boolean;
};

type AttendanceResponse = {
  success: boolean;
  message?: string;
  date: string;
  weekStartDate: string;
  selectedProjectId: string;
  projects: ProjectOption[];
  totalReportingManagers: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  leaveCount: number;
  wfhCount: number;
  pendingWfhCount: number;
  attendance: AttendanceItem[];
};

function getTodayIndia() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function formatHours(value: number) {
  const hours = Number(value || 0);

  if (!Number.isFinite(hours)) return "0h";

  return `${hours.toFixed(2)}h`;
}

function formatDisplayDate(value: string) {
  if (!value) return "—";

  const parsed = new Date(`${value}T00:00:00`);

  if (Number.isNaN(parsed.getTime())) return value;

  return parsed.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getStatusStyle(status: string) {
  switch (status) {
    case "Present":
      return "bg-green-50 text-green-700 ring-green-200";

    case "Late":
      return "bg-amber-50 text-amber-700 ring-amber-200";

    case "Absent":
      return "bg-red-50 text-red-700 ring-red-200";

    case "Leave":
      return "bg-purple-50 text-purple-700 ring-purple-200";

    case "WFH":
      return "bg-blue-50 text-blue-700 ring-blue-200";

    case "WFH Pending":
      return "bg-orange-50 text-orange-700 ring-orange-200";

    default:
      return "bg-gray-50 text-gray-700 ring-gray-200";
  }
}

function SummaryCard({
  title,
  value,
  icon: Icon,
  color,
  onClick,
  selected = false,
}: {
  title: string;
  value: number;
  icon: React.ElementType;
  color: string;
  onClick?: () => void;
  selected?: boolean;
}) {
  const content = (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-sm font-medium text-gray-500">{title}</p>
        <p className="mt-2 text-2xl font-bold text-gray-900">{value}</p>
      </div>

      <div
        className={`flex h-11 w-11 items-center justify-center rounded-xl ${color}`}
      >
        <Icon size={21} />
      </div>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={selected}
        className={`w-full rounded-xl border bg-white p-4 text-left shadow-sm transition hover:border-blue-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
          selected ? "border-blue-400 ring-2 ring-blue-100" : "border-gray-200"
        }`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      {content}
    </div>
  );
}

export default function ProjectManagerAttendancePage() {
  const router = useRouter();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  const [date, setDate] = useState(getTodayIndia());
  const [projectId, setProjectId] = useState("");
  const [search, setSearch] = useState("");

  const [statusFilter, setStatusFilter] =
    useState<AttendanceStatusFilter>(null);

  const [data, setData] = useState<AttendanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  // Daily Attendance modal
  const [showDailyAttendance, setShowDailyAttendance] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadProfile() {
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

        const { data: profileData, error: profileError } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", user.id)
          .maybeSingle();

        if (profileError) throw profileError;
        if (cancelled) return;

        setProfile({
          id: user.id,
          email: profileData?.email || user.email || "",
          full_name:
            profileData?.full_name ||
            user.user_metadata?.full_name ||
            user.user_metadata?.name ||
            user.email ||
            "Project Manager",
          role: "employee",
          avatar_url: profileData?.avatar_url || null,
          created_at: String(
            profileData?.created_at || user.created_at || ""
          ),
          updated_at: String(
            profileData?.updated_at ||
              profileData?.created_at ||
              user.updated_at ||
              user.created_at ||
              ""
          ),
        });
      } catch (err) {
        console.error("Project Manager profile loading error:", err);

        if (!cancelled) router.replace("/login");
      } finally {
        if (!cancelled) setProfileLoading(false);
      }
    }

    void loadProfile();

    return () => {
      cancelled = true;
    };
  }, [router]);

  const loadAttendance = useCallback(
    async (showRefresh = false) => {
      try {
        if (showRefresh) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }

        setError("");

        const params = new URLSearchParams({ date });

        if (projectId) {
          params.set("projectId", projectId);
        }

        const response = await fetch(
          `/api/project-manager/attendance?${params.toString()}`,
          {
            method: "GET",
            cache: "no-store",
          }
        );

        const result = (await response.json()) as AttendanceResponse;

        if (!response.ok || !result.success) {
          throw new Error(
            result.message || "Unable to load Reporting Manager attendance."
          );
        }

        setData(result);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong while loading attendance."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [date, projectId]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAttendance();
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [loadAttendance]);

  // Close modal using Escape key
  useEffect(() => {
    if (!showDailyAttendance) return;

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowDailyAttendance(false);
      }
    };

    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("keydown", handleEscape);
    };
  }, [showDailyAttendance]);

  const showAttendanceStatus = (
    status: AttendanceStatusFilter
  ) => {
    setStatusFilter(status);
    setSearch("");

    document
      .getElementById("reporting-manager-attendance-details")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const filteredAttendance = useMemo(() => {
    const query = search.trim().toLowerCase();

    return (data?.attendance || []).filter((item) => {
      const matchesSearch =
        !query ||
        item.employee.toLowerCase().includes(query) ||
        item.employeeId.toLowerCase().includes(query) ||
        item.projectName.toLowerCase().includes(query) ||
        item.status.toLowerCase().includes(query);

      const matchesStatus =
        statusFilter === null ||
        (statusFilter === "WFH"
          ? item.status.toLowerCase().startsWith("wfh")
          : item.status.toLowerCase() === statusFilter.toLowerCase());

      return matchesSearch && matchesStatus;
    });
  }, [data, search, statusFilter]);

  // Daily Attendance uses the currently loaded attendance data.
  const dailyAttendance = data?.attendance || [];

  const dailyPresentCount =
    data?.presentCount || 0;

  const dailyAbsentCount =
    data?.absentCount || 0;

  const dailyLeaveCount =
    data?.leaveCount || 0;

  const dailyWfhCount =
    data?.wfhCount || 0;

  return (
    <div className="pm-page flex h-[100dvh] min-h-0 w-full overflow-hidden bg-[#F4F6FB] text-slate-900">
      <Sidebar
        role="employee"
        isProjectManager
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
      />

      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {profileLoading ? (
          <div className="flex h-16 shrink-0 items-center justify-center border-b border-slate-200 bg-white">
            <RefreshCw className="h-5 w-5 animate-spin text-blue-600" />
            <span className="ml-2 text-xs text-slate-500">
              Loading workspace...
            </span>
          </div>
        ) : profile ? (
          <Header
            profile={profile}
            onMenuClick={() => setMobileOpen(true)}
          />
        ) : null}

        <div className="pm-content-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div className="mx-auto max-w-[1700px] space-y-6 p-4 sm:p-5 lg:p-6">

            {/* PAGE HEADER */}
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <div className="mb-2 flex items-center gap-2 text-sm text-gray-500">
                  <Link
                    href="/manager-workspace"
                    className="inline-flex items-center gap-2 hover:text-blue-600"
                  >
                    <Home size={15} />
                    <span>Dashboard</span>
                  </Link>

                  <span>/</span>
                  <span>Attendance</span>
                </div>

                <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">
                  Reporting Manager Attendance
                </h1>

                <p className="mt-1 text-sm text-gray-500">
                  View attendance, leave, WFH and timesheet status of your
                  assigned Reporting Managers.
                </p>
              </div>

              {/* DAILY ATTENDANCE + REFRESH */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowDailyAttendance(true)}
                  disabled={loading || !data}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <CalendarDays size={16} />
                  Daily Attendance
                </button>

                <button
                  type="button"
                  onClick={() => void loadAttendance(true)}
                  disabled={loading || refreshing}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <RefreshCw
                    size={16}
                    className={refreshing ? "animate-spin" : ""}
                  />
                  Refresh
                </button>
              </div>
            </div>

            {/* SUMMARY CARDS */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              <SummaryCard
                title="Reporting Managers"
                value={data?.totalReportingManagers || 0}
                icon={Users}
                color="bg-blue-50 text-blue-600"
                selected={statusFilter === null}
                onClick={() => showAttendanceStatus(null)}
              />

              <SummaryCard
                title="Present"
                value={data?.presentCount || 0}
                icon={CheckCircle2}
                color="bg-green-50 text-green-600"
                selected={statusFilter === "Present"}
                onClick={() => showAttendanceStatus("Present")}
              />

              <SummaryCard
                title="Absent"
                value={data?.absentCount || 0}
                icon={AlertCircle}
                color="bg-red-50 text-red-600"
                selected={statusFilter === "Absent"}
                onClick={() => showAttendanceStatus("Absent")}
              />

              <SummaryCard
                title="Leave"
                value={data?.leaveCount || 0}
                icon={CalendarDays}
                color="bg-purple-50 text-purple-600"
                selected={statusFilter === "Leave"}
                onClick={() => showAttendanceStatus("Leave")}
              />

              <SummaryCard
                title="WFH"
                value={data?.wfhCount || 0}
                icon={Home}
                color="bg-indigo-50 text-indigo-600"
                selected={statusFilter === "WFH"}
                onClick={() => showAttendanceStatus("WFH")}
              />
            </div>

            {/* FILTERS */}
            <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-700">
                <CalendarDays size={17} />
                Attendance Filters
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label
                    htmlFor="attendance-date"
                    className="mb-1.5 block text-sm font-medium text-gray-600"
                  >
                    Attendance Date
                  </label>

                  <input
                    id="attendance-date"
                    type="date"
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="attendance-project"
                    className="mb-1.5 block text-sm font-medium text-gray-600"
                  >
                    Project
                  </label>

                  <select
                    id="attendance-project"
                    value={projectId}
                    onChange={(event) => setProjectId(event.target.value)}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  >
                    <option value="">All Assigned Projects</option>

                    {(data?.projects || []).map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="attendance-search"
                    className="mb-1.5 block text-sm font-medium text-gray-600"
                  >
                    Search
                  </label>

                  <div className="relative">
                    <Search
                      size={17}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                    />

                    <input
                      id="attendance-search"
                      type="text"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search name, ID or project..."
                      className="w-full rounded-lg border border-gray-300 bg-white py-2.5 pl-9 pr-3 text-sm text-gray-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* ERROR */}
            {error && (
              <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                <AlertCircle size={19} className="mt-0.5 shrink-0" />

                <div>
                  <p className="font-semibold">Unable to load attendance</p>
                  <p className="mt-1">{error}</p>
                </div>
              </div>
            )}

            {/* MAIN ATTENDANCE TABLE */}
            <div
              id="reporting-manager-attendance-details"
              className="scroll-mt-6 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm"
            >
              <div className="flex flex-col justify-between gap-2 border-b border-gray-200 px-4 py-4 sm:flex-row sm:items-center">
                <div>
                  <h2 className="font-semibold text-gray-900">
                    Reporting Manager Attendance Details
                  </h2>

                  <p className="mt-1 text-xs text-gray-500">
                    Attendance for {date}
                    {statusFilter ? ` · ${statusFilter}` : ""}
                  </p>
                </div>

                <div className="flex items-center gap-3 text-sm text-gray-500">
                  <span>
                    Showing{" "}
                    <span className="font-semibold text-gray-900">
                      {filteredAttendance.length}
                    </span>{" "}
                    Reporting Managers
                  </span>

                  {statusFilter && (
                    <button
                      type="button"
                      onClick={() => showAttendanceStatus(null)}
                      className="font-semibold text-blue-600 hover:text-blue-800"
                    >
                      Show all
                    </button>
                  )}
                </div>
              </div>

              {loading ? (
                <div className="flex min-h-64 items-center justify-center">
                  <div className="flex items-center gap-3 text-sm text-gray-500">
                    <RefreshCw size={18} className="animate-spin" />
                    Loading attendance...
                  </div>
                </div>
              ) : filteredAttendance.length === 0 ? (
                <div className="flex min-h-64 flex-col items-center justify-center px-4 text-center">
                  <Users size={35} className="mb-3 text-gray-300" />

                  <h3 className="font-semibold text-gray-800">
                    {statusFilter
                      ? `No ${statusFilter} reporting managers found`
                      : "No Reporting Managers found"}
                  </h3>

                  <p className="mt-1 max-w-md text-sm text-gray-500">
                    {statusFilter
                      ? `No reporting managers have ${statusFilter} attendance for the selected date and project.`
                      : "No active Reporting Managers are assigned to the selected project, or no records match your search."}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1150px] text-left text-sm">
                    <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                      <tr>
                        <th className="px-4 py-3 font-semibold">
                          Reporting Manager
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          Employee ID
                        </th>
                        <th className="px-4 py-3 font-semibold">Project</th>
                        <th className="px-4 py-3 font-semibold">Check In</th>
                        <th className="px-4 py-3 font-semibold">Check Out</th>
                        <th className="px-4 py-3 font-semibold">Hours</th>
                        <th className="px-4 py-3 font-semibold">Work Mode</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold">Timesheet</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-gray-100">
                      {filteredAttendance.map((item) => (
                        <tr
                          key={item.id}
                          className="transition hover:bg-gray-50"
                        >
                          <td className="px-4 py-4">
                            <div className="font-semibold text-gray-900">
                              {item.employee}
                            </div>

                            <div className="mt-1 text-xs text-gray-500">
                              Reporting Manager
                            </div>
                          </td>

                          <td className="px-4 py-4 text-gray-600">
                            {item.employeeId}
                          </td>

                          <td className="max-w-xs px-4 py-4">
                            <div className="font-medium text-gray-800">
                              {item.projectName}
                            </div>
                          </td>

                          <td className="px-4 py-4 text-gray-600">
                            {item.checkInFormatted || "—"}
                          </td>

                          <td className="px-4 py-4 text-gray-600">
                            {item.checkOutFormatted || "—"}
                          </td>

                          <td className="px-4 py-4 font-medium text-gray-700">
                            {formatHours(item.workingHours)}
                          </td>

                          <td className="px-4 py-4 text-gray-600">
                            {item.workMode || "—"}
                          </td>

                          <td className="px-4 py-4">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${getStatusStyle(item.status)}`}
                            >
                              {item.status}
                            </span>

                            {item.isRegularized && (
                              <div className="mt-1 text-xs text-blue-600">
                                Regularized
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-4">
                            {item.timesheetSubmitted ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-green-700">
                                <FileCheck2 size={15} />
                                Submitted
                              </span>
                            ) : (
                              <span className="text-xs font-medium text-amber-700">
                                Not Submitted
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* =====================================================
          DAILY ATTENDANCE MODAL
          ===================================================== */}
      {showDailyAttendance && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-2 sm:p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowDailyAttendance(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="daily-attendance-title"
            className="flex max-h-[96vh] w-full max-w-[1400px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            {/* MODAL HEADER */}
            <div className="flex shrink-0 items-center justify-between border-b border-gray-200 px-5 py-4">
              <div>
                <h2
                  id="daily-attendance-title"
                  className="text-xl font-bold text-gray-900"
                >
                  Daily Attendance Report
                </h2>

                <p className="mt-1 text-sm text-gray-500">
                  Review your team&apos;s attendance for{" "}
                  <strong className="text-gray-700">
                    {formatDisplayDate(date)}
                  </strong>.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowDailyAttendance(false)}
                aria-label="Close daily attendance report"
                className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900"
              >
                <X size={23} />
              </button>
            </div>

            {/* MODAL BODY */}
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">

              {/* SUMMARY CARDS */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <SummaryCard
                  title="Total Team Members"
                  value={data?.totalReportingManagers || 0}
                  icon={Users}
                  color="bg-blue-50 text-blue-600"
                />

                <SummaryCard
                  title="Present"
                  value={dailyPresentCount}
                  icon={CheckCircle2}
                  color="bg-green-50 text-green-600"
                />

                <SummaryCard
                  title="Absent"
                  value={dailyAbsentCount}
                  icon={AlertCircle}
                  color="bg-orange-50 text-orange-600"
                />

                <SummaryCard
                  title="Working From Home"
                  value={dailyWfhCount}
                  icon={Home}
                  color="bg-purple-50 text-purple-600"
                />

                <SummaryCard
                  title="On Leave"
                  value={dailyLeaveCount}
                  icon={CalendarDays}
                  color="bg-cyan-50 text-cyan-600"
                />
              </div>

              {/* DAILY ATTENDANCE TABLE */}
              <div className="overflow-hidden rounded-xl border border-gray-200">
                <div className="border-b border-gray-200 px-4 py-4">
                  <h3 className="font-semibold text-gray-900">
                    Employee Daily Attendance
                  </h3>

                  <p className="mt-1 text-sm text-gray-500">
                    Reporting Manager-wise attendance for{" "}
                    {formatDisplayDate(date)}.
                  </p>
                </div>

                {loading ? (
                  <div className="flex min-h-56 items-center justify-center">
                    <div className="flex items-center gap-3 text-sm text-gray-500">
                      <RefreshCw size={18} className="animate-spin" />
                      Loading attendance...
                    </div>
                  </div>
                ) : dailyAttendance.length === 0 ? (
                  <div className="flex min-h-56 flex-col items-center justify-center px-4 text-center">
                    <Users size={35} className="mb-3 text-gray-300" />

                    <h3 className="font-semibold text-gray-800">
                      No daily attendance records found
                    </h3>

                    <p className="mt-1 text-sm text-gray-500">
                      No Reporting Managers are available for the selected
                      date and project.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[1050px] text-left text-sm">
                      <thead className="bg-gray-50 text-gray-600">
                        <tr>
                          <th className="px-4 py-3 font-semibold">S.No</th>
                          <th className="px-4 py-3 font-semibold">
                            Employee ID
                          </th>
                          <th className="px-4 py-3 font-semibold">
                            Employee Name
                          </th>
                          <th className="px-4 py-3 font-semibold">Login</th>
                          <th className="px-4 py-3 font-semibold">Logout</th>
                          <th className="px-4 py-3 font-semibold">
                            Work Mode
                          </th>
                          <th className="px-4 py-3 font-semibold">
                            Timesheet
                          </th>
                          <th className="px-4 py-3 font-semibold">Status</th>
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-gray-100">
                        {dailyAttendance.map((item, index) => (
                          <tr
                            key={item.id}
                            className="transition hover:bg-gray-50"
                          >
                            <td className="px-4 py-4 text-gray-600">
                              {index + 1}
                            </td>

                            <td className="px-4 py-4 text-gray-600">
                              {item.employeeId || "—"}
                            </td>

                            <td className="px-4 py-4 font-semibold text-gray-900">
                              {item.employee}
                            </td>

                            <td className="px-4 py-4 text-gray-600">
                              {item.checkInFormatted || "—"}
                            </td>

                            <td className="px-4 py-4 text-gray-600">
                              {item.checkOutFormatted || "—"}
                            </td>

                            <td className="px-4 py-4 text-gray-600">
                              {item.workMode || "WFO"}
                            </td>

                            <td className="px-4 py-4">
                              <span
                                className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                                  item.timesheetSubmitted
                                    ? "bg-green-100 text-green-700"
                                    : "bg-amber-100 text-amber-700"
                                }`}
                              >
                                {item.timesheetSubmitted
                                  ? "Submitted"
                                  : "Not Submitted"}
                              </span>
                            </td>

                            <td className="px-4 py-4">
                              <span
                                className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${getStatusStyle(item.status)}`}
                              >
                                {item.status || "Not Checked In"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* MODAL FOOTER */}
            <div className="flex shrink-0 items-center justify-between border-t border-gray-200 bg-white px-5 py-4">
              <p className="hidden text-xs text-gray-500 sm:block">
                Review the attendance details for the selected date.
              </p>

              <button
                type="button"
                onClick={() => setShowDailyAttendance(false)}
                className="rounded-lg border border-gray-300 bg-white px-5 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-gray-100"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
