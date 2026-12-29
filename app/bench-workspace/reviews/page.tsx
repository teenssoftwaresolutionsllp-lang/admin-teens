"use client";

import { useEffect, useState } from "react";
import { ClipboardCheck, Loader2 } from "lucide-react";

type EmpOption = { id: string; name: string };
type ReviewRow = {
  id: string;
  employee_name: string;
  review_period: string;
  readiness_decision: string;
  feedback: string;
  development_actions: string | null;
  next_review_date: string | null;
  supporting_evidence?: string | null;
  created_at: string;
};

export default function BenchReviewsPage() {
  const [employees, setEmployees] = useState<EmpOption[]>([]);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [employeeId, setEmployeeId] = useState("");
  const [reviewPeriod, setReviewPeriod] = useState("");
  const [readinessDecision, setReadinessDecision] = useState("");
  const [benchStatus, setBenchStatus] = useState("Available");
  const [supportingEvidence, setSupportingEvidence] = useState("");
  const [taskCompletionNotes, setTaskCompletionNotes] = useState("");
  const [workQualityNotes, setWorkQualityNotes] = useState("");
  const [learningProgressNotes, setLearningProgressNotes] = useState("");
  const [feedback, setFeedback] = useState("");
  const [developmentActions, setDevelopmentActions] = useState("");
  const [nextReviewDate, setNextReviewDate] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/bench-manager/reviews");
      const json = await res.json();
      if (json.success) {
        setEmployees(json.employees || []);
        setReviews(json.reviews || []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/bench-manager/reviews")
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success) {
          setEmployees(json.employees || []);
          setReviews(json.reviews || []);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function clearError(field: string) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function validateForm() {
    const errs: Record<string, string> = {};
    const todayIst = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    if (!employeeId.trim()) errs.employeeId = "Employee is required.";
    if (!reviewPeriod.trim()) errs.reviewPeriod = "Review Period is required.";
    if (!readinessDecision) errs.readinessDecision = "Readiness Decision is required.";
    if (!supportingEvidence.trim()) errs.supportingEvidence = "Supporting Evidence is required.";
    if (!feedback.trim()) errs.feedback = "Performance Feedback is required.";

    if (readinessDecision === "Needs Training" || readinessDecision === "Under Evaluation") {
      if (!nextReviewDate) {
        errs.nextReviewDate = "Next Review Date is required.";
      } else if (nextReviewDate <= todayIst) {
        errs.nextReviewDate = "Next Review Date must be a future date.";
      }
    }

    if (readinessDecision === "Needs Training" && !developmentActions.trim()) {
      errs.developmentActions = "Development Actions are required for Needs Training.";
    }

    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitError(null);
    if (!validateForm()) return;

    setSubmitting(true);
    try {
      const res = await fetch("/api/bench-manager/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId: employeeId.trim(),
          reviewPeriod: reviewPeriod.trim(),
          readinessDecision,
          benchStatus,
          taskCompletionNotes: taskCompletionNotes.trim() || null,
          workQualityNotes: workQualityNotes.trim() || null,
          learningProgressNotes: learningProgressNotes.trim() || null,
          supportingEvidence: supportingEvidence.trim(),
          feedback: feedback.trim(),
          developmentActions: developmentActions.trim() || null,
          nextReviewDate: nextReviewDate || null,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setSubmitError(json.message || "Failed to submit review.");
        return;
      }
      setReviewPeriod("");
      setSupportingEvidence("");
      setTaskCompletionNotes("");
      setWorkQualityNotes("");
      setLearningProgressNotes("");
      setFeedback("");
      setDevelopmentActions("");
      setNextReviewDate("");
      setFieldErrors({});
      await load();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <ClipboardCheck className="h-6 w-6 text-indigo-600" />
          Performance & Readiness Reviews
        </h1>
        <p className="text-sm text-slate-500">
          Conduct evidence-based periodic reviews for bench employees.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2"
      >
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Employee <span className="text-rose-500">*</span>
          </label>
          <select
            value={employeeId}
            onChange={(e) => {
              setEmployeeId(e.target.value);
              clearError("employeeId");
            }}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          >
            <option value="">Select Employee</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
          {fieldErrors.employeeId && <p className="mt-1 text-xs text-rose-600">{fieldErrors.employeeId}</p>}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Review Period <span className="text-rose-500">*</span>
          </label>
          <input
            placeholder="e.g. Q4 2026 / Dec 2026"
            value={reviewPeriod}
            onChange={(e) => {
              setReviewPeriod(e.target.value);
              clearError("reviewPeriod");
            }}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          {fieldErrors.reviewPeriod && <p className="mt-1 text-xs text-rose-600">{fieldErrors.reviewPeriod}</p>}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Readiness Decision <span className="text-rose-500">*</span>
          </label>
          <select
            value={readinessDecision}
            onChange={(e) => {
              setReadinessDecision(e.target.value);
              clearError("readinessDecision");
              clearError("nextReviewDate");
              clearError("developmentActions");
            }}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          >
            <option value="">Select Readiness Decision...</option>
            <option value="Ready">Ready</option>
            <option value="Needs Training">Needs Training</option>
            <option value="Under Evaluation">Under Evaluation</option>
          </select>
          {fieldErrors.readinessDecision && <p className="mt-1 text-xs text-rose-600">{fieldErrors.readinessDecision}</p>}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Bench Status
          </label>
          <select
            value={benchStatus}
            onChange={(e) => setBenchStatus(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          >
            <option value="Available">Available</option>
            <option value="Training">Training</option>
            <option value="Under Evaluation">Under Evaluation</option>
            <option value="Proposed">Proposed</option>
            <option value="On Leave">On Leave</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Next Review Date{" "}
            {readinessDecision === "Needs Training" || readinessDecision === "Under Evaluation" ? (
              <span className="text-rose-500">*</span>
            ) : (
              "(optional)"
            )}
          </label>
          <input
            type="date"
            value={nextReviewDate}
            onChange={(e) => {
              setNextReviewDate(e.target.value);
              clearError("nextReviewDate");
            }}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          {fieldErrors.nextReviewDate && <p className="mt-1 text-xs text-rose-600">{fieldErrors.nextReviewDate}</p>}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">Task Completion Notes (optional)</label>
          <input
            placeholder="Timeliness & task completion..."
            value={taskCompletionNotes}
            onChange={(e) => setTaskCompletionNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">Work Quality Notes (optional)</label>
          <input
            placeholder="Code/work quality..."
            value={workQualityNotes}
            onChange={(e) => setWorkQualityNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-slate-600">Learning Progress Notes (optional)</label>
          <input
            placeholder="Skills & training progress..."
            value={learningProgressNotes}
            onChange={(e) => setLearningProgressNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Supporting Evidence <span className="text-rose-500">*</span>
          </label>
          <input
            placeholder="URL, assessment, or notes..."
            value={supportingEvidence}
            onChange={(e) => {
              setSupportingEvidence(e.target.value);
              clearError("supportingEvidence");
            }}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          {fieldErrors.supportingEvidence && <p className="mt-1 text-xs text-rose-600">{fieldErrors.supportingEvidence}</p>}
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Performance Feedback <span className="text-rose-500">*</span>
          </label>
          <textarea
            rows={2}
            placeholder="Performance feedback & supporting evidence..."
            value={feedback}
            onChange={(e) => {
              setFeedback(e.target.value);
              clearError("feedback");
            }}
            className="w-full rounded-lg border border-slate-200 p-2.5 text-sm"
          />
          {fieldErrors.feedback && <p className="mt-1 text-xs text-rose-600">{fieldErrors.feedback}</p>}
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Development Actions{" "}
            {readinessDecision === "Needs Training" ? (
              <span className="text-rose-500">*</span>
            ) : (
              "(optional)"
            )}
          </label>
          <input
            placeholder="Training, skills improvement, or corrective actions..."
            value={developmentActions}
            onChange={(e) => {
              setDevelopmentActions(e.target.value);
              clearError("developmentActions");
            }}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          {fieldErrors.developmentActions && <p className="mt-1 text-xs text-rose-600">{fieldErrors.developmentActions}</p>}
        </div>
        {submitError && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 sm:col-span-2">
            {submitError}
          </div>
        )}
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting ? "Submitting..." : "Submit Review"}
          </button>
        </div>
      </form>

      <div className="space-y-3">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading reviews...
          </div>
        ) : reviews.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            No reviews recorded yet.
          </div>
        ) : (
          reviews.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <div className="flex items-center justify-between">
                <div className="font-semibold text-slate-900">
                  {r.employee_name} · {r.review_period}
                </div>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                  {r.readiness_decision}
                </span>
              </div>
              <p className="mt-2 text-sm text-slate-700">{r.feedback}</p>
              {r.supporting_evidence && (
                <p className="mt-1 text-xs text-slate-500">
                  Evidence: {r.supporting_evidence}
                </p>
              )}
              {r.development_actions && (
                <p className="mt-1 text-xs text-slate-500">
                  Actions: {r.development_actions}
                </p>
              )}
              {r.next_review_date && (
                <p className="mt-1 text-xs text-slate-400">
                  Next Review: {r.next_review_date}
                </p>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
