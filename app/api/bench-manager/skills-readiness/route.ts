import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import {
  getBenchManagerContext,
  isEmployeeInBenchScope,
  recordBenchAudit,
  jsonError,
} from "../../../../lib/bench-manager";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const readinessValues = ["Ready", "Needs Training", "Under Evaluation"];
const proficiencyValues = ["Beginner", "Intermediate", "Advanced", "Expert"];

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export async function GET() {
  try {
    const token = (await cookies()).get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    return await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return ctx.response;

      const [skills, assignments, history] = await Promise.all([
        client.query(
          `SELECT s.*, e.first_name, e.last_name, e.employee_id AS employee_code
           FROM public.bench_skill_profiles s
           JOIN public.employees e ON e.id = s.employee_id
           ORDER BY s.updated_at DESC`
        ),
        client.query(
          `SELECT a.*, e.first_name, e.last_name, e.employee_id AS employee_code
           FROM public.bench_assignments a
           JOIN public.employees e ON e.id = a.employee_id
           WHERE a.is_current = TRUE ORDER BY a.updated_at DESC`
        ),
        client.query(
          `SELECT h.*, e.first_name, e.last_name, e.employee_id AS employee_code
           FROM public.bench_readiness_history h
           JOIN public.employees e ON e.id = h.employee_id
           ORDER BY h.created_at DESC`
        ),
      ]);

      return NextResponse.json({
        success: true,
        skills: skills.rows,
        assignments: assignments.rows,
        readinessHistory: history.rows,
      });
    });
  } catch (error) {
    console.error("GET /api/bench-manager/skills-readiness:", error);
    return jsonError("Failed to load skills and readiness data.", 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const token = (await cookies()).get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const body = await request.json();
    const {
      action,
      employeeId,
      skillName,
      isPrimary,
      proficiencyLevel,
      experienceYears,
      certification,
      supportingEvidence,
      assessmentComments,
      readinessStatus,
      expectedAvailabilityDate,
      trainingPlan,
      targetSkills,
      nextReviewDate,
      comments,
    } = body as Record<string, any>;

    if (!employeeId || !["upsert_skill", "update_readiness"].includes(action)) {
      return jsonError("Valid employeeId and action are required.", 400);
    }

    if (action === "upsert_skill") {
      if (!skillName || typeof skillName !== "string" || skillName.trim().length > 150) {
        return jsonError("A valid skill name is required.", 400);
      }
      if (!proficiencyValues.includes(proficiencyLevel)) {
        return jsonError("Invalid proficiency level.", 400);
      }
      if (experienceYears != null &&
          (!Number.isFinite(Number(experienceYears)) || Number(experienceYears) < 0 || Number(experienceYears) > 60)) {
        return jsonError("Experience years must be between 0 and 60.", 400);
      }
    } else {
      if (!readinessValues.includes(readinessStatus)) {
        return jsonError("Invalid readiness status.", 400);
      }
      if (expectedAvailabilityDate && !validDate(expectedAvailabilityDate)) {
        return jsonError("Invalid expected availability date.", 400);
      }
      if (nextReviewDate && !validDate(nextReviewDate)) {
        return jsonError("Invalid next review date.", 400);
      }
    }

    return await withCognitoTransaction(token, async (client, actorId) => {
      const ctx = await getBenchManagerContext(client, actorId);
      if ("response" in ctx) return ctx.response;

      if (!(await isEmployeeInBenchScope(client, employeeId))) {
        return jsonError("Employee is outside your authorized bench scope.", 403);
      }

      if (action === "upsert_skill") {
        const duplicate = await client.query(
          `SELECT id FROM public.bench_skill_profiles
           WHERE employee_id = $1 AND lower(skill_name) = lower($2)
           LIMIT 1`,
          [employeeId, skillName.trim()]
        );

        const result = duplicate.rows[0]
          ? await client.query(
              `UPDATE public.bench_skill_profiles SET
                 is_primary = $3, proficiency_level = $4,
                 experience_years = $5, certification = $6,
                 supporting_evidence = $7, assessment_comments = $8,
                 assessed_by = $9, last_assessment_date = CURRENT_DATE,
                 updated_at = NOW()
               WHERE id = $1 AND employee_id = $2 RETURNING *`,
              [
                duplicate.rows[0].id, employeeId, Boolean(isPrimary),
                proficiencyLevel, experienceYears ?? 0, certification ?? null,
                supportingEvidence ?? null, assessmentComments ?? null, ctx.manager.id,
              ]
            )
          : await client.query(
              `INSERT INTO public.bench_skill_profiles
                (employee_id, skill_name, is_primary, proficiency_level,
                 experience_years, certification, supporting_evidence,
                 assessment_comments, assessed_by, last_assessment_date)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,CURRENT_DATE)
               RETURNING *`,
              [
                employeeId, skillName.trim(), Boolean(isPrimary), proficiencyLevel,
                experienceYears ?? 0, certification ?? null,
                supportingEvidence ?? null, assessmentComments ?? null, ctx.manager.id,
              ]
            );

        await recordBenchAudit(client, {
          actorUserId: actorId,
          actorEmployeeId: ctx.manager.id,
          action: "UPSERT_BENCH_SKILL",
          entityType: "bench_skill_profiles",
          entityId: result.rows[0].id,
          relatedEmployeeId: employeeId,
          newValue: result.rows[0],
        });

        return NextResponse.json({ success: true, skill: result.rows[0] });
      }

      const existingSkills = await client.query(
        `SELECT id FROM public.bench_skill_profiles WHERE employee_id = $1 LIMIT 1`,
        [employeeId]
      );
      if (readinessStatus === "Ready" && existingSkills.rows.length === 0) {
        return jsonError("Add at least one skill before marking an employee Ready.", 400);
      }

      const currentResult = await client.query(
        `SELECT * FROM public.bench_assignments
         WHERE employee_id = $1 AND is_current = TRUE
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [employeeId]
      );
      const current = currentResult.rows[0];

      if (current?.readiness_status === "Ready" && readinessStatus === "Ready") {
        return jsonError("Employee is already marked Ready.", 409);
      }

      await client.query(
        `INSERT INTO public.bench_readiness_history
          (employee_id, previous_readiness, new_readiness,
           expected_availability_date, training_plan, target_skills,
           next_review_date, comments, assessed_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          employeeId, current?.readiness_status ?? null, readinessStatus,
          expectedAvailabilityDate || null, trainingPlan ?? null,
          targetSkills ?? null, nextReviewDate || null, comments ?? null,
          ctx.manager.id,
        ]
      );

      let assignment;
      if (current) {
        const result = await client.query(
          `UPDATE public.bench_assignments SET
             readiness_status = $2,
             expected_availability_date = $3,
             updated_at = NOW()
           WHERE id = $1 RETURNING *`,
          [current.id, readinessStatus, expectedAvailabilityDate || null]
        );
        assignment = result.rows[0];
      } else {
        const result = await client.query(
          `INSERT INTO public.bench_assignments
            (employee_id, bench_manager_id, bench_status, readiness_status,
             expected_availability_date, is_current, created_by)
           VALUES ($1,$2,'Under Evaluation',$3,$4,TRUE,$5) RETURNING *`,
          [employeeId, ctx.manager.id, readinessStatus, expectedAvailabilityDate || null, actorId]
        );
        assignment = result.rows[0];
      }

      await recordBenchAudit(client, {
        actorUserId: actorId,
        actorEmployeeId: ctx.manager.id,
        action: "UPDATE_BENCH_READINESS",
        entityType: "bench_assignments",
        entityId: assignment.id,
        relatedEmployeeId: employeeId,
        previousValue: current ?? null,
        newValue: assignment,
      });

      return NextResponse.json({ success: true, assignment });
    });
  } catch (error) {
    console.error("POST /api/bench-manager/skills-readiness:", error);
    return jsonError("Failed to update skills or readiness.", 500);
  }
}
