import { NextResponse } from "next/server";
import {
  getBenchManagerContext,
  getAuthorizedBenchEmployees,
  jsonError,
} from "@/lib/bench-manager";

export const dynamic = "force-dynamic";

function getAgingBucket(days: number) {
  if (days <= 15) return "0-15 days";
  if (days <= 30) return "16-30 days";
  if (days <= 60) return "31-60 days";
  if (days <= 90) return "61-90 days";
  return "90+ days";
}

export async function GET() {
  try {
    const ctx = await getBenchManagerContext();
    if ("response" in ctx) return ctx.response;
    const { admin } = ctx;

    const employees = await getAuthorizedBenchEmployees(admin);
    const empIds = employees.map((e) => e.id);

    const [assignmentsRes, skillsRes, reviewsRes] =
      empIds.length > 0
        ? await Promise.all([
            admin
              .from("bench_assignments")
              .select("*")
              .in("employee_id", empIds)
              .eq("is_current", true),
            admin
              .from("bench_skill_profiles")
              .select("employee_id, skill_name")
              .in("employee_id", empIds),
            admin
              .from("bench_reviews")
              .select("employee_id, readiness_decision, created_at")
              .in("employee_id", empIds)
              .order("created_at", { ascending: false }),
          ])
        : [{ data: [] }, { data: [] }, { data: [] }];

    const assignMap = new Map(
      (assignmentsRes.data || []).map((a) => [a.employee_id, a])
    );
    const reviewMap = new Map<string, string>();
    for (const r of reviewsRes.data || []) {
      if (!reviewMap.has(r.employee_id)) {
        reviewMap.set(r.employee_id, r.readiness_decision);
      }
    }
    const skillsMap = new Map<string, string[]>();
    for (const s of skillsRes.data || []) {
      const list = skillsMap.get(s.employee_id) || [];
      list.push(s.skill_name);
      skillsMap.set(s.employee_id, list);
    }

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const todayMs = Date.now();
    const rows = employees.map((e) => {
      const a = assignMap.get(e.id);
      const startDate = a?.start_date || e.joining_date || new Date().toISOString().slice(0, 10);
      const days = Math.max(
        0,
        Math.floor((todayMs - new Date(startDate).getTime()) / 86400000)
      );
      const allocationPct = Number(a?.allocation_pct ?? 0);
      return {
        id: e.id,
        employee_id: e.employee_id,
        name: `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() || "Employee",
        department: e.department || "—",
        designation: e.designation || "—",
        skills: skillsMap.get(e.id) || [],
        bench_status:
          a?.bench_status ||
          (String(e.joining_date || "").slice(0, 10) === today
            ? "Training"
            : "Available"),
        readiness_status: reviewMap.get(e.id) || "Under Evaluation",
        allocation_pct: allocationPct,
        bench_start_date: startDate,
        aging_days: days,
        aging_bucket: getAgingBucket(days),
      };
    });

    const unallocated = rows.filter((r) => r.allocation_pct < 100);
    const avgDuration =
      unallocated.length > 0
        ? Math.round(
            unallocated.reduce((sum, r) => sum + r.aging_days, 0) / unallocated.length
          )
        : 0;
    const longest = unallocated.reduce(
      (max, r) => (r.aging_days > max.aging_days ? r : max),
      unallocated[0] || null
    );

    const buckets = {
      "0-15 days": unallocated.filter((r) => r.aging_bucket === "0-15 days").length,
      "16-30 days": unallocated.filter((r) => r.aging_bucket === "16-30 days").length,
      "31-60 days": unallocated.filter((r) => r.aging_bucket === "31-60 days").length,
      "61-90 days": unallocated.filter((r) => r.aging_bucket === "61-90 days").length,
      "90+ days": unallocated.filter((r) => r.aging_bucket === "90+ days").length,
    };

    return NextResponse.json({
      success: true,
      summary: {
        totalBench: unallocated.length,
        avgDuration,
        longestServing: longest ? { name: longest.name, days: longest.aging_days } : null,
        buckets,
      },
      rows,
    });
  } catch (err) {
    console.error("GET /api/bench-manager/bench-aging error:", err);
    return jsonError("Failed to load bench aging data.", 500);
  }
}
