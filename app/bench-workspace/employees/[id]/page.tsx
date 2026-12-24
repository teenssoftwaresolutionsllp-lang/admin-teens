"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, UserRound } from "lucide-react";

type ProfileData = {
  employee: {
    id: string;
    employee_id: string | null;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    designation: string | null;
    department: string | null;
    location: string | null;
    status: string | null;
    joining_date: string | null;
  };
  assignments: Array<{
    id: string;
    start_date: string;
    end_date: string | null;
    bench_status: string;
    readiness_status: string;
    allocation_pct: number;
    expected_availability_date: string | null;
    is_current: boolean;
  }>;
  skills: Array<{
    id: string;
    skill_name: string;
    is_primary: boolean;
    proficiency_level: string;
    experience_years: number;
    certification: string | null;
    last_assessment_date: string | null;
  }>;
  attendanceHistory: Array<{
    id: string;
    date: string;
    check_in: string | null;
    check_out: string | null;
    status: string | null;
    total_hours: number | null;
  }>;
  timesheetHistory: Array<{
    id: string;
    date: string;
    project_name: string | null;
    task_description: string | null;
    hours: number | null;
    status: string | null;
  }>;
  tasks: Array<{
    id: string;
    title: string;
    task_type: string;
    skill: string | null;
    status: string;
    progress_pct: number;
    due_date: string | null;
  }>;
  readinessHistory: Array<{
    id: string;
    new_readiness: string;
    comments: string | null;
    created_at: string;
  }>;
  leaveHistory: Array<{
    id: string;
    start_date: string;
    end_date: string;
    total_days: number;
    status: string;
  }>;
  proposalHistory: Array<{
    id: string;
    pm_decision: string;
    hr_approval_status: string;
    allocation_pct_proposed: number;
    created_at: string;
    resource_requests?: { project_name: string; required_role: string; status: string } | null;
  }>;
  allocationHistory: Array<{
    id: string;
    project_name: string;
    allocation_pct: number;
    start_date: string;
    end_date: string | null;
    status: string;
  }>;
  reviews: Array<{
    id: string;
    review_period: string;
    readiness_decision: string;
    feedback: string;
    created_at: string;
  }>;
};

