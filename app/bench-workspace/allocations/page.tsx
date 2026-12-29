"use client";

import { useEffect, useState } from "react";
import { Layers } from "lucide-react";

type CapacityRow = {
  id: string;
  name: string;
  employee_id: string | null;
  allocated_pct: number;
  available_pct: number;
};

type AllocationRow = {
  id: string;
  employee_id: string;
  employee_name: string;
  project_name: string;
  allocation_pct: number;
  start_date: string;
  end_date: string | null;
  status: string;
};

export default function BenchAllocationsPage() {
  const [capacity, setCapacity] = useState<CapacityRow[]>([]);
  const [allocations, setAllocations] = useState<AllocationRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/bench-manager/allocations")
      .then((res) => res.json())
      .then((json) => {
        if (json.success) {
          setCapacity(json.capacitySummary || []);
          setAllocations(json.allocations || []);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <Layers className="h-6 w-6 text-indigo-600" />
          Allocation & Capacity Management
        </h1>
        <p className="text-sm text-slate-500">
          View employee allocation capacity (100% − active allocations) and project allocation history.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b px-4 py-3 text-sm font-semibold text-slate-900">
          Employee Capacity Summary
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Allocated %</th>
                <th className="px-4 py-3">Available Capacity %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                    Loading capacity...
                  </td>
                </tr>
              ) : (
                capacity.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3 font-medium">{c.name}</td>
                    <td className="px-4 py-3">{c.allocated_pct}%</td>
                    <td className="px-4 py-3 font-semibold text-emerald-600">{c.available_pct}%</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b px-4 py-3 text-sm font-semibold text-slate-900">
          Allocation History ({allocations.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Project</th>
                <th className="px-4 py-3">Allocation %</th>
                <th className="px-4 py-3">Dates</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {allocations.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    No project allocations recorded yet.
                  </td>
                </tr>
              ) : (
                allocations.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-medium">{a.employee_name}</td>
                    <td className="px-4 py-3">{a.project_name}</td>
                    <td className="px-4 py-3">{a.allocation_pct}%</td>
                    <td className="px-4 py-3 text-xs">
                      {a.start_date} {a.end_date ? `to ${a.end_date}` : "(Ongoing)"}
                    </td>
                    <td className="px-4 py-3 text-xs">{a.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
