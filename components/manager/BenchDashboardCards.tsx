"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Users,
  CheckCircle2,
  GraduationCap,
  ClipboardList,
  Briefcase,
  ArrowRight,
  Calendar,
  RefreshCw,
  Zap,
  ListTodo,
  FolderKanban,
  Plane,
  GitCompareArrows,
  BadgeCheck,
  Clock,
  Activity,
} from "lucide-react";

type DashboardPayload = {
  today: string;
  employee: {
    total: number;
    available: number;
    training: number;
    underEvaluation: number;
    proposed: number;
    allocated: number;
    onLeave: number;
    released: number;
  };
  readiness: {
    ready: number;
    needsTraining: number;
    underEvaluation: number;
  };
  performanceReadiness: {
    ready: number;
    needsTraining: number;
    underEvaluation: number;
  };
  unreviewedEmployees?: string[];
  aging: {
    "0-15": number;
    "16-30": number;
    "31-60": number;
    "61-90": number;
    "90+": number;
  };
  attendance: {
    present: number;
    absent: number;
    late: number;
    wfh: number;
    pending: number;
  };
  tasks: {
    total: number;
    pending: number;
    inProgress: number;
    submitted: number;
    completed: number;
    overdue: number;
    recent: Array<{
      id: string;
      title: string;
      employee_name: string;
      status: string;
      due_date: string | null;
    }>;
  };
  resources: {
    openRequests: number;
    pendingNominations: number;
    awaitingPm: number;
    awaitingHr: number;
    approvedNominations: number;
    recentRequests: Array<{
      id: string;
      project_name: string;
      required_role: string;
      required_skills: string[];
      resource_count: number;
      expected_start_date: string | null;
      priority: string;
      status: string;
    }>;
  };
  pendingActions: {
    pendingTasks: number;
    submittedTasks: number;
    overdueTasks: number;
    awaitingReadiness: number;
    pendingLeaves: number;
    pendingWfh: number;
    pendingNominations: number;
  };
  recentActivities: Array<{
    id: string;
    action: string;
    entity_type: string;
    employee_id: string | null;
    employee_name: string;
    created_at: string;
  }>;
};

type DonutSegment = {
  label: string;
  value: number;
  color: string;
  href: string;
};