export default function BenchEmployeeDetailPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.id) return;
    fetch(`/api/bench-manager/employees/${params.id}`)
      .then((res) => res.json())
      .then((json) => {
        if (!json.success) throw new Error(json.message || "Failed to load profile");
        setData(json);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [params?.id]);

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading employee profile...</div>;
  }

  if (error || !data) {
    return (
      <div className="p-6">
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error || "Employee not found"}
        </div>
      </div>
    );
  }

  const emp = data.employee;
  const fullName = `${emp.first_name ?? ""} ${emp.last_name ?? ""}`.trim() || "Employee";
  const currentAssignment = data.assignments.find((a) => a.is_current) || data.assignments[0];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/bench-workspace/employees"
            className="rounded-lg border border-slate-200 p-2 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
              <UserRound className="h-6 w-6 text-indigo-600" />
              {fullName}
            </h1>
            <p className="text-sm text-slate-500">
              {emp.employee_id || "—"} · {emp.designation || "—"} · {emp.department || "—"} ·{" "}
              {emp.location || "—"}
            </p>
          </div>
        </div>
        {currentAssignment && (
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              {currentAssignment.bench_status}
            </span>
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              {currentAssignment.readiness_status}
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Skills & Certifications */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-base font-semibold text-slate-900">Skills & Proficiency</h2>
          {data.skills.length === 0 ? (
            <p className="text-sm text-slate-500">No skills recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {data.skills.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-lg border border-slate-100 p-2.5 text-sm"
                >
                  <div>
                    <span className="font-medium text-slate-900">{s.skill_name}</span>
                    {s.is_primary && (
                      <span className="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-xs text-indigo-700">
                        Primary
                      </span>
                    )}
                    {s.certification && (
                      <div className="text-xs text-slate-500">Cert: {s.certification}</div>
                    )}
                  </div>
                  <div className="text-right text-xs text-slate-600">
                    <div className="font-medium">{s.proficiency_level}</div>
                    <div>{s.experience_years} yrs</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Technical Tasks & Training */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Assigned Technical Tasks & Training
          </h2>
          {data.tasks.length === 0 ? (
            <p className="text-sm text-slate-500">No tasks assigned.</p>
          ) : (
            <div className="space-y-2">
              {data.tasks.slice(0, 8).map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between rounded-lg border border-slate-100 p-2.5 text-sm"
                >
                  <div>
                    <div className="font-medium text-slate-900">{t.title}</div>
                    <div className="text-xs text-slate-500">
                      {t.task_type} {t.skill ? `· ${t.skill}` : ""}
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                      {t.status} ({t.progress_pct}%)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Attendance History */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-base font-semibold text-slate-900">Recent Attendance</h2>
          {data.attendanceHistory.length === 0 ? (
            <p className="text-sm text-slate-500">No attendance logs.</p>
          ) : (
            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b text-slate-500">
                  <tr>
                    <th className="py-2">Date</th>
                    <th className="py-2">Status</th>
                    <th className="py-2">Hours</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.attendanceHistory.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2">{a.date}</td>
                      <td className="py-2">{a.status || "-"}</td>
                      <td className="py-2">{a.total_hours ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Timesheet History */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-base font-semibold text-slate-900">Recent Timesheets</h2>
          {data.timesheetHistory.length === 0 ? (
            <p className="text-sm text-slate-500">No timesheet entries.</p>
          ) : (
            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b text-slate-500">
                  <tr>
                    <th className="py-2">Date</th>
                    <th className="py-2">Project</th>
                    <th className="py-2">Hours</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.timesheetHistory.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2">{t.date}</td>
                      <td className="py-2">{t.project_name || "-"}</td>
                      <td className="py-2">{t.hours ?? "-"}</td>
                      <td className="py-2">{t.status || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Readiness & Reviews */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Readiness & Performance Reviews
          </h2>
          {data.reviews.length === 0 && data.readinessHistory.length === 0 ? (
            <p className="text-sm text-slate-500">No readiness or performance reviews yet.</p>
          ) : (
            <div className="space-y-2 text-sm">
              {data.reviews.map((r) => (
                <div key={r.id} className="rounded-lg border border-slate-100 p-2.5">
                  <div className="flex justify-between font-medium">
                    <span>{r.review_period}</span>
                    <span className="text-indigo-700">{r.readiness_decision}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{r.feedback}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Proposals, Allocations & Leave History */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Proposals, Allocations & Leave History
          </h2>
          <div className="space-y-3 text-xs">
            <div>
              <div className="font-semibold text-slate-700">Project Proposals</div>
              {data.proposalHistory.length === 0 ? (
                <p className="text-slate-400">None</p>
              ) : (
                data.proposalHistory.map((p) => (
                  <div key={p.id} className="mt-1 flex justify-between border-b pb-1">
                    <span>{p.resource_requests?.project_name || "Project"}</span>
                    <span>
                      PM: {p.pm_decision} · HR: {p.hr_approval_status}
                    </span>
                  </div>
                ))
              )}
            </div>
            <div>
              <div className="font-semibold text-slate-700">Allocations</div>
              {data.allocationHistory.length === 0 ? (
                <p className="text-slate-400">None</p>
              ) : (
                data.allocationHistory.map((a) => (
                  <div key={a.id} className="mt-1 flex justify-between border-b pb-1">
                    <span>{a.project_name}</span>
                    <span>
                      {a.allocation_pct}% ({a.start_date})
                    </span>
                  </div>
                ))
              )}
            </div>
            <div>
              <div className="font-semibold text-slate-700">Leave History</div>
              {data.leaveHistory.length === 0 ? (
                <p className="text-slate-400">None</p>
              ) : (
                data.leaveHistory.slice(0, 5).map((l) => (
                  <div key={l.id} className="mt-1 flex justify-between border-b pb-1">
                    <span>
                      {l.start_date} to {l.end_date} ({l.total_days}d)
                    </span>
                    <span>{l.status}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
