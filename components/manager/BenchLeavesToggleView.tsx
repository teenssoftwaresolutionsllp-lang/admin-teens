"use client";

import { useState } from "react";
import BenchManagerLeaveActions from "@/components/manager/BenchManagerLeaveActions";
import { Clock, History, Plane } from "lucide-react";

export type LeaveRow = {
  id: string;
  employee_id: string;
  employeeName: string;
  start_date: string;
  end_date: string;
  total_days: number;
  status: string;
  manager_reviewed_at: string | null;
};

export default function BenchLeavesToggleView({
  pendingLeaves,
  historyLeaves,
}: {
  pendingLeaves: LeaveRow[];
  historyLeaves: LeaveRow[];
}) {
  const [tab, setTab] = useState<"pending" | "history">("pending");
  const rows = tab === "pending" ? pendingLeaves : historyLeaves;

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Plane className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-semibold text-slate-900">
            Leave Requests & History
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab("pending")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === "pending"
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            Pending ({pendingLeaves.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === "history"
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            History ({historyLeaves.length})
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-slate-50/80 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-5 py-3">Employee</th>
              <th className="px-5 py-3">Dates</th>
              <th className="px-5 py-3">Days</th>
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3 text-right">
                {tab === "pending" ? "Actions" : "Decision"}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-6 text-center text-slate-500">
                  {tab === "pending"
                    ? "No pending leave requests."
                    : "No leave history yet."}
                </td>
              </tr>
            ) : (
              rows.map((l) => {
                const statusLower = String(l.status || "").toLowerCase();
                const isWaitingHr =
                  Boolean(l.manager_reviewed_at) && statusLower === "pending";
                return (
                  <tr key={l.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-medium text-slate-900">
                      {l.employeeName}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600">
                      {l.start_date} to {l.end_date}
                    </td>
                    <td className="px-5 py-3">{l.total_days}</td>
                    <td className="px-5 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          tab === "pending"
                            ? "bg-amber-50 text-amber-700"
                            : statusLower === "approved"
                              ? "bg-emerald-50 text-emerald-700"
                              : statusLower === "rejected"
                                ? "bg-rose-50 text-rose-700"
                                : "bg-blue-50 text-blue-700"
                        }`}
                      >
                        {isWaitingHr ? "Waiting for HR" : l.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right">
                      {tab === "pending" ? (
                        <BenchManagerLeaveActions leaveId={l.id} />
                      ) : (
                        <span
                          className={`text-xs font-medium ${
                            statusLower === "rejected"
                              ? "text-rose-600"
                              : "text-emerald-600"
                          }`}
                        >
                          {isWaitingHr
                            ? "Approved (Sent to HR)"
                            : statusLower === "approved"
                              ? "Approved"
                              : statusLower === "rejected"
                                ? "Rejected"
                                : statusLower === "expired"
                                  ? "Expired"
                                  : "Reviewed"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
