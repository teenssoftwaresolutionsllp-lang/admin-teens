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
    const empMap = new Map(
      employees.map((e) => [
        e.id,
        `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() || "Employee",
      ])
    );

    const [allocRes, changeRes] =
      empIds.length > 0
        ? await Promise.all([
            admin
              .from("allocation_history")
              .select("*")
              .in("employee_id", empIds)
              .order("start_date", { ascending: false }),
            admin
              .from("bench_allocation_change_requests")
              .select("*")
              .in("employee_id", empIds)
              .order("created_at", { ascending: false }),
          ])
        : [{ data: [] }, { data: [] }];

    const activeByEmp = new Map<string, number>();
    for (const a of allocRes.data || []) {
      if (a.status === "Active") {
        activeByEmp.set(
          a.employee_id,
          (activeByEmp.get(a.employee_id) || 0) + (Number(a.allocation_pct) || 0)
        );
      }
    }

    const capacitySummary = employees.map((e) => {
      const allocatedPct = activeByEmp.get(e.id) || 0;
      return {
        id: e.id,
        name: empMap.get(e.id) || "Employee",
        employee_id: e.employee_id,
        allocated_pct: allocatedPct,
        available_pct: Math.max(0, 100 - allocatedPct),
      };
    });

    return NextResponse.json({
      success: true,
      allocations: (allocRes.data || []).map((a) => ({
        ...a,
        employee_name: empMap.get(a.employee_id) || "Employee",
      })),
      changeRequests: (changeRes.data || []).map((c) => ({
        ...c,
        employee_name: empMap.get(c.employee_id) || "Employee",
      })),
      capacitySummary,
    });
  } catch (err) {
    console.error("GET /api/bench-manager/allocations error:", err);
    return jsonError("Failed to load allocations.", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await getBenchManagerContext();
    if ("response" in ctx) return ctx.response;
    const { admin, userId, manager } = ctx;

    const body = await req.json();
    const {
      allocationId,
      employeeId,
      requestType,
      requestedAllocationPct,
      requestedEndDate,
      reason,
    } = body;

    if (!allocationId || !employeeId || !requestType || !reason) {
      return jsonError(
        "allocationId, employeeId, requestType, and reason are required.",
        400
      );
    }

    if (!(await isEmployeeInBenchScope(admin, employeeId))) {
      return jsonError("Employee is outside your authorized bench scope.", 403);
    }

    const { data: created, error } = await admin
      .from("bench_allocation_change_requests")
      .insert({
        allocation_id: allocationId,
        employee_id: employeeId,
        request_type: requestType,
        requested_allocation_pct: requestedAllocationPct
          ? Number(requestedAllocationPct)
          : null,
        requested_end_date: requestedEndDate || null,
        reason,
        status: "Pending",
        requested_by: userId,
      })
      .select("*")
      .single();

    if (error) return jsonError(error.message, 500);

    await recordBenchAudit(admin, {
      actorUserId: userId,
      actorEmployeeId: manager.id,
      action: `REQUEST_ALLOCATION_${String(requestType).toUpperCase()}`,
      entityType: "bench_allocation_change_requests",
      entityId: created.id,
      relatedEmployeeId: employeeId,
      newValue: created,
      reason,
    });

    return NextResponse.json({ success: true, changeRequest: created });
  } catch (err) {
    console.error("POST /api/bench-manager/allocations error:", err);
    return jsonError("Failed to submit allocation change request.", 500);
  }
}
