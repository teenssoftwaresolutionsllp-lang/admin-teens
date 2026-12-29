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

    const [skillsRes, assignmentsRes, readinessRes, reviewsRes] =
      empIds.length > 0
        ? await Promise.all([
            admin
              .from("bench_skill_profiles")
              .select("*")
              .in("employee_id", empIds)
              .order("is_primary", { ascending: false }),
            admin
              .from("bench_assignments")
              .select("employee_id, readiness_status, expected_availability_date")
              .in("employee_id", empIds)
              .eq("is_current", true),
            admin
              .from("bench_readiness_history")
              .select("*")
              .in("employee_id", empIds)
              .order("created_at", { ascending: false })
              .limit(50),
            admin
              .from("bench_reviews")
              .select("employee_id, readiness_decision, created_at")
              .in("employee_id", empIds)
              .order("created_at", { ascending: false }),
          ])
        : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];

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
    const skillsByEmp = new Map<string, string[]>();
    for (const s of skillsRes.data || []) {
      const list = skillsByEmp.get(s.employee_id) || [];
      list.push(s.skill_name);
      skillsByEmp.set(s.employee_id, list);
    }

    return NextResponse.json({
      success: true,
      employees: employees.map((e) => ({
        id: e.id,
        name: empMap.get(e.id) || "Employee",
        employee_id: e.employee_id,
        readiness_status: reviewMap.get(e.id) || "Under Evaluation",
        skills: skillsByEmp.get(e.id) || [],
      })),
      skills: (skillsRes.data || []).map((s) => ({
        ...s,
        employee_name: empMap.get(s.employee_id) || "Employee",
        readiness_status: reviewMap.get(s.employee_id) || "Under Evaluation",
      })),
      assignments: assignmentsRes.data || [],
      readinessHistory: (readinessRes.data || []).map((r) => ({
        ...r,
        employee_name: empMap.get(r.employee_id) || "Employee",
      })),
    });
  } catch (err) {
    console.error("GET /api/bench-manager/skills-readiness error:", err);
    return jsonError("Failed to load skills and readiness.", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await getBenchManagerContext();
    if ("response" in ctx) return ctx.response;
    const { admin, userId, manager } = ctx;

    const body = await req.json();
    const { action } = body;

    if (action === "upsert_skill") {
      const {
        employeeId,
        skillName,
        isPrimary,
        proficiencyLevel,
        experienceYears,
        certification,
        supportingEvidence,
        assessmentComments,
      } = body;

      if (!employeeId || !skillName || !supportingEvidence) {
        return jsonError("employeeId, skillName, and supportingEvidence are required.", 400);
      }

      if (!(await isEmployeeInBenchScope(admin, employeeId))) {
        return jsonError("Employee is outside your authorized bench scope.", 403);
      }

      const { data: existingSkill } = await admin
        .from("bench_skill_profiles")
        .select("id")
        .eq("employee_id", employeeId)
        .ilike("skill_name", skillName.trim())
        .maybeSingle();

      if (existingSkill) {
        return jsonError(
          `Skill "${skillName.trim()}" is already recorded for this employee.`,
          409
        );
      }

      const { data, error } = await admin
        .from("bench_skill_profiles")
        .upsert(
          {
            employee_id: employeeId,
            skill_name: skillName.trim(),
            is_primary: Boolean(isPrimary),
            proficiency_level: proficiencyLevel || "Intermediate",
            experience_years: Number(experienceYears) || 0,
            certification: certification || null,
            last_assessment_date: new Date().toISOString().slice(0, 10),
            supporting_evidence: supportingEvidence || null,
            assessment_comments: assessmentComments || null,
            assessed_by: manager.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "employee_id,skill_name" }
        )
        .select("*")
        .single();

      if (error) return jsonError(error.message, 500);

      await recordBenchAudit(admin, {
        actorUserId: userId,
        actorEmployeeId: manager.id,
        action: "UPSERT_SKILL_PROFILE",
        entityType: "bench_skill_profiles",
        entityId: data.id,
        relatedEmployeeId: employeeId,
        newValue: data,
      });

      return NextResponse.json({ success: true, skill: data });
    }

    if (action === "update_readiness") {
      const {
        employeeId,
        newReadiness,
        expectedAvailabilityDate,
        trainingPlan,
        targetSkills,
        nextReviewDate,
        comments,
      } = body;

      if (!employeeId || !newReadiness || !comments) {
        return jsonError("employeeId, newReadiness, and comments are required.", 400);
      }
      if (newReadiness !== "Ready" && !targetSkills) {
        return jsonError("targetSkills is required when status is Needs Training or Under Evaluation.", 400);
      }
      if (newReadiness === "Under Evaluation" && !nextReviewDate) {
        return jsonError("nextReviewDate is required when status is Under Evaluation.", 400);
      }

      if (!(await isEmployeeInBenchScope(admin, employeeId))) {
        return jsonError("Employee is outside your authorized bench scope.", 403);
      }

      if (newReadiness === "Ready") {
        const { count } = await admin
          .from("bench_skill_profiles")
          .select("id", { count: "exact", head: true })
          .eq("employee_id", employeeId);

        if (!count || count === 0) {
          return jsonError(
            "Please add at least one skill for this employee before marking them as Ready.",
            400
          );
        }
      }

      const { data: current } = await admin
        .from("bench_assignments")
        .select("id, readiness_status")
        .eq("employee_id", employeeId)
        .eq("is_current", true)
        .maybeSingle();

      if (current?.readiness_status === "Ready") {
        return jsonError(
          "This employee is already marked as Ready and cannot be updated again.",
          409
        );
      }

      const { data: history, error: histErr } = await admin
        .from("bench_readiness_history")
        .insert({
          employee_id: employeeId,
          previous_readiness: current?.readiness_status || null,
          new_readiness: newReadiness,
          expected_availability_date: expectedAvailabilityDate || null,
          training_plan: trainingPlan || null,
          target_skills: targetSkills || null,
          next_review_date: nextReviewDate || null,
          comments: comments || null,
          assessed_by: manager.id,
        })
        .select("*")
        .single();

      if (histErr) return jsonError(histErr.message, 500);

      if (current) {
        await admin
          .from("bench_assignments")
          .update({
            readiness_status: newReadiness,
            expected_availability_date: expectedAvailabilityDate || null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", current.id);
      } else {
        await admin.from("bench_assignments").insert({
          employee_id: employeeId,
          bench_manager_id: manager.id,
          readiness_status: newReadiness,
          expected_availability_date: expectedAvailabilityDate || null,
          is_current: true,
          created_by: userId,
        });
      }

      await recordBenchAudit(admin, {
        actorUserId: userId,
        actorEmployeeId: manager.id,
        action: "UPDATE_READINESS",
        entityType: "bench_readiness_history",
        entityId: history.id,
        relatedEmployeeId: employeeId,
        previousValue: { readiness: current?.readiness_status },
        newValue: { readiness: newReadiness, comments },
      });

      return NextResponse.json({ success: true, readiness: history });
    }

    return jsonError("Invalid action.", 400);
  } catch (err) {
    console.error("POST /api/bench-manager/skills-readiness error:", err);
    return jsonError("Failed to save skills/readiness.", 500);
  }
}
