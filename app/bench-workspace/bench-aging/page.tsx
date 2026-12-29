"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Clock, Download, Search } from "lucide-react";

type AgingRow = {
  id: string;
  employee_id: string | null;
  name: string;
  department: string;
  designation: string;
  skills: string[];
  bench_status: string;
  readiness_status: string;
  allocation_pct: number;
  bench_start_date: string;
  aging_days: number;
  aging_bucket: string;
};

type Summary = {
  totalBench: number;
  avgDuration: number;
  longestServing: { name: string; days: number } | null;
  buckets: Record<string, number>;
};

export default function BenchAgingPage() {
  const [rows, setRows] = useState<AgingRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [bucket, setBucket] = useState("all");
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/bench-manager/bench-aging")
      .then((res) => res.json())
      .then((json) => {
        if (json.success) {
          setRows(json.rows || []);
          setSummary(json.summary || null);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (bucket !== "all" && r.aging_bucket !== bucket) return false;
      if (
        q &&
        !r.name.toLowerCase().includes(q) &&
        !(r.employee_id || "").toLowerCase().includes(q) &&
        !r.skills.join(" ").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [rows, search, bucket]);

  function exportCsv() {
    const headers = ["Employee ID", "Name", "Department", "Bench Start", "Aging Days", "Bucket", "Status", "Readiness"];
    const csv = [
      headers.join(","),
      ...filtered.map((r) =>
        [r.employee_id || "", r.name, r.department, r.bench_start_date, r.aging_days, r.aging_bucket, r.bench_status, r.readiness_status]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(",")
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "bench-aging-report.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Clock className="h-6 w-6 text-indigo-600" />
            Bench Aging Management
          </h1>
          <p className="text-sm text-slate-500">
            Track bench duration thresholds, aging buckets, and employees requiring attention.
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

      {summary && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Available Bench</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">{summary.totalBench}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Avg Duration</div>
            <div className="mt-1 text-2xl font-bold text-indigo-600">{summary.avgDuration}d</div>
          </div>
          {Object.entries(summary.buckets).map(([label, count]) => (
            <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">{label}</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{count}</div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            placeholder="Search employee or skill..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={bucket}
          onChange={(e) => setBucket(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        >
          <option value="all">All Aging Buckets</option>
          <option value="0-15 days">0-15 days</option>
          <option value="16-30 days">16-30 days</option>
          <option value="31-60 days">31-60 days</option>
          <option value="61-90 days">61-90 days</option>
          <option value="90+ days">90+ days</option>
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Department</th>
              <th className="px-4 py-3">Bench Start</th>
              <th className="px-4 py-3">Aging</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Readiness</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                  Loading bench aging...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                  No records found.
                </td>
              </tr>
            ) : (
              filtered.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-indigo-600">
                    <Link href={`/bench-workspace/employees/${r.id}`} className="hover:underline">
                      {r.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{r.department}</td>
                  <td className="px-4 py-3 text-xs">{r.bench_start_date}</td>
                  <td className="px-4 py-3 font-semibold">
                    {r.aging_days}d <span className="text-xs font-normal text-slate-400">({r.aging_bucket})</span>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <select
                      disabled={updatingStatusId === r.id}
                      value={r.bench_status}
                      onChange={async (e) => {
                        const nextStatus = e.target.value;
                        const prevStatus = r.bench_status;
                        setUpdatingStatusId(r.id);
                        setRows((prev) =>
                          prev.map((row) =>
                            row.id === r.id ? { ...row, bench_status: nextStatus } : row
                          )
                        );
                        try {
                          const res = await fetch("/api/bench-manager/employees", {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              employeeId: r.id,
                              benchStatus: nextStatus,
                            }),
                          });
                          const json = await res.json();
                          if (!json.success) {
                            setRows((prev) =>
                              prev.map((row) =>
                                row.id === r.id ? { ...row, bench_status: prevStatus } : row
                              )
                            );
                          }
                        } finally {
                          setUpdatingStatusId(null);
                        }
                      }}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 outline-none focus:border-indigo-400 disabled:opacity-50"
                    >
                      <option value="Available">Available</option>
                      <option value="Training">Training</option>
                      <option value="Under Evaluation">Under Evaluation</option>
                      <option value="Proposed">Proposed</option>
                      <option value="On Leave">On Leave</option>
                      {r.bench_status === "Allocated" && (
                        <option value="Allocated">Allocated</option>
                      )}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-xs">{r.readiness_status}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
