"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Users,
  Search,
  Download,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  X,
  Loader2,
} from "lucide-react";

type BenchEmployeeRow = {
  id: string;
  employee_id: string | null;
  name: string;
  designation: string;
  department: string;
  location: string;
  experience_years: number;
  primary_skills: string[];
  secondary_skills: string[];
  bench_start_date: string | null;
  expected_availability_date: string | null;
  bench_status: string;
  readiness_status: string;
  has_review?: boolean;
  allocation_pct: number;
  allocation_status: string;
  attendance_status: string;
  task_progress: { total: number; completed: number; avgProgress: number };
};

const PAGE_SIZE = 10;

export default function BenchEmployeesDirectoryPage() {
  const [employees, setEmployees] = useState<BenchEmployeeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("all");
  const [designation, setDesignation] = useState("all");
  const [skillFilter, setSkillFilter] = useState("");
  const [location, setLocation] = useState("all");
  const [benchStatus, setBenchStatus] = useState("all");
  const [readiness, setReadiness] = useState("all");
  const [allocationFilter, setAllocationFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"name" | "experience" | "bench_status">("name");
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [nowMs] = useState(() => Date.now());

  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<{
    employee: {
      id: string;
      employee_id: string | null;
      first_name: string | null;
      last_name: string | null;
      email: string | null;
      designation: string | null;
      department: string | null;
      location: string | null;
      joining_date: string | null;
    };
    assignments: Array<{
      start_date: string;
      bench_status: string;
      readiness_status: string;
  has_review?: boolean;
      is_current: boolean;
    }>;
    skills: Array<{
      id: string;
      skill_name: string;
      proficiency_level: string;
      experience_years: number;
    }>;
    attendanceHistory: Array<{ status: string | null }>;
    leaveHistory: Array<{ status: string; total_days: number }>;
    tasks: Array<{
      id: string;
      title: string;
      status: string;
      progress_pct: number;
    }>;
  } | null>(null);

  async function openEmployeeModal(empId: string) {
    setSelectedEmpId(empId);
    setDetailLoading(true);
    setDetailError(null);
    setDetailData(null);
    try {
      const res = await fetch(`/api/bench-manager/employees/${empId}`);
      const json = await res.json();
      if (!json.success) {
        setDetailError(json.message || "Failed to load employee details.");
        return;
      }
      setDetailData(json);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : "Failed to load employee details.");
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/bench-manager/employees")
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (!data.success) throw new Error(data.message || "Failed to load");
        setEmployees(data.employees || []);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const departments = useMemo(
    () => Array.from(new Set(employees.map((e) => e.department).filter((d) => d && d !== "-"))),
    [employees]
  );
  const designations = useMemo(
    () => Array.from(new Set(employees.map((e) => e.designation).filter((d) => d && d !== "-"))),
    [employees]
  );
  const locations = useMemo(
    () => Array.from(new Set(employees.map((e) => e.location).filter((l) => l && l !== "-"))),
    [employees]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sk = skillFilter.trim().toLowerCase();
    return employees
      .filter((e) => {
        if (
          q &&
          !e.name.toLowerCase().includes(q) &&
          !(e.employee_id || "").toLowerCase().includes(q) &&
          !e.designation.toLowerCase().includes(q)
        ) {
          return false;
        }
        if (department !== "all" && e.department !== department) return false;
        if (designation !== "all" && e.designation !== designation) return false;
        if (location !== "all" && e.location !== location) return false;
        if (benchStatus !== "all" && e.bench_status !== benchStatus) return false;
        if (readiness !== "all" && e.readiness_status !== readiness) return false;
        if (allocationFilter !== "all") {
          if (allocationFilter === "unallocated" && e.allocation_pct > 0) return false;
          if (allocationFilter === "partial" && (e.allocation_pct <= 0 || e.allocation_pct >= 100))
            return false;
          if (allocationFilter === "full" && e.allocation_pct < 100) return false;
        }
        if (sk) {
          const allSkills = [...e.primary_skills, ...e.secondary_skills].join(" ").toLowerCase();
          if (!allSkills.includes(sk)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortBy === "name") cmp = a.name.localeCompare(b.name);
        else if (sortBy === "experience") cmp = a.experience_years - b.experience_years;
        else cmp = a.bench_status.localeCompare(b.bench_status);
        return sortAsc ? cmp : -cmp;
      });
  }, [
    employees,
    search,
    department,
    designation,
    location,
    benchStatus,
    readiness,
    allocationFilter,
    skillFilter,
    sortBy,
    sortAsc,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  function exportCsv() {
    const headers = [
      "Employee ID",
      "Name",
      "Designation",
      "Department",
      "Location",
      "Experience (Yrs)",
      "Primary Skills",
      "Bench Status",
      "Readiness",
      "Allocation",
      "Attendance",
    ];
    const rows = filtered.map((e) => [
      e.employee_id || "",
      e.name,
      e.designation,
      e.department,
      e.location,
      String(e.experience_years),
      e.primary_skills.join("; "),
      e.bench_status,
      e.readiness_status,
      e.allocation_status,
      e.attendance_status,
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "bench-employees.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function toggleSort(col: "name" | "experience" | "bench_status") {
    if (sortBy === col) setSortAsc(!sortAsc);
    else {
      setSortBy(col);
      setSortAsc(true);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Users className="h-6 w-6 text-indigo-600" />
            Bench Employee Directory
          </h1>
          <p className="text-sm text-slate-500">
            Authorized bench roster with skills, readiness, attendance, and allocation status.
          </p>
        </div>
        <button
          onClick={exportCsv}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-4 w-4" />
          Export CSV
        </button>
      </div>

      {/* Pending Performance Review Notification */}
      {(() => {
        const unreviewed = employees.filter((e) => e.has_review === false);
        if (unreviewed.length === 0) return null;
        const preview = unreviewed
          .slice(0, 3)
          .map((e) => e.name)
          .join(", ");
        const extra = unreviewed.length > 3 ? ` +${unreviewed.length - 3} more` : "";
        return (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <div>
              <span className="font-semibold">
                {unreviewed.length} bench{" "}
                {unreviewed.length === 1 ? "employee needs" : "employees need"} a
                Performance Review:
              </span>{" "}
              <span className="text-amber-800">
                {preview}
                {extra}
              </span>
            </div>
            <Link
              href="/bench-workspace/reviews"
              className="inline-flex items-center rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Take Performance Review
            </Link>
          </div>
        );
      })()}

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search name, ID, designation..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <input
          type="text"
          placeholder="Filter by skill (e.g. React, Python)"
          value={skillFilter}
          onChange={(e) => {
            setSkillFilter(e.target.value);
            setPage(1);
          }}
          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
        />
        <select
          value={department}
          onChange={(e) => {
            setDepartment(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="all">All Departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select
          value={designation}
          onChange={(e) => {
            setDesignation(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="all">All Designations</option>
          {designations.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select
          value={location}
          onChange={(e) => {
            setLocation(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="all">All Locations</option>
          {locations.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
        <select
          value={benchStatus}
          onChange={(e) => {
            setBenchStatus(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="all">All Bench Statuses</option>
          <option value="Available">Available</option>
          <option value="Training">Training</option>
          <option value="Under Evaluation">Under Evaluation</option>
          <option value="Proposed">Proposed</option>
          <option value="Allocated">Allocated</option>
          <option value="On Leave">On Leave</option>
        </select>
        <select
          value={readiness}
          onChange={(e) => {
            setReadiness(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="all">All Readiness</option>
          <option value="Ready">Ready</option>
          <option value="Needs Training">Needs Training</option>
          <option value="Under Evaluation">Under Evaluation</option>
        </select>
        <select
          value={allocationFilter}
          onChange={(e) => {
            setAllocationFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="all">All Allocations</option>
          <option value="unallocated">Unallocated (0%)</option>
          <option value="partial">Partially Allocated</option>
          <option value="full">Fully Allocated (100%)</option>
        </select>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
            <tr>
              <th className="px-4 py-3">
                <button
                  onClick={() => toggleSort("name")}
                  className="inline-flex items-center gap-1 hover:text-slate-900"
                >
                  Employee <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-4 py-3">Dept / Location</th>
              <th className="px-4 py-3">
                <button
                  onClick={() => toggleSort("experience")}
                  className="inline-flex items-center gap-1 hover:text-slate-900"
                >
                  Exp <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-4 py-3">Primary Skills</th>
              <th className="px-4 py-3">
                <button
                  onClick={() => toggleSort("bench_status")}
                  className="inline-flex items-center gap-1 hover:text-slate-900"
                >
                  Bench Status <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-4 py-3">Readiness</th>
              <th className="px-4 py-3">Attendance</th>
              <th className="px-4 py-3">Tasks</th>
              <th className="px-4 py-3">Allocation</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                  Loading bench employees...
                </td>
              </tr>
            ) : paged.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                  No bench employees match the selected filters.
                </td>
              </tr>
            ) : (
              paged.map((emp) => (
                <tr key={emp.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => openEmployeeModal(emp.id)}
                      className="text-left font-medium text-indigo-600 hover:underline"
                    >
                      {emp.name}
                    </button>
                    <div className="text-xs text-slate-500">
                      {emp.employee_id || "—"} · {emp.designation}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div>{emp.department}</div>
                    <div className="text-slate-400">{emp.location}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{emp.experience_years}y</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {emp.primary_skills.length > 0 ? (
                        emp.primary_skills.slice(0, 3).map((s) => (
                          <span
                            key={s}
                            className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700"
                          >
                            {s}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-slate-400">None</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                      {emp.bench_status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        emp.readiness_status === "Ready"
                          ? "bg-emerald-50 text-emerald-700"
                          : emp.readiness_status === "Needs Training"
                            ? "bg-amber-50 text-amber-700"
                            : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {emp.readiness_status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{emp.attendance_status}</td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    {emp.task_progress.completed}/{emp.task_progress.total} ({emp.task_progress.avgProgress}%)
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{emp.allocation_status}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-sm text-slate-600">
        <span>
          Showing {filtered.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}–
          {Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length}
        </span>
        <div className="flex items-center gap-2">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded border border-slate-200 p-1.5 disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span>
            Page {page} of {totalPages}
          </span>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded border border-slate-200 p-1.5 disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Employee Details Popup Modal */}
      {selectedEmpId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {detailData
                    ? `${detailData.employee.first_name ?? ""} ${detailData.employee.last_name ?? ""}`.trim()
                    : "Employee Details"}
                </h2>
                {detailData && (
                  <p className="text-xs text-slate-500">
                    {detailData.employee.employee_id || "—"} ·{" "}
                    {detailData.employee.designation || "—"} ·{" "}
                    {detailData.employee.department || "—"}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedEmpId(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {detailLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading employee details...
              </div>
            ) : detailError || !detailData ? (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                {detailError || "Unable to load employee details."}
              </div>
            ) : (
              (() => {
                const currentAssign =
                  detailData.assignments.find((a) => a.is_current) ||
                  detailData.assignments[0];
                const start =
                  currentAssign?.start_date ||
                  detailData.employee.joining_date ||
                  new Date().toISOString().slice(0, 10);
                const benchDays = Math.max(
                  0,
                  Math.floor((nowMs - new Date(start).getTime()) / 86400000)
                );
                const presentDays = detailData.attendanceHistory.filter((a) =>
                  String(a.status || "").toLowerCase().includes("present")
                ).length;
                const absentDays = detailData.attendanceHistory.filter((a) =>
                  String(a.status || "").toLowerCase().includes("absent")
                ).length;
                const leaveDays = detailData.leaveHistory
                  .filter((l) => String(l.status || "").toLowerCase() === "approved")
                  .reduce((sum, l) => sum + (Number(l.total_days) || 0), 0);

                return (
                  <div className="mt-4 space-y-5 text-sm">
                    {/* Personal & Bench Duration */}
                    <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-xs sm:grid-cols-3">
                      <div>
                        <div className="text-slate-400">Email</div>
                        <div className="font-medium text-slate-800">
                          {detailData.employee.email || "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Location</div>
                        <div className="font-medium text-slate-800">
                          {detailData.employee.location || "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Bench Duration</div>
                        <div className="font-bold text-indigo-600">
                          {benchDays} days (since {start})
                        </div>
                      </div>
                    </div>

                    {/* Attendance Summary */}
                    <div className="grid grid-cols-3 gap-3">
                      <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-3 text-center">
                        <div className="text-xl font-bold text-emerald-700">{presentDays}</div>
                        <div className="text-xs text-emerald-700">Present Days</div>
                      </div>
                      <div className="rounded-xl border border-rose-100 bg-rose-50/60 p-3 text-center">
                        <div className="text-xl font-bold text-rose-700">{absentDays}</div>
                        <div className="text-xs text-rose-700">Absent Days</div>
                      </div>
                      <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-center">
                        <div className="text-xl font-bold text-blue-700">{leaveDays}</div>
                        <div className="text-xs text-blue-700">Approved Leave Days</div>
                      </div>
                    </div>

                    {/* Skills Learned */}
                    <div>
                      <h3 className="mb-2 text-xs font-semibold uppercase text-slate-500">
                        Skills Learned ({detailData.skills.length})
                      </h3>
                      {detailData.skills.length === 0 ? (
                        <p className="text-xs text-slate-400">No skills recorded yet.</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {detailData.skills.map((s) => (
                            <span
                              key={s.id}
                              className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700"
                            >
                              {s.skill_name} · {s.proficiency_level} ({s.experience_years}y)
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Tasks */}
                    <div>
                      <h3 className="mb-2 text-xs font-semibold uppercase text-slate-500">
                        Assigned Tasks ({detailData.tasks.length})
                      </h3>
                      {detailData.tasks.length === 0 ? (
                        <p className="text-xs text-slate-400">No tasks assigned.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {detailData.tasks.slice(0, 5).map((t) => (
                            <div
                              key={t.id}
                              className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs"
                            >
                              <span className="font-medium text-slate-800">{t.title}</span>
                              <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                                {t.status} ({t.progress_pct}%)
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex justify-end border-t border-slate-100 pt-3">
                      <Link
                        href={`/bench-workspace/employees/${selectedEmpId}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
                      >
                        Open Full Profile <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        </div>
      )}
    </div>
  );
}
