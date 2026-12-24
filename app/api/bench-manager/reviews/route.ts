import { NextRequest, NextResponse } from "next/server";
import {
  getBenchManagerContext,
  getAuthorizedBenchEmployees,
  isEmployeeInBenchScope,
  recordBenchAudit,
  jsonError,
} from "@/lib/bench-manager";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await getBenchManagerContext();
    if ("response" in ctx) return ctx.response;
    const { admin } = ctx;

    const employees = await getAuthorizedBenchEmployees(admin);
    const empIds = employees.map((e) => e.id);

    const { data: reviews, error } =
      empIds.length > 0
        ? await admin
            .from("bench_reviews")
            .select("*")
            .in("employee_id", empIds)
            .order("created_at", { ascending: false })
        : { data: [], error: null };

    if (error) return jsonError(error.message, 500);

    const empMap = new Map(
      employees.map((e) => [
        e.id,
        `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() || "Employee",
      ])
    );

    const combinedReviews = (reviews || []).map((r) => ({
      ...r,
      employee_name: empMap.get(r.employee_id) || "Employee",
    }));

    return NextResponse.json({
      success: true,
      employees: employees.map((e) => ({
        id: e.id,
        name: empMap.get(e.id) || "Employee",
      })),
      reviews: combinedReviews,
    });
  } catch (err) {
    console.error("GET /api/bench-manager/reviews error:", err);
    return jsonError("Failed to load reviews.", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await getBenchManagerContext();
    if ("response" in ctx) return ctx.response;
    const { admin, userId, manager } = ctx;

    const body = await req.json();
    const {
      employeeId,
      reviewPeriod,
      taskCompletionNotes,
      workQualityNotes,
      learningProgressNotes,
      supportingEvidence,
      feedback,
      developmentActions,
      readinessDecision,
      benchStatus,
      nextReviewDate,
    } = body;

    const empId = String(employeeId || "").trim();
    const period = String(reviewPeriod || "").trim();
    const evidence = String(supportingEvidence || "").trim();
    const fb = String(feedback || "").trim();
    const devActions = String(developmentActions || "").trim();
    const decision = String(readinessDecision || "").trim();
    const reviewDate = String(nextReviewDate || "").trim();

    if (!["Ready", "Needs Training", "Under Evaluation"].includes(decision)) {
      return jsonError(
        "readinessDecision must be Ready, Needs Training, or Under Evaluation.",
        400
      );
    }

    if (!empId || !period || !evidence || !fb) {
      return jsonError(
        "Employee, Review Period, Supporting Evidence, and Performance Feedback are required.",
        400
      );
    }

    const todayIst = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    if (decision === "Needs Training" || decision === "Under Evaluation") {
      if (!reviewDate || !/^\d{4}-\d{2}-\d{2}$/.test(reviewDate) || reviewDate <= todayIst) {
        return jsonError(
          `Next Review Date must be a valid future date when Readiness Decision is ${decision}.`,
          400
        );
      }
    }

    if (decision === "Needs Training" && !devActions) {
      return jsonError(
        "Development Actions are required when Readiness Decision is Needs Training.",
        400
      );
    }

    if (!(await isEmployeeInBenchScope(admin, employeeId))) {
      return jsonError("Employee is outside your authorized bench scope.", 403);
    }

    const { data: created, error } = await admin
      .from("bench_reviews")
      .insert({
        employee_id: employeeId,
        reviewer_id: manager.id,
        review_period: reviewPeriod,
        task_completion_notes: taskCompletionNotes || null,
        work_quality_notes: workQualityNotes || null,
        learning_progress_notes: learningProgressNotes || null,
        supporting_evidence: supportingEvidence || null,
        feedback,
        development_actions: developmentActions || null,
        readiness_decision: readinessDecision,
        next_review_date: nextReviewDate || null,
      })
      .select("*")
      .single();

    if (error) return jsonError(error.message, 500);

    const allowedBenchStatuses = [
      "Available",
      "Training",
      "Under Evaluation",
      "Proposed",
      "On Leave",
    ];
    const assignUpdates: Record<string, unknown> = {
      readiness_status: decision,
      updated_at: new Date().toISOString(),
    };
    if (benchStatus && allowedBenchStatuses.includes(String(benchStatus))) {
      assignUpdates.bench_status = benchStatus;
    }

    await admin
      .from("bench_assignments")
      .update(assignUpdates)
      .eq("employee_id", empId)
      .eq("is_current", true);

    await recordBenchAudit(admin, {
      actorUserId: userId,
      actorEmployeeId: manager.id,
      action: "CREATE_BENCH_REVIEW",
      entityType: "bench_reviews",
      entityId: created.id,
      relatedEmployeeId: employeeId,
      newValue: created,
    });

    return NextResponse.json({ success: true, review: created });
  } catch (err) {
    console.error("POST /api/bench-manager/reviews error:", err);
    return jsonError("Failed to create review.", 500);
  }
}
