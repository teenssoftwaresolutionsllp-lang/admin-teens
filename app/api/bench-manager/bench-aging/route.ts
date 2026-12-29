import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import {
  getBenchManagerContext,
  getAuthorizedBenchEmployees,
  isEmployeeInBenchScope,
  recordBenchAudit,
  jsonError,
} from "../../../../lib/bench-manager";

export const dynamic = "force-dynamic";
export const revalidate = 0;


function bucket(days: number) {
  if (days <= 15) return "0-15 days";
  if (days <= 30) return "16-30 days";
  if (days <= 60) return "31-60 days";
  if (days <= 90) return "61-90 days";
  return "90+ days";
}

export async function GET() {
  try {
    const token = (await cookies()).get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token)))
      return jsonError("Unauthorized. Please log in again.", 401);

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return { denied: ctx.response.status };

      const employees = await getAuthorizedBenchEmployees(client);
      const ids = employees.map((e: any) => e.id);

      const [assignments, skills, reviews] = ids.length ? await Promise.all([
        client.query(
          `SELECT * FROM public.bench_assignments
           WHERE employee_id = ANY($1::uuid[]) AND is_current = TRUE`, [ids]),
        client.query(
          `SELECT employee_id, skill_name FROM public.bench_skill_profiles
           WHERE employee_id = ANY($1::uuid[])`, [ids]),
        client.query(
          `SELECT employee_id, readiness_decision, created_at
           FROM public.bench_reviews WHERE employee_id = ANY($1::uuid[])
           ORDER BY created_at DESC`, [ids])
      ]) : [{ rows: [] }, { rows: [] }, { rows: [] }];

      const assignmentMap = new Map(assignments.rows.map((a: any) => [a.employee_id, a]));
      const reviewMap = new Map<string, string>();
      for (const r of reviews.rows)
        if (!reviewMap.has(r.employee_id)) reviewMap.set(r.employee_id, r.readiness_decision);

      const skillsMap = new Map<string, string[]>();
      for (const s of skills.rows) {
        const list = skillsMap.get(s.employee_id) || [];
        list.push(s.skill_name);
        skillsMap.set(s.employee_id, list);
      }

      const today = new Date().toISOString().slice(0, 10);
      const now = new Date(today + "T00:00:00Z").getTime();
      const rows = employees.map((e: any) => {
        const a: any = assignmentMap.get(e.id);
        const start = String(a?.start_date || e.joining_date || today).slice(0, 10);
        const days = Math.max(0, Math.floor((now - new Date(start + "T00:00:00Z").getTime()) / 86400000));
        return {
          id: e.id, employee_id: e.employee_id,
          name: `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() || "Employee",
          department: e.department || "—", designation: e.designation || "—",
          skills: skillsMap.get(e.id) || [],
          bench_status: a?.bench_status || "Available",
          readiness_status: reviewMap.get(e.id) || a?.readiness_status || "Under Evaluation",
          allocation_pct: Number(a?.allocation_pct ?? 0),
          bench_start_date: start, aging_days: days, aging_bucket: bucket(days)
        };
      });

      const unallocated = rows.filter((r: any) => r.allocation_pct < 100);
      const avgDuration = unallocated.length
        ? Math.round(unallocated.reduce((sum: number, r: any) => sum + r.aging_days, 0) / unallocated.length) : 0;
      const longest = unallocated.reduce((max: any, r: any) =>
        !max || r.aging_days > max.aging_days ? r : max, null);

      const buckets = {
        "0-15 days": unallocated.filter((r: any) => r.aging_bucket === "0-15 days").length,
        "16-30 days": unallocated.filter((r: any) => r.aging_bucket === "16-30 days").length,
        "31-60 days": unallocated.filter((r: any) => r.aging_bucket === "31-60 days").length,
        "61-90 days": unallocated.filter((r: any) => r.aging_bucket === "61-90 days").length,
        "90+ days": unallocated.filter((r: any) => r.aging_bucket === "90+ days").length
      };

      return {
        success: true,
        summary: {
          totalBench: unallocated.length, avgDuration,
          longestServing: longest ? { name: longest.name, days: longest.aging_days } : null,
          buckets
        },
        rows
      };
    });

    if ("denied" in result) return jsonError("Bench Manager access required.", result.denied);
    return NextResponse.json(result);
  } catch (error) {
    console.error("Bench aging GET failed:", error);
    return jsonError("Failed to load bench aging data.", 500);
  }
}