function DonutChart({
  centerValue,
  centerLabel,
  segments,
}: {
  centerValue: string | number;
  centerLabel: string;
  segments: DonutSegment[];
}) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  let gradient = "#e2e8f0 0deg 360deg";
  if (total > 0) {
    let currentDeg = 0;
    const stops: string[] = [];
    for (const seg of segments) {
      if (seg.value <= 0) continue;
      const deg = (seg.value / total) * 360;
      stops.push(`${seg.color} ${currentDeg}deg ${currentDeg + deg}deg`);
      currentDeg += deg;
    }
    if (stops.length > 0) gradient = stops.join(", ");
  }

  return (
    <div
      className="relative flex h-32 w-32 shrink-0 items-center justify-center rounded-full"
      style={{ background: `conic-gradient(${gradient})` }}
    >
      <div className="flex h-20 w-20 flex-col items-center justify-center rounded-full bg-white text-center shadow-inner">
        <span className="text-xl font-bold text-slate-900">{centerValue}</span>
        <span className="text-[11px] font-medium text-slate-500">{centerLabel}</span>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  href,
  icon: Icon,
  iconBg,
  iconColor,
}: {
  label: string;
  value: number;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  iconBg: string;
  iconColor: string;
}) {
  return (
    <Link
      href={href}
      className="group flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:border-indigo-300 hover:shadow-md"
    >
      <div className="flex items-center gap-3.5">
        <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${iconBg}`}>
          <Icon className={`h-5 w-5 ${iconColor}`} />
        </div>
        <div>
          <div className="text-2xl font-bold text-slate-900">{value}</div>
          <div className="text-xs font-medium text-slate-500">{label}</div>
        </div>
      </div>
      <ArrowRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-500" />
    </Link>
  );
}

export default function BenchDashboardCards({
  managerName = "Bench Manager",
}: {
  managerName?: string;
  pendingLeavesCount?: number;
  pendingWfhCount?: number;
}) {
  const [range, setRange] = useState<"today" | "week" | "month" | "custom">("today");
  const [fromDate, setFromDate] = useState(() =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date())
  );
  const [toDate, setToDate] = useState(fromDate);
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ range });
      if (range === "custom") {
        params.set("from", fromDate);
        params.set("to", toDate);
      }
      const res = await fetch(`/api/bench-manager/dashboard?${params.toString()}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.message || "Failed to load dashboard");
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }, [range, fromDate, toDate]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ range });
    if (range === "custom") {
      params.set("from", fromDate);
      params.set("to", toDate);
    }
    fetch(`/api/bench-manager/dashboard?${params.toString()}`)
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (!json.success) {
          throw new Error(json.message || "Failed to load dashboard");
        }
        setData(json);
        setError(null);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load dashboard"
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [range, fromDate, toDate]);

  const istDateLabel = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());

  return (
    <div className="space-y-6">
      {/* 1. Dashboard Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-indigo-100 bg-gradient-to-r from-indigo-50 via-purple-50 to-indigo-100/70 p-5 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm">
            <Users className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              Welcome back, {managerName}!
            </h1>
            <p className="text-sm text-slate-600">
              Monitor bench employees, track their readiness, and manage resource availability.
            </p>
            <p className="mt-0.5 text-xs font-medium text-indigo-700">{istDateLabel} (IST)</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-white/80 bg-white/90 p-1 shadow-sm">
            {(["today", "week", "month", "custom"] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize transition ${
                  range === r
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {r === "week" ? "This Week" : r === "month" ? "This Month" : r}
              </button>
            ))}
          </div>
          {range === "custom" && (
            <div className="flex items-center gap-1.5 rounded-xl border border-white/80 bg-white/90 px-2.5 py-1.5 text-xs shadow-sm">
              <Calendar className="h-3.5 w-3.5 text-indigo-600" />
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="bg-transparent outline-none"
              />
              <span>–</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="bg-transparent outline-none"
              />
            </div>
          )}
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/80 bg-white/90 px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={load}
            className="rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700"
          >
            Retry
          </button>
        </div>
      )}

      {loading || !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white/70"
            />
          ))}
        </div>
      ) : (
        <>
          {/* Quick Actions at Top */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Quick Actions
            </h2>
            <div className="grid grid-cols-2 gap-2.5 text-xs font-semibold sm:grid-cols-4 lg:grid-cols-7">
              {[
                { label: "Employee Directory", href: "/bench-workspace/employees", icon: Users },
                { label: "Attendance & Timesheets", href: "/bench-workspace/attendance-timesheet", icon: GitCompareArrows },
                { label: "Tasks & Training", href: "/bench-workspace/tasks", icon: ListTodo },
                { label: "Skills & Readiness", href: "/bench-workspace/skills-readiness", icon: BadgeCheck },
                { label: "Resource Requests", href: "/bench-workspace/resource-requests", icon: FolderKanban },
                { label: "Leave & WFH", href: "/bench-workspace/leaves", icon: Plane },
                { label: "Bench Reviews", href: "/bench-workspace/reviews", icon: ClipboardList },
              ].map((nav) => {
                const Icon = nav.icon;
                return (
                  <Link
                    key={nav.href}
                    href={nav.href}
                    className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-slate-700 hover:border-indigo-200 hover:bg-indigo-50/50"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-indigo-600" />
                    <span className="truncate">{nav.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Pending Performance Review Notification */}
          {data.unreviewedEmployees && data.unreviewedEmployees.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <div>
                <span className="font-semibold">
                  {data.unreviewedEmployees.length} bench{" "}
                  {data.unreviewedEmployees.length === 1
                    ? "employee needs"
                    : "employees need"}{" "}
                  a Performance Review:
                </span>{" "}
                <span className="text-amber-800">
                  {data.unreviewedEmployees.slice(0, 3).join(", ")}
                  {data.unreviewedEmployees.length > 3
                    ? ` +${data.unreviewedEmployees.length - 3} more`
                    : ""}
                </span>
              </div>
              <Link
                href="/bench-workspace/reviews"
                className="inline-flex items-center rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Take Performance Review
              </Link>
            </div>
          )}

          {/* 2. Employee Overview – KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <KpiCard
              label="Total Bench Employees"
              value={data.employee.total}
              href="/bench-workspace/employees"
              icon={Users}
              iconBg="bg-indigo-100"
              iconColor="text-indigo-600"
            />
            <KpiCard
              label="Available Employees"
              value={data.employee.available}
              href="/bench-workspace/employees?status=Available"
              icon={CheckCircle2}
              iconBg="bg-emerald-100"
              iconColor="text-emerald-600"
            />
            <KpiCard
              label="Pending Performance Reviews"
              value={Math.max(
                0,
                data.employee.total -
                  (data.performanceReadiness.ready +
                    data.performanceReadiness.needsTraining +
                    data.performanceReadiness.underEvaluation)
              )}
              href="/bench-workspace/reviews"
              icon={ClipboardList}
              iconBg="bg-amber-100"
              iconColor="text-amber-600"
            />
            <KpiCard
              label="Needs Training"
              value={data.readiness.needsTraining}
              href="/bench-workspace/reviews"
              icon={GraduationCap}
              iconBg="bg-amber-100"
              iconColor="text-amber-600"
            />
            <KpiCard
              label="Under Evaluation"
              value={data.readiness.underEvaluation}
              href="/bench-workspace/reviews"
              icon={ClipboardList}
              iconBg="bg-sky-100"
              iconColor="text-sky-600"
            />
            <KpiCard
              label="Currently Allocated"
              value={data.employee.allocated}
              href="/bench-workspace/employees?status=Allocated"
              icon={Briefcase}
              iconBg="bg-blue-100"
              iconColor="text-blue-600"
            />
          </div>

          {/* 3. Bench Employee Distribution & Readiness Distribution */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Bench Employee Distribution
                </h2>
                <Link
                  href="/bench-workspace/employees"
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  Directory →
                </Link>
              </div>
              <div className="flex flex-wrap items-center gap-6">
                <DonutChart
                  centerValue={data.employee.total}
                  centerLabel="Active Bench"
                  segments={[
                    { label: "Available", value: data.employee.available, color: "#10b981", href: "/bench-workspace/employees" },
                    { label: "Training", value: data.employee.training, color: "#f59e0b", href: "/bench-workspace/employees" },
                    { label: "Under Evaluation", value: data.employee.underEvaluation, color: "#0ea5e9", href: "/bench-workspace/employees" },
                    { label: "Proposed", value: data.employee.proposed, color: "#6366f1", href: "/bench-workspace/resource-requests" },
                    { label: "Allocated", value: data.employee.allocated, color: "#3b82f6", href: "/bench-workspace/allocations" },
                    { label: "On Leave", value: data.employee.onLeave, color: "#f43f5e", href: "/bench-workspace/leaves" },
                  ]}
                />
                <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  {[
                    { label: "Available", val: data.employee.available, color: "bg-emerald-500", href: "/bench-workspace/employees" },
                    { label: "Training", val: data.employee.training, color: "bg-amber-500", href: "/bench-workspace/employees" },
                    { label: "Under Evaluation", val: data.employee.underEvaluation, color: "bg-sky-500", href: "/bench-workspace/employees" },
                    { label: "Proposed", val: data.employee.proposed, color: "bg-indigo-500", href: "/bench-workspace/resource-requests" },
                    { label: "Allocated", val: data.employee.allocated, color: "bg-blue-500", href: "/bench-workspace/allocations" },
                    { label: "On Leave", val: data.employee.onLeave, color: "bg-rose-500", href: "/bench-workspace/leaves" },
                    { label: "Released", val: data.employee.released, color: "bg-slate-400", href: "/bench-workspace/employees" },
                  ].map((item) => (
                    <Link
                      key={item.label}
                      href={item.href}
                      className="flex items-center justify-between rounded px-1.5 py-0.5 hover:bg-slate-50"
                    >
                      <span className="flex items-center gap-1.5 text-slate-600">
                        <span className={`h-2 w-2 rounded-full ${item.color}`} />
                        {item.label}
                      </span>
                      <span className="font-semibold text-slate-900">{item.val}</span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Performance Readiness
                </h2>
                <Link
                  href="/bench-workspace/reviews"
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  Performance Reviews →
                </Link>
              </div>
              <div className="flex flex-wrap items-center gap-6">
                {(() => {
                  const pr = data.performanceReadiness;
                  const prTotal = pr.ready + pr.needsTraining + pr.underEvaluation;
                  const notReviewed = Math.max(0, data.employee.total - prTotal);
                  const totalWithUnreviewed = prTotal + notReviewed;
                  return (
                    <>
                      <DonutChart
                        centerValue={
                          totalWithUnreviewed > 0
                            ? `${Math.round((pr.ready / totalWithUnreviewed) * 100)}%`
                            : "0%"
                        }
                        centerLabel={prTotal > 0 ? "Ready" : "Not Reviewed"}
                        segments={
                          prTotal > 0
                            ? [
                                { label: "Ready", value: pr.ready, color: "#10b981", href: "/bench-workspace/reviews" },
                                { label: "Needs Training", value: pr.needsTraining, color: "#f59e0b", href: "/bench-workspace/reviews" },
                                { label: "Under Evaluation", value: pr.underEvaluation, color: "#6366f1", href: "/bench-workspace/reviews" },
                                { label: "Not Reviewed", value: notReviewed, color: "#cbd5e1", href: "/bench-workspace/reviews" },
                              ]
                            : [
                                { label: "Not Reviewed", value: Math.max(1, notReviewed), color: "#cbd5e1", href: "/bench-workspace/reviews" },
                              ]
                        }
                      />
                      <div className="flex-1 space-y-2.5 text-xs">
                        {[
                          { label: "Ready", val: pr.ready, color: "bg-emerald-500" },
                          { label: "Needs Training", val: pr.needsTraining, color: "bg-amber-500" },
                          { label: "Under Evaluation", val: pr.underEvaluation, color: "bg-indigo-500" },
                          { label: "Not Reviewed", val: notReviewed, color: "bg-slate-300" },
                        ].map((item) => (
                          <Link
                            key={item.label}
                            href="/bench-workspace/reviews"
                            className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 hover:bg-slate-100"
                          >
                            <span className="flex items-center gap-2 text-slate-700">
                              <span className={`h-2.5 w-2.5 rounded-full ${item.color}`} />
                              {item.label}
                            </span>
                            <span className="font-bold text-slate-900">{item.val}</span>
                          </Link>
                        ))}
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          </div>

          {/* 4. Bench Aging Overview & 5. Attendance Overview */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Clock className="h-4 w-4 text-indigo-600" /> Bench Aging Overview
                </h2>
                <Link
                  href="/bench-workspace/bench-aging"
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  View Aging →
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                {([
                  ["0-15", "0–15d"],
                  ["16-30", "16–30d"],
                  ["31-60", "31–60d"],
                  ["61-90", "61–90d"],
                  ["90+", "90+d"],
                ] as const).map(([key, label]) => (
                  <Link
                    key={key}
                    href="/bench-workspace/bench-aging"
                    className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-center transition hover:border-indigo-200 hover:bg-indigo-50/40"
                  >
                    <div className="text-lg font-bold text-slate-900">{data.aging[key]}</div>
                    <div className="text-[11px] font-medium text-slate-500">{label}</div>
                  </Link>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <GitCompareArrows className="h-4 w-4 text-emerald-600" /> Attendance Overview
                </h2>
                <Link
                  href="/bench-workspace/attendance-timesheet"
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  Attendance →
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                {[
                  { label: "Present", val: data.attendance.present, cls: "text-emerald-700 bg-emerald-50" },
                  { label: "Absent", val: data.attendance.absent, cls: "text-rose-700 bg-rose-50" },
                  { label: "Late", val: data.attendance.late, cls: "text-amber-700 bg-amber-50" },
                  { label: "WFH", val: data.attendance.wfh, cls: "text-blue-700 bg-blue-50" },
                  { label: "Pending", val: data.attendance.pending, cls: "text-slate-700 bg-slate-100" },
                ].map((item) => (
                  <Link
                    key={item.label}
                    href="/bench-workspace/attendance-timesheet"
                    className={`rounded-xl p-3 text-center transition hover:opacity-85 ${item.cls}`}
                  >
                    <div className="text-lg font-bold">{item.val}</div>
                    <div className="text-[11px] font-medium">{item.label}</div>
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {/* 6. Tasks & Training Overview & 7. Resource Requests Overview */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ListTodo className="h-4 w-4 text-indigo-600" /> Tasks & Training Overview
                </h2>
                <Link
                  href="/bench-workspace/tasks"
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  All Tasks →
                </Link>
              </div>
              <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {[
                  { label: "Total", val: data.tasks.total },
                  { label: "Pending", val: data.tasks.pending },
                  { label: "In Progress", val: data.tasks.inProgress },
                  { label: "Review", val: data.tasks.submitted },
                  { label: "Completed", val: data.tasks.completed },
                  { label: "Overdue", val: data.tasks.overdue },
                ].map((t) => (
                  <Link
                    key={t.label}
                    href="/bench-workspace/tasks"
                    className="rounded-lg bg-slate-50 p-2 text-center hover:bg-slate-100"
                  >
                    <div className="text-base font-bold text-slate-900">{t.val}</div>
                    <div className="text-[10px] font-medium text-slate-500">{t.label}</div>
                  </Link>
                ))}
              </div>
              {data.tasks.recent.length === 0 ? (
                <p className="text-xs text-slate-400">No tasks assigned yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {data.tasks.recent.map((t) => (
                    <Link
                      key={t.id}
                      href="/bench-workspace/tasks"
                      className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs hover:bg-slate-50"
                    >
                      <span className="font-medium text-slate-800">
                        {t.title} · <span className="text-slate-500">{t.employee_name}</span>
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                        {t.status}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <FolderKanban className="h-4 w-4 text-indigo-600" /> Resource Requests Pipeline
                </h2>
                <Link
                  href="/bench-workspace/resource-requests"
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  View All →
                </Link>
              </div>
              <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
                {[
                  { label: "Open", val: data.resources.openRequests },
                  { label: "Pending Nom.", val: data.resources.pendingNominations },
                  { label: "Awaiting PM", val: data.resources.awaitingPm },
                  { label: "Awaiting HR", val: data.resources.awaitingHr },
                  { label: "Approved", val: data.resources.approvedNominations },
                ].map((r) => (
                  <Link
                    key={r.label}
                    href="/bench-workspace/resource-requests"
                    className="rounded-lg bg-slate-50 p-2 text-center hover:bg-slate-100"
                  >
                    <div className="text-base font-bold text-indigo-600">{r.val}</div>
                    <div className="text-[10px] font-medium text-slate-500">{r.label}</div>
                  </Link>
                ))}
              </div>
              {data.resources.recentRequests.length === 0 ? (
                <p className="text-xs text-slate-400">No resource requests found.</p>
              ) : (
                <div className="space-y-1.5">
                  {data.resources.recentRequests.map((r) => (
                    <Link
                      key={r.id}
                      href="/bench-workspace/resource-requests"
                      className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs hover:bg-slate-50"
                    >
                      <span className="font-medium text-slate-800">
                        {r.project_name} · <span className="text-slate-500">{r.required_role}</span>
                      </span>
                      <span className="rounded bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
                        {r.status}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 8. Pending Actions */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
            <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <Zap className="h-4 w-4 text-amber-500" /> Pending Actions
            </h2>
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
              {[
                { label: "Tasks Submitted for Review", val: data.pendingActions.submittedTasks, href: "/bench-workspace/tasks" },
                { label: "Overdue Tasks", val: data.pendingActions.overdueTasks, href: "/bench-workspace/tasks" },
                { label: "Awaiting Readiness Review", val: data.pendingActions.awaitingReadiness, href: "/bench-workspace/skills-readiness" },
                { label: "Pending Leave Requests", val: data.pendingActions.pendingLeaves, href: "/bench-workspace/leaves" },
                { label: "Pending WFH Requests", val: data.pendingActions.pendingWfh, href: "/bench-workspace/leaves" },
                { label: "Pending Nominations", val: data.pendingActions.pendingNominations, href: "/bench-workspace/resource-requests" },
              ].map((act) => (
                <Link
                  key={act.label}
                  href={act.href}
                  className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 hover:bg-slate-100"
                >
                  <span className="text-slate-700">{act.label}</span>
                  <span className="rounded bg-amber-100 px-2 py-0.5 font-bold text-amber-800">
                    {act.val}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
