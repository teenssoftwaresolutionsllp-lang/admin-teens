"use client";

import { useEffect, useState } from "react";
import { Briefcase, UserPlus } from "lucide-react";

type Nomination = {
  id: string;
  employee_id: string;
  employee_name: string;
  readiness_snapshot: string;
  allocation_pct_proposed: number;
  pm_decision: string;
  hr_approval_status: string;
  bench_manager_comments: string | null;
};

type ResourceRequest = {
  id: string;
  project_name: string;
  required_role: string;
  required_skills: string[];
  required_experience_years: number;
  resource_count: number;
  location: string | null;
  expected_start_date: string | null;
  priority: string;
  status: string;
  nominations: Nomination[];
};

type Candidate = {
  id: string;
  employee_id: string | null;
  name: string;
  designation: string;
  bench_status: string;
  readiness_status: string;
  allocation_pct: number;
};

export default function ResourceRequestsPage() {
  const [requests, setRequests] = useState<ResourceRequest[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedReq, setSelectedReq] = useState<string>("");
  const [selectedEmp, setSelectedEmp] = useState<string>("");
  const [comments, setComments] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/bench-manager/resource-requests");
      const json = await res.json();
      if (json.success) {
        setRequests(json.requests || []);
        setCandidates(json.eligibleCandidates || []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/bench-manager/resource-requests")
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success) {
          setRequests(json.requests || []);
          setCandidates(json.eligibleCandidates || []);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleNominate(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const res = await fetch("/api/bench-manager/resource-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId: selectedReq,
        employeeId: selectedEmp,
        allocationPctProposed: 100,
        comments,
      }),
    });
    const json = await res.json();
    if (!json.success) {
      setMessage(json.message || "Nomination failed");
      return;
    }
    setMessage("Candidate nominated for Project Manager review.");
    setSelectedReq("");
    setSelectedEmp("");
    setComments("");
    load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <Briefcase className="h-6 w-6 text-indigo-600" />
          Resource Requests & Project Staffing
        </h1>
        <p className="text-sm text-slate-500">
          Review Project Manager staffing requests and nominate eligible bench candidates.
        </p>
      </div>

      {message && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-800">
          {message}
        </div>
      )}

      {/* Nominate Candidate Form */}
      <form
        onSubmit={handleNominate}
        className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-4"
      >
        <select
          required
          value={selectedReq}
          onChange={(e) => setSelectedReq(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="">Select Resource Request</option>
          {requests.map((r) => (
            <option key={r.id} value={r.id}>
              {r.project_name} — {r.required_role} ({r.status})
            </option>
          ))}
        </select>
        <select
          required
          value={selectedEmp}
          onChange={(e) => setSelectedEmp(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="">Select Eligible Candidate</option>
          {candidates
            .filter(
              (c) =>
                c.allocation_pct < 100 &&
                c.bench_status === "Available" &&
                c.readiness_status === "Ready"
            )
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.bench_status} · {c.readiness_status} · {100 - c.allocation_pct}% free)
              </option>
            ))}
        </select>
        <input
          placeholder="Bench Manager comments..."
          value={comments}
          onChange={(e) => setComments(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          <UserPlus className="h-4 w-4" />
          Nominate
        </button>
      </form>

      {/* Requests List */}
      <div className="space-y-4">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading resource requests...
          </div>
        ) : requests.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            No resource requests found.
          </div>
        ) : (
          requests.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    {r.project_name} · {r.required_role}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Skills: {r.required_skills?.join(", ") || "—"} · Exp:{" "}
                    {r.required_experience_years}y · Count: {r.resource_count} · Start:{" "}
                    {r.expected_start_date || "TBD"}
                  </p>
                </div>
                <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
                  {r.status}
                </span>
              </div>

              {r.nominations.length > 0 && (
                <div className="border-t pt-3">
                  <div className="mb-2 text-xs font-semibold uppercase text-slate-500">
                    Nominated Candidates ({r.nominations.length})
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {r.nominations.map((n) => (
                      <div
                        key={n.id}
                        className="flex flex-wrap items-center justify-between rounded bg-slate-50 px-3 py-2"
                      >
                        <span className="font-medium text-slate-800">
                          {n.employee_name} ({n.readiness_snapshot})
                        </span>
                        <span className="text-slate-600">
                          PM: <strong>{n.pm_decision}</strong> · HR:{" "}
                          <strong>{n.hr_approval_status}</strong>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
