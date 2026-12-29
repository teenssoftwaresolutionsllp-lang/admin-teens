"use client";

import { useCallback, useEffect, useState } from "react";
import { Briefcase, RefreshCw, UserPlus } from "lucide-react";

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
  project_id: string | null;
  project_name: string;
  required_role: string;
  required_skills: string[];
  required_experience_years: number;
  resource_count: number;
  location: string | null;
  expected_start_date: string | null;
  additional_requirements: string | null;
  priority: string;
  status: string;
  nominations: Nomination[];
};

function getRequestDetails(additionalRequirements: string | null) {
  const lines = (additionalRequirements || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const readDetail = (prefix: string) =>
    lines
      .find((line) => line.startsWith(prefix))
      ?.slice(prefix.length)
      .replace(/\.$/, "")
      .trim() || "";
  const metadataPrefixes = [
    "Project type:",
    "Requested experience range:",
    "Requested timeframe:",
  ];

  return {
    projectType: readDetail("Project type:"),
    experienceRange: readDetail("Requested experience range:"),
    timeframe: readDetail("Requested timeframe:"),
    notes: lines
      .filter(
        (line) =>
          !metadataPrefixes.some((prefix) => line.startsWith(prefix))
      )
      .join("\n"),
  };
}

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
  const [loadError, setLoadError] = useState("");
  const [selectedReq, setSelectedReq] = useState<string>("");
  const [selectedEmp, setSelectedEmp] = useState<string>("");
  const [comments, setComments] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setLoadError("");
    try {
      const res = await fetch("/api/bench-manager/resource-requests", {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Failed to load resource requests.");
      }

      setRequests(json.requests || []);
      setCandidates(json.eligibleCandidates || []);
    } catch (error) {
      console.error("Resource request loading failed:", error);
      setLoadError(
        error instanceof Error
          ? error.message
          : "Failed to load resource requests."
      );
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void load(false);
      }
    }, 30 * 1000);

    return () => window.clearInterval(intervalId);
  }, [load]);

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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RefreshCw
            className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
          />
          Refresh requests
        </button>
      </div>

      {message && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-800">
          {message}
        </div>
      )}

      {loadError && requests.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"
        >
          Could not refresh resource requests: {loadError}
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
        ) : loadError && requests.length === 0 ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700"
          >
            {loadError}
          </div>
        ) : requests.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            No resource requests found.
          </div>
        ) : (
          requests.map((r) => {
            const details = getRequestDetails(r.additional_requirements);

            return (
              <div
                key={r.id}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-900">
                    {r.project_name} · {r.required_role}
                  </h2>
                  <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
                    {r.status}
                  </span>
                </div>

                <dl className="grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <dt className="text-xs font-medium text-slate-500">
                      Project type
                    </dt>
                    <dd className="mt-1 font-semibold text-slate-800">
                      {details.projectType ||
                        (r.project_id
                          ? "Existing project"
                          : "New / unspecified")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">
                      IT job role
                    </dt>
                    <dd className="mt-1 font-semibold text-slate-800">
                      {r.required_role}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">
                      Technology / skills
                    </dt>
                    <dd className="mt-1 font-semibold text-slate-800">
                      {r.required_skills?.join(", ") || "Not specified"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">
                      Experience range
                    </dt>
                    <dd className="mt-1 font-semibold text-slate-800">
                      {details.experienceRange ||
                        `${r.required_experience_years} years minimum`}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">
                      Number of resources
                    </dt>
                    <dd className="mt-1 font-semibold text-slate-800">
                      {r.resource_count}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">
                      Requested timeframe
                    </dt>
                    <dd className="mt-1 font-semibold text-slate-800">
                      {details.timeframe || "Not specified"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">
                      Expected start date
                    </dt>
                    <dd className="mt-1 font-semibold text-slate-800">
                      {r.expected_start_date || "Not specified"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">
                      Priority
                    </dt>
                    <dd className="mt-1 font-semibold text-slate-800">
                      {r.priority || "Medium"}
                    </dd>
                  </div>
                </dl>

                {details.notes && (
                  <div className="rounded-lg border border-slate-200 px-4 py-3">
                    <h3 className="text-xs font-semibold text-slate-600">
                      Additional requirements
                    </h3>
                    <p className="mt-1 whitespace-pre-line text-sm text-slate-700">
                      {details.notes}
                    </p>
                  </div>
                )}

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
            );
          })
        )}
      </div>
    </div>
  );
}
