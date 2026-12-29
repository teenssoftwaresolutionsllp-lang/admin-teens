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

    const [requestsRes, nominationsRes, employees, assignmentsRes, reviewsRes] =
      await Promise.all([
        admin
          .from("resource_requests")
          .select("*")
          .order("created_at", { ascending: false }),
        admin
          .from("resource_nominations")
          .select("*")
          .order("created_at", { ascending: false }),
        getAuthorizedBenchEmployees(admin),
        admin
          .from("bench_assignments")
          .select("employee_id, bench_status, readiness_status, allocation_pct")
          .eq("is_current", true),
        admin
          .from("bench_reviews")
          .select("employee_id, readiness_decision, created_at")
          .order("created_at", { ascending: false }),
      ]);

    if (requestsRes.error) {
      throw new Error(
        `Failed to load resource requests: ${requestsRes.error.message}`
      );
    }
    if (nominationsRes.error) {
      throw new Error(
        `Failed to load resource nominations: ${nominationsRes.error.message}`
      );
    }
    if (assignmentsRes.error) {
      throw new Error(
        `Failed to load bench assignments: ${assignmentsRes.error.message}`
      );
    }

    const empMap = new Map(
      employees.map((e) => [
        e.id,
        `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() || "Employee",
      ])
    );
    const assignMap = new Map(
      (assignmentsRes.data || []).map((a) => [a.employee_id, a])
    );
    const reviewMap = new Map<string, string>();
    for (const r of reviewsRes.data || []) {
      if (!reviewMap.has(r.employee_id)) {
        reviewMap.set(r.employee_id, r.readiness_decision);
      }
    }

    const nominationsByReq = new Map<string, typeof nominationsRes.data>();
    for (const n of nominationsRes.data || []) {
      const list = nominationsByReq.get(n.request_id) || [];
      list.push(n);
      nominationsByReq.set(n.request_id, list);
    }

    const enrichedRequests = (requestsRes.data || []).map((r) => ({
      ...r,
      nominations: (nominationsByReq.get(r.id) || []).map((n) => ({
        ...n,
        employee_name: empMap.get(n.employee_id) || "Employee",
      })),
    }));

    const eligibleCandidates = employees
      .map((e) => {
        const a = assignMap.get(e.id);
        return {
          id: e.id,
          employee_id: e.employee_id,
          name: empMap.get(e.id) || "Employee",
          designation: e.designation || "-",
          bench_status: a?.bench_status || "Available",
          readiness_status: reviewMap.get(e.id) || "Under Evaluation",
          allocation_pct: Number(a?.allocation_pct ?? 0),
        };
      })
      .filter(
        (c) =>
          c.allocation_pct < 100 &&
          c.bench_status === "Available" &&
          c.readiness_status === "Ready"
      );

    return NextResponse.json({
      success: true,
      requests: enrichedRequests,
      eligibleCandidates,
    });
  } catch (err) {
    console.error("GET /api/bench-manager/resource-requests error:", err);
    return jsonError("Failed to load resource requests.", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await getBenchManagerContext();
    if ("response" in ctx) return ctx.response;
    const { admin, userId, manager } = ctx;

    const body = await req.json();
    const { requestId, employeeId, allocationPctProposed, comments } = body;

    if (!requestId || !employeeId) {
      return jsonError("requestId and employeeId are required.", 400);
    }

    if (!(await isEmployeeInBenchScope(admin, employeeId))) {
      return jsonError("Employee is outside your authorized bench scope.", 403);
    }

    const pct = Number(allocationPctProposed ?? 100);
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      return jsonError("allocationPctProposed must be between 1 and 100.", 400);
    }

    // Check current allocation capacity and eligibility (Available and Ready)
    const [{ data: currentAssign }, { data: latestReview }] = await Promise.all([
      admin
        .from("bench_assignments")
        .select("allocation_pct, bench_status, readiness_status")
        .eq("employee_id", employeeId)
        .eq("is_current", true)
        .maybeSingle(),
      admin
        .from("bench_reviews")
        .select("readiness_decision")
        .eq("employee_id", employeeId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const benchStatus = currentAssign?.bench_status || "Available";
    const readinessStatus =
      latestReview?.readiness_decision || "Under Evaluation";
    if (benchStatus !== "Available" || readinessStatus !== "Ready") {
      return jsonError(
        "Only Available and Ready employees can be nominated for resource requests.",
        409
      );
    }

    const currentPct = Number(currentAssign?.allocation_pct ?? 0);
    if (currentPct + pct > 100) {
      return jsonError(
        `Capacity exceeded: employee is already ${currentPct}% allocated.`,
        409
      );
    }

    const { data: nomination, error } = await admin
      .from("resource_nominations")
      .insert({
        request_id: requestId,
        employee_id: employeeId,
        proposed_by: manager.id,
        readiness_snapshot: readinessStatus,
        allocation_pct_proposed: pct,
        bench_manager_comments: comments || null,
        pm_decision: "Pending",
        hr_approval_status: "Pending",
      })
      .select("*")
      .single();

    if (error) return jsonError(error.message, 500);

    await admin
      .from("resource_requests")
      .update({
        status: "Candidates Proposed",
        updated_at: new Date().toISOString(),
      })
      .eq("id", requestId)
      .in("status", ["Submitted", "Under Bench Review", "More Candidates Required"]);

    await recordBenchAudit(admin, {
      actorUserId: userId,
      actorEmployeeId: manager.id,
      action: "NOMINATE_CANDIDATE",
      entityType: "resource_nominations",
      entityId: nomination.id,
      relatedEmployeeId: employeeId,
      newValue: { requestId, allocationPctProposed: pct },
    });

    return NextResponse.json({ success: true, nomination });
  } catch (err) {
    console.error("POST /api/bench-manager/resource-requests error:", err);
    return jsonError("Failed to nominate candidate.", 500);
  }
}
