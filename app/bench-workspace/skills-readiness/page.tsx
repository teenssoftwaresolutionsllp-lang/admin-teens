"use client";

import { useEffect, useState } from "react";
import {
  Award,
  CheckCircle2,
  Clock,
  AlertTriangle,
  PlusCircle,
  ShieldCheck,
  Search,
  Loader2,
} from "lucide-react";

type EmpOption = {
  id: string;
  name: string;
  employee_id: string | null;
  readiness_status: string;
  skills?: string[];
};

type SkillRow = {
  id: string;
  employee_id: string;
  employee_name: string;
  skill_name: string;
  is_primary: boolean;
  proficiency_level: string;
  experience_years: number;
  certification: string | null;
  supporting_evidence?: string | null;
  readiness_status?: string;
};

export default function SkillsReadinessPage() {
  const [employees, setEmployees] = useState<EmpOption[]>([]);
  const [skills, setSkills] = useState<SkillRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"readiness" | "skills">("readiness");
  const [search, setSearch] = useState("");

  const [empId, setEmpId] = useState("");
  const [skillName, setSkillName] = useState("");
  const [proficiency, setProficiency] = useState("Intermediate");
  const [expYears, setExpYears] = useState("1");
  const [certification, setCertification] = useState("");
  const [skillEvidence, setSkillEvidence] = useState("");
  const [skillComments, setSkillComments] = useState("");
  const [isPrimary, setIsPrimary] = useState(true);

  const [rEmpId, setREmpId] = useState("");
  const [readiness, setReadiness] = useState("Ready");
  const [expectedAvailabilityDate, setExpectedAvailabilityDate] = useState("");
  const [targetSkills, setTargetSkills] = useState("");
  const [nextReviewDate, setNextReviewDate] = useState("");
  const [comments, setComments] = useState("");
  const [trainingPlan, setTrainingPlan] = useState("");
  const [statusMsg, setStatusMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [savingSkill, setSavingSkill] = useState(false);
  const [savingReadiness, setSavingReadiness] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/bench-manager/skills-readiness");
      const json = await res.json();
      if (json.success) {
        setEmployees(json.employees || []);
        setSkills(json.skills || []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/bench-manager/skills-readiness")
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success) {
          setEmployees(json.employees || []);
          setSkills(json.skills || []);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSaveSkill(e: React.FormEvent) {
    e.preventDefault();
    if (savingSkill) return;
    setSavingSkill(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/bench-manager/skills-readiness", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upsert_skill",
          employeeId: empId,
          skillName,
          proficiencyLevel: proficiency,
          experienceYears: Number(expYears),
          certification: certification || null,
          supportingEvidence: skillEvidence || null,
          assessmentComments: skillComments || null,
          isPrimary,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setStatusMsg({ type: "err", text: json.message || "Failed to save skill." });
        return;
      }
      setStatusMsg({ type: "ok", text: `Skill "${skillName}" saved.` });
      setSkillName("");
      setCertification("");
      setSkillEvidence("");
      setSkillComments("");
      await load();
    } finally {
      setSavingSkill(false);
    }
  }

  async function handleSaveReadiness(e: React.FormEvent) {
    e.preventDefault();
    if (savingReadiness) return;
    setSavingReadiness(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/bench-manager/skills-readiness", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_readiness",
          employeeId: rEmpId,
          newReadiness: readiness,
          expectedAvailabilityDate: expectedAvailabilityDate || null,
          targetSkills: targetSkills || null,
          nextReviewDate: nextReviewDate || null,
          comments,
          trainingPlan,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setStatusMsg({ type: "err", text: json.message || "Failed to update readiness." });
        return;
      }
      setStatusMsg({ type: "ok", text: `Readiness updated to "${readiness}".` });
      setREmpId("");
      setExpectedAvailabilityDate("");
      setTargetSkills("");
      setNextReviewDate("");
      setComments("");
      setTrainingPlan("");
      await load();
    } finally {
      setSavingReadiness(false);
    }
  }

  const readyCount = employees.filter((e) => e.readiness_status === "Ready").length;
  const trainingCount = employees.filter((e) => e.readiness_status === "Needs Training").length;
  const evalCount = employees.filter((e) => e.readiness_status === "Under Evaluation").length;

  const q = search.trim().toLowerCase();
  const filteredEmployees = employees.filter(
    (e) =>
      !q ||
      e.name.toLowerCase().includes(q) ||
      (e.employee_id || "").toLowerCase().includes(q)
  );
  const filteredSkills = skills.filter(
    (s) =>
      !q ||
      s.employee_name.toLowerCase().includes(q) ||
      s.skill_name.toLowerCase().includes(q)
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Award className="h-6 w-6 text-indigo-600" />
            Skills & Readiness Management
          </h1>
          <p className="text-sm text-slate-500">
            Maintain evidence-based skill profiles, readiness assessments, and training plans.
          </p>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`rounded-xl border p-3.5 text-sm font-medium ${
            statusMsg.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Action Forms */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <form
          onSubmit={handleSaveSkill}
          className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm"
        >
          <div className="space-y-3.5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <PlusCircle className="h-4 w-4 text-indigo-600" />
              <h2 className="text-sm font-semibold text-slate-900">Add / Update Skill</h2>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Employee</label>
              <select
                required
                value={empId}
                onChange={(e) => setEmpId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:bg-white"
              >
                <option value="">Select Employee</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Skill Name</label>
              <input
                required
                placeholder="e.g. React, TypeScript, Python"
                value={skillName}
                onChange={(e) => setSkillName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:bg-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Proficiency</label>
                <select
                  value={proficiency}
                  onChange={(e) => setProficiency(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:bg-white"
                >
                  <option>Beginner</option>
                  <option>Intermediate</option>
                  <option>Advanced</option>
                  <option>Expert</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Experience (yrs)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={expYears}
                  onChange={(e) => setExpYears(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:bg-white"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Certification (optional)</label>
              <input
                placeholder="e.g. AWS Solutions Architect"
                value={certification}
                onChange={(e) => setCertification(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:bg-white"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Supporting Evidence (Assessment Link) <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  placeholder="URL or assessment link..."
                  value={skillEvidence}
                  onChange={(e) => setSkillEvidence(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:bg-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Assessment Comments (optional)</label>
                <input
                  placeholder="Skill evaluation notes..."
                  value={skillComments}
                  onChange={(e) => setSkillComments(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:bg-white"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={isPrimary}
                onChange={(e) => setIsPrimary(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              Mark as Primary Skill
            </label>
          </div>
          <button
            type="submit"
            disabled={savingSkill}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {savingSkill && <Loader2 className="h-4 w-4 animate-spin" />}
            {savingSkill ? "Saving Skill..." : "Save Skill"}
          </button>
        </form>

        <form
          onSubmit={handleSaveReadiness}
          className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm"
        >
          <div className="space-y-3.5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <h2 className="text-sm font-semibold text-slate-900">Update Skill Readiness</h2>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Employee</label>
                <select
                  required
                  value={rEmpId}
                  onChange={(e) => setREmpId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:bg-white"
                >
                  <option value="">Select Employee</option>
                  {employees
                    .filter((e) => e.readiness_status !== "Ready")
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} ({e.readiness_status})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">New Status</label>
                <select
                  value={readiness}
                  onChange={(e) => setReadiness(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:bg-white"
                >
                  <option value="Ready">Ready</option>
                  <option value="Needs Training">Needs Training</option>
                  <option value="Under Evaluation">Under Evaluation</option>
                </select>
              </div>
            </div>
            {readiness !== "Ready" && (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600">Expected Availability Date (optional)</label>
                    <input
                      type="date"
                      value={expectedAvailabilityDate}
                      onChange={(e) => setExpectedAvailabilityDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600">
                      Next Review Date {readiness === "Under Evaluation" ? <span className="text-rose-500">*</span> : "(optional)"}
                    </label>
                    <input
                      type="date"
                      required={readiness === "Under Evaluation"}
                      value={nextReviewDate}
                      onChange={(e) => setNextReviewDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:bg-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Target Skills <span className="text-rose-500">*</span>
                  </label>
                  <input
                    required
                    placeholder="e.g. TypeScript, Docker, System Design"
                    value={targetSkills}
                    onChange={(e) => setTargetSkills(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Training Plan (optional)</label>
                  <input
                    placeholder="e.g. Complete AWS Solutions Architect module"
                    value={trainingPlan}
                    onChange={(e) => setTrainingPlan(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:bg-white"
                  />
                </div>
              </>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Assessment Comments <span className="text-rose-500">*</span>
              </label>
              <textarea
                required
                rows={2}
                placeholder="Evidence-based assessment comments..."
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-2.5 text-sm outline-none focus:border-emerald-400 focus:bg-white"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={savingReadiness}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {savingReadiness && <Loader2 className="h-4 w-4 animate-spin" />}
            {savingReadiness ? "Recording Skill Readiness..." : "Record Skill Readiness"}
          </button>
        </form>
      </div>

      {/* Tabbed Data Table */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div className="flex gap-2">
            <button
              onClick={() => setActiveTab("readiness")}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === "readiness"
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              Skill Readiness Overview ({employees.length})
            </button>
            <button
              onClick={() => setActiveTab("skills")}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === "skills"
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              Skill Profiles ({skills.length})
            </button>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search employee or skill..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs outline-none focus:border-indigo-400"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          {activeTab === "readiness" ? (
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-slate-50/80 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Employee</th>
                  <th className="px-5 py-3">Employee ID</th>
                  <th className="px-5 py-3">Skills</th>
                  <th className="px-5 py-3">Skill Readiness Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={3} className="px-5 py-8 text-center text-slate-500">
                      Loading...
                    </td>
                  </tr>
                ) : filteredEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-5 py-8 text-center text-slate-500">
                      No bench employees found.
                    </td>
                  </tr>
                ) : (
                  filteredEmployees.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3 font-medium text-slate-900">{e.name}</td>
                      <td className="px-5 py-3 text-xs text-slate-500">{e.employee_id || "—"}</td>
                      <td className="px-5 py-3">
                        {e.skills && e.skills.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {e.skills.map((sk) => (
                              <span
                                key={sk}
                                className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700"
                              >
                                {sk}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">No skills recorded</span>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            e.readiness_status === "Ready"
                              ? "bg-emerald-50 text-emerald-700"
                              : e.readiness_status === "Needs Training"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {e.readiness_status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-slate-50/80 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Employee</th>
                  <th className="px-5 py-3">Skill</th>
                  <th className="px-5 py-3">Type</th>
                  <th className="px-5 py-3">Proficiency</th>
                  <th className="px-5 py-3">Experience</th>
                  <th className="px-5 py-3">Certification</th>
                  <th className="px-5 py-3">Evidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                      Loading skills...
                    </td>
                  </tr>
                ) : filteredSkills.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                      No skills recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredSkills.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3 font-medium text-slate-900">{s.employee_name}</td>
                      <td className="px-5 py-3">{s.skill_name}</td>
                      <td className="px-5 py-3 text-xs">
                        <span
                          className={`rounded px-2 py-0.5 font-medium ${
                            s.is_primary
                              ? "bg-indigo-50 text-indigo-700"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {s.is_primary ? "Primary" : "Secondary"}
                        </span>
                      </td>
                      <td className="px-5 py-3">{s.proficiency_level}</td>
                      <td className="px-5 py-3">{s.experience_years} yrs</td>
                      <td className="px-5 py-3 text-xs text-slate-600">
                        {s.certification || "—"}
                      </td>
                      <td className="px-5 py-3 text-xs">
                        {s.supporting_evidence ? (
                          <a
                            href={s.supporting_evidence}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-indigo-600 hover:underline"
                          >
                            View ↗
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
