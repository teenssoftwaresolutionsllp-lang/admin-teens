"use client";

import { useEffect, useState } from "react";
import { ListTodo, Plus, Check, Undo2 } from "lucide-react";

type TaskRow = {
  id: string;
  employee_id: string;
  employee_name: string;
  title: string;
  task_type: string;
  skill: string | null;
  priority: string;
  due_date: string | null;
  status: string;
  progress_pct: number;
  evidence_url: string | null;
  evidence_notes: string | null;
  reviewer_feedback: string | null;
};

type EmpOption = { id: string; name: string; employee_id: string | null };

export default function BenchTasksPage() {
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [employees, setEmployees] = useState<EmpOption[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const [employeeId, setEmployeeId] = useState("");
  const [title, setTitle] = useState("");
  const [taskType, setTaskType] = useState("Technical Task");
  const [skill, setSkill] = useState("");
  const [priority, setPriority] = useState("Medium");
  const [dueDate, setDueDate] = useState("");
  const [description, setDescription] = useState("");
  const [formMsg, setFormMsg] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch(`/api/bench-manager/tasks?status=${statusFilter}`);
      const json = await res.json();
      if (json.success) {
        setTasks(json.tasks || []);
        setEmployees(json.employees || []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch(`/api/bench-manager/tasks?status=${statusFilter}`)
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success) {
          setTasks(json.tasks || []);
          setEmployees(json.employees || []);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [statusFilter]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormMsg(null);
    const res = await fetch("/api/bench-manager/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        employeeId,
        title,
        taskType,
        skill,
        priority,
        dueDate: dueDate || null,
        description,
      }),
    });
    const json = await res.json();
    if (!json.success) {
      setFormMsg(json.message || "Failed to assign task.");
      return;
    }
    setShowForm(false);
    setTitle("");
    setSkill("");
    setDescription("");
    load();
  }

  async function handleReview(taskId: string, status: "Completed" | "Rework") {
    const feedback =
      status === "Rework"
        ? window.prompt("Enter rework feedback:") || "Please revise"
        : "Approved by Bench Manager";
    await fetch("/api/bench-manager/tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskId, status, reviewerFeedback: feedback }),
    });
    load();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <ListTodo className="h-6 w-6 text-indigo-600" />
            Technical Tasks & Training
          </h1>
          <p className="text-sm text-slate-500">
            Assign technical tasks, learning activities, certifications, and review submissions.
          </p>
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          Assign Task
        </button>
      </div>

      {formMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {formMsg}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2"
        >
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Employee</label>
            <select
              required
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="">Select Bench Employee</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} ({emp.employee_id || "—"})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Task Title</label>
            <input
              required
              placeholder="Task Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Task Type</label>
            <select
              value={taskType}
              onChange={(e) => setTaskType(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option>Technical Task</option>
              <option>Learning Activity</option>
              <option>Training Program</option>
              <option>Certification</option>
              <option>Internal Project</option>
              <option>Technical Assessment</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Target Skill</label>
            <input
              placeholder="e.g. TypeScript, AWS"
              value={skill}
              onChange={(e) => setSkill(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Priority</label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option>Low</option>
              <option>Medium</option>
              <option>High</option>
              <option>Critical</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Due Date</label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-600">Description & Acceptance Criteria</label>
            <textarea
              placeholder="Description & acceptance criteria..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Create Task
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="flex items-center gap-2">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="Assigned">Assigned</option>
          <option value="In Progress">In Progress</option>
          <option value="Submitted for Review">Submitted for Review</option>
          <option value="Completed">Completed</option>
          <option value="Rework">Rework</option>
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Task</th>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Type / Skill</th>
              <th className="px-4 py-3">Priority</th>
              <th className="px-4 py-3">Due Date</th>
              <th className="px-4 py-3">Evidence</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                  Loading tasks...
                </td>
              </tr>
            ) : tasks.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                  No tasks found.
                </td>
              </tr>
            ) : (
              tasks.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-3 font-medium text-slate-900">{t.title}</td>
                  <td className="px-4 py-3">{t.employee_name}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {t.task_type} {t.skill ? `· ${t.skill}` : ""}
                  </td>
                  <td className="px-4 py-3 text-xs">{t.priority}</td>
                  <td className="px-4 py-3 text-xs">{t.due_date || "—"}</td>
                  <td className="px-4 py-3 text-xs">
                    {t.evidence_url ? (
                      <a
                        href={t.evidence_url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-indigo-600 hover:underline"
                      >
                        View Evidence ↗
                      </a>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                    {t.evidence_notes && (
                      <div className="mt-0.5 text-slate-500">{t.evidence_notes}</div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium">
                      {t.status} ({t.progress_pct}%)
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {t.status === "Submitted for Review" ? (
                      <div className="inline-flex gap-1.5">
                        <button
                          onClick={() => handleReview(t.id, "Completed")}
                          title="Approve Completion"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </button>
                        <button
                          onClick={() => handleReview(t.id, "Rework")}
                          title="Request Rework"
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-600"
                        >
                          <Undo2 className="h-3.5 w-3.5" />
                          Rework
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">
                        {t.status === "Completed" ? "Approved" : "Awaiting Submission"}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
