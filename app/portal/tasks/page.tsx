"use client";

import { useEffect, useState } from "react";
import { ListTodo, Send, Loader2 } from "lucide-react";

type TaskRow = {
  id: string;
  title: string;
  task_type: string;
  skill: string | null;
  description: string | null;
  priority: string;
  due_date: string | null;
  status: string;
  progress_pct: number;
  evidence_url: string | null;
  evidence_notes: string | null;
  blocker_notes: string | null;
  reviewer_feedback: string | null;
};

export default function EmployeeBenchTasksPage() {
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Record<string, { status: string; progressPct: number; evidenceUrl: string; notes: string }>>({});
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/employees/bench-tasks");
      const json = await res.json();
      if (json.success) {
        const list: TaskRow[] = json.tasks || [];
        setTasks(list);
        const init: typeof editing = {};
        for (const t of list) {
          init[t.id] = {
            status: t.status,
            progressPct: t.progress_pct,
            evidenceUrl: t.evidence_url || "",
            notes: t.status === "Blocked" ? t.blocker_notes || "" : t.evidence_notes || "",
          };
        }
        setEditing(init);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/employees/bench-tasks")
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success) {
          const list: TaskRow[] = json.tasks || [];
          setTasks(list);
          const init: typeof editing = {};
          for (const t of list) {
            init[t.id] = {
              status: t.status,
              progressPct: t.progress_pct,
              evidenceUrl: t.evidence_url || "",
              notes:
                t.status === "Blocked"
                  ? t.blocker_notes || ""
                  : t.evidence_notes || "",
            };
          }
          setEditing(init);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSave(taskId: string) {
    const form = editing[taskId];
    if (!form) return;
    setSavingId(taskId);
    setMessage(null);
    try {
      const res = await fetch("/api/employees/bench-tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskId,
          status: form.status,
          progressPct: form.progressPct,
          evidenceUrl: form.evidenceUrl,
          evidenceNotes: form.status !== "Blocked" ? form.notes : undefined,
          blockerNotes: form.status === "Blocked" ? form.notes : undefined,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.message || "Update failed");
      setMessage("Task updated successfully.");
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to update task.");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <ListTodo className="h-6 w-6 text-indigo-600" />
          My Technical Tasks & Training
        </h1>
        <p className="text-sm text-slate-500">
          Update progress, report blockers, and submit work evidence for Bench Manager review.
        </p>
      </div>

      {message && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-800">
          {message}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading your tasks...
        </div>
      ) : tasks.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No technical tasks assigned yet.
        </div>
      ) : (
        <div className="space-y-4">
          {tasks.map((t) => {
            const form = editing[t.id] || {
              status: t.status,
              progressPct: t.progress_pct,
              evidenceUrl: t.evidence_url || "",
              notes: "",
            };
            const locked = ["Completed", "Cancelled"].includes(t.status);
            return (
              <div
                key={t.id}
                className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">{t.title}</h2>
                    <p className="text-xs text-slate-500">
                      {t.task_type} {t.skill ? `· ${t.skill}` : ""} · Priority: {t.priority} · Due:{" "}
                      {t.due_date || "—"}
                    </p>
                  </div>
                  <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
                    {t.status} ({t.progress_pct}%)
                  </span>
                </div>

                {t.description && <p className="text-sm text-slate-600">{t.description}</p>}

                {t.reviewer_feedback && (
                  <div className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">
                    <strong>Manager Feedback:</strong> {t.reviewer_feedback}
                  </div>
                )}

                {!locked && (
                  <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-500">
                        Status
                      </label>
                      <select
                        value={form.status}
                        onChange={(e) =>
                          setEditing((prev) => ({
                            ...prev,
                            [t.id]: { ...form, status: e.target.value },
                          }))
                        }
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                      >
                        <option value="Assigned">Assigned</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Submitted for Review">Submitted for Review</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-500">
                        Progress (%)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={form.progressPct}
                        onChange={(e) => {
                          const clamped = Math.max(
                            0,
                            Math.min(100, Number(e.target.value) || 0)
                          );
                          setEditing((prev) => ({
                            ...prev,
                            [t.id]: { ...form, progressPct: clamped },
                          }));
                        }}
                        placeholder="0 - 100"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-slate-500">
                        Evidence URL
                      </label>
                      <input
                        value={form.evidenceUrl}
                        onChange={(e) =>
                          setEditing((prev) => ({
                            ...prev,
                            [t.id]: { ...form, evidenceUrl: e.target.value },
                          }))
                        }
                        placeholder="Evidence URL (PR, Doc, Repo)..."
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                      />
                    </div>
                    <input
                      value={form.notes}
                      onChange={(e) =>
                        setEditing((prev) => ({
                          ...prev,
                          [t.id]: { ...form, notes: e.target.value },
                        }))
                      }
                      placeholder={
                        form.status === "Blocked"
                          ? "Describe the blocker..."
                          : "Work notes / summary..."
                      }
                      className="rounded-xl border border-slate-200 px-3 py-2 text-sm sm:col-span-3"
                    />
                    <button
                      type="button"
                      disabled={savingId === t.id}
                      onClick={() => handleSave(t.id)}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                    >
                      {savingId === t.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                      {savingId === t.id ? "Saving..." : "Update"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
