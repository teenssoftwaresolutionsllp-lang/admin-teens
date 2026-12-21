"use client";

import { useCallback, useEffect, useState } from "react";
import { Briefcase, Calendar, Plus, Users } from "lucide-react";

interface Department {
  id: string;
  name: string;
}

interface Requisition {
  id: string;
  title: string;
  department_id: string;
  openings_count: number;
  employment_type: string;
  status: string;
  department?: { id: string; name: string } | null;
}

interface Candidate {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  department_id: string;
  stage: string;
  department?: { id: string; name: string } | null;
  requisition?: { id: string; title: string } | null;
}

interface Interview {
  id: string;
  round_name: string;
  scheduled_at: string;
  status: string;
  candidate?: { id: string; full_name: string; email: string } | null;
}

interface Props {
  grantedPermissions: string[];
}

export default function RecruitmentWorkspaceClient({
  grantedPermissions,
}: Props) {
  const can = (module: string, action: string) =>
    grantedPermissions.includes(`${module}:${action}`);

  const [requisitions, setRequisitions] = useState<Requisition[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"requisitions" | "candidates" | "interviews">(
    can("recruitment.candidates", "view")
      ? "candidates"
      : can("recruitment.requisitions", "view")
        ? "requisitions"
        : "interviews"
  );

  // Quick create states
  const [reqTitle, setReqTitle] = useState("");
  const [reqDeptId, setReqDeptId] = useState("");
  const [reqOpenings, setReqOpenings] = useState(1);

  const [candName, setCandName] = useState("");
  const [candEmail, setCandEmail] = useState("");
  const [candDeptId, setCandDeptId] = useState("");
  const [candReqId, setCandReqId] = useState("");

  const fetchRecruitment = useCallback(async () => {
    const res = await fetch("/api/recruitment", { credentials: "include" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to load recruitment.");
    return data;
  }, []);

  const applyRecruitmentData = useCallback((data: Record<string, unknown>) => {
    setRequisitions((data.requisitions as Requisition[]) ?? []);
    setCandidates((data.candidates as Candidate[]) ?? []);
    setInterviews((data.interviews as Interview[]) ?? []);
    const depts = (data.departments as Department[]) ?? [];
    setDepartments(depts);
    if (depts.length > 0) {
      setReqDeptId((prev) => prev || depts[0].id);
      setCandDeptId((prev) => prev || depts[0].id);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const data = await fetchRecruitment();
      applyRecruitmentData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load recruitment.");
    } finally {
      setLoading(false);
    }
  }, [applyRecruitmentData, fetchRecruitment]);

  useEffect(() => {
    let active = true;
    fetchRecruitment()
      .then((data) => {
        if (active) applyRecruitmentData(data);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load recruitment.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyRecruitmentData, fetchRecruitment]);

  const createRequisition = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/recruitment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        entity: "requisition",
        title: reqTitle,
        department_id: reqDeptId,
        openings_count: reqOpenings,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to create requisition.");
      return;
    }
    setReqTitle("");
    await load();
  };

  const decideRequisition = async (id: string, decision: "approve" | "reject") => {
    setError("");
    const res = await fetch("/api/recruitment", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ entity: "requisition_decision", id, decision }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Decision failed.");
      return;
    }
    await load();
  };

  const createCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/recruitment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        entity: "candidate",
        full_name: candName,
        email: candEmail,
        department_id: candDeptId,
        requisition_id: candReqId || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to add candidate.");
      return;
    }
    setCandName("");
    setCandEmail("");
    await load();
  };

  const updateStage = async (id: string, stage: string) => {
    setError("");
    const res = await fetch("/api/recruitment", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ entity: "candidate_stage", id, stage }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to update stage.");
      return;
    }
    await load();
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">
          Recruitment HR Workspace
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Only actions and departments assigned to your Recruitment HR role are shown.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {can("recruitment.candidates", "view") && (
            <button
              type="button"
              onClick={() => setTab("candidates")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold ${
                tab === "candidates"
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-200 bg-white text-slate-700"
              }`}
            >
              <Users className="h-4 w-4" />
              Candidates ({candidates.length})
            </button>
          )}
          {can("recruitment.requisitions", "view") && (
            <button
              type="button"
              onClick={() => setTab("requisitions")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold ${
                tab === "requisitions"
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-200 bg-white text-slate-700"
              }`}
            >
              <Briefcase className="h-4 w-4" />
              Job Requisitions ({requisitions.length})
            </button>
          )}
          {can("recruitment.interviews", "view") && (
            <button
              type="button"
              onClick={() => setTab("interviews")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold ${
                tab === "interviews"
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-200 bg-white text-slate-700"
              }`}
            >
              <Calendar className="h-4 w-4" />
              Interviews ({interviews.length})
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading recruitment workspace...
        </div>
      ) : (
        <>
          {tab === "requisitions" && can("recruitment.requisitions", "view") && (
            <div className="space-y-4">
              {can("recruitment.requisitions", "create") && (
                <form
                  onSubmit={createRequisition}
                  className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-4"
                >
                  <input
                    required
                    placeholder="Job title (e.g. Senior Backend Engineer)"
                    value={reqTitle}
                    onChange={(e) => setReqTitle(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <select
                    required
                    value={reqDeptId}
                    onChange={(e) => setReqDeptId(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={reqOpenings}
                    onChange={(e) => setReqOpenings(Number(e.target.value))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                  >
                    <Plus className="h-4 w-4" />
                    Create Requisition
                  </button>
                </form>
              )}

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                {requisitions.length === 0 ? (
                  <p className="text-sm text-slate-500">No requisitions in your scope.</p>
                ) : (
                  requisitions.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-4"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">{r.title}</p>
                        <p className="text-xs text-slate-500">
                          {r.department?.name ?? "Department"} • {r.openings_count} opening(s) • Status: {r.status}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        {r.status === "pending_approval" &&
                          can("recruitment.requisitions", "approve") && (
                            <button
                              type="button"
                              onClick={() => decideRequisition(r.id, "approve")}
                              className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-semibold text-white"
                            >
                              Approve
                            </button>
                          )}
                        {r.status === "pending_approval" &&
                          can("recruitment.requisitions", "reject") && (
                            <button
                              type="button"
                              onClick={() => decideRequisition(r.id, "reject")}
                              className="rounded-md bg-red-600 px-3 py-1 text-xs font-semibold text-white"
                            >
                              Reject
                            </button>
                          )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "candidates" && can("recruitment.candidates", "view") && (
            <div className="space-y-4">
              {can("recruitment.candidates", "create") && (
                <form
                  onSubmit={createCandidate}
                  className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-5"
                >
                  <input
                    required
                    placeholder="Candidate Full Name"
                    value={candName}
                    onChange={(e) => setCandName(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    required
                    type="email"
                    placeholder="Candidate Email"
                    value={candEmail}
                    onChange={(e) => setCandEmail(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <select
                    required
                    value={candDeptId}
                    onChange={(e) => setCandDeptId(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={candReqId}
                    onChange={(e) => setCandReqId(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Optional Requisition</option>
                    {requisitions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                  >
                    <Plus className="h-4 w-4" />
                    Add Candidate
                  </button>
                </form>
              )}

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                {candidates.length === 0 ? (
                  <p className="text-sm text-slate-500">No candidates in your scope.</p>
                ) : (
                  candidates.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-4"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">{c.full_name}</p>
                        <p className="text-xs text-slate-500">
                          {c.email} • {c.department?.name ?? "Department"} • Stage: {c.stage}
                        </p>
                      </div>
                      {can("recruitment.candidates", "edit") && (
                        <select
                          value={c.stage}
                          onChange={(e) => updateStage(c.id, e.target.value)}
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium"
                        >
                          <option value="applied">Applied</option>
                          <option value="screening">Screening</option>
                          <option value="shortlisted">Shortlisted</option>
                          <option value="interview">Interview</option>
                          <option value="selected">Selected</option>
                          <option value="offer_released">Offer Released</option>
                          <option value="rejected">Rejected</option>
                        </select>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "interviews" && can("recruitment.interviews", "view") && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
              {interviews.length === 0 ? (
                <p className="text-sm text-slate-500">No interviews scheduled in your scope.</p>
              ) : (
                interviews.map((i) => (
                  <div
                    key={i.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-4"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {i.candidate?.full_name ?? "Candidate"} — {i.round_name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {new Date(i.scheduled_at).toLocaleString("en-IN")} • Status: {i.status}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
