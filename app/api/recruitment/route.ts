import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { isValidModuleAction } from "@/lib/hr-permission-catalog";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAGES = ["applied", "screening", "shortlisted", "interview", "selected", "offer_released", "rejected", "withdrawn"];
type Access = { allowed: boolean; companyWide: boolean; departmentIds: string[] };

async function getAccess(client: any, actorId: string, module: string, action: string): Promise<Access> {
  if (!isValidModuleAction(module, action)) return { allowed: false, companyWide: false, departmentIds: [] };

  const profile = await client.query(
    `SELECT lower(role) AS role FROM public.profiles WHERE id = $1 LIMIT 1`,
    [actorId]
  );
  const role = String(profile.rows[0]?.role ?? "");
  if (role === "ceo") return { allowed: true, companyWide: true, departmentIds: [] };
  if (role !== "hr" && role !== "employee") return { allowed: false, companyWide: false, departmentIds: [] };

  const rows = await client.query(
    `SELECT a.id, a.scope_type
       FROM public.hr_role_assignments a
       JOIN public.hr_assignment_permissions p ON p.assignment_id = a.id
      WHERE a.employee_id IN (
        SELECT e.id FROM public.employees e WHERE e.user_id = $1
      )
        AND a.hr_role = 'recruitment'
        AND a.status = 'active'
        AND a.effective_from <= CURRENT_DATE
        AND (a.expires_at IS NULL OR a.expires_at >= CURRENT_DATE)
        AND p.module = $2 AND p.action = $3`,
    [actorId, module, action]
  );

  if (!rows.rows.length) return { allowed: false, companyWide: false, departmentIds: [] };
  if (rows.rows.some((row: any) => row.scope_type === "company_wide")) {
    return { allowed: true, companyWide: true, departmentIds: [] };
  }

  const ids = rows.rows.map((row: any) => row.id);
  const departments = await client.query(
    `SELECT DISTINCT department_id
       FROM public.hr_assignment_departments
      WHERE assignment_id = ANY($1::uuid[])`,
    [ids]
  );
  return {
    allowed: departments.rows.length > 0,
    companyWide: false,
    departmentIds: departments.rows.map((row: any) => row.department_id),
  };
}

function inScope(access: Access, departmentId: string): boolean {
  return access.allowed && (access.companyWide || access.departmentIds.includes(departmentId));
}

async function getToken(request: NextRequest) {
  const token = request.cookies.get("hrms_access_token")?.value;
  return token && await verifyCognitoAccessToken(token) ? token : null;
}

function response(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: NextRequest) {
  try {
    const token = await getToken(request);
    if (!token) return response({ success: false, error: "Unauthorized." }, 401);

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const [reqAccess, candidateAccess, interviewAccess] = await Promise.all([
        getAccess(client, actorId, "recruitment.requisitions", "view"),
        getAccess(client, actorId, "recruitment.candidates", "view"),
        getAccess(client, actorId, "recruitment.interviews", "view"),
      ]);

      if (!reqAccess.allowed && !candidateAccess.allowed && !interviewAccess.allowed) {
        return { status: 403, body: { success: false, error: "Recruitment view permission required." } };
      }

      const requisitions = reqAccess.allowed
        ? await client.query(
            `SELECT r.*, jsonb_build_object('id', d.id, 'name', d.name) AS department
               FROM public.job_requisitions r
               JOIN public.departments d ON d.id = r.department_id
              WHERE ($1::boolean OR r.department_id = ANY($2::uuid[]))
              ORDER BY r.created_at DESC`,
            [reqAccess.companyWide, reqAccess.departmentIds]
          )
        : { rows: [] };

      const candidates = candidateAccess.allowed
        ? await client.query(
            `SELECT c.*,
                    jsonb_build_object('id', d.id, 'name', d.name) AS department,
                    CASE WHEN r.id IS NULL THEN NULL
                         ELSE jsonb_build_object('id', r.id, 'title', r.title) END AS requisition
               FROM public.recruitment_candidates c
               JOIN public.departments d ON d.id = c.department_id
               LEFT JOIN public.job_requisitions r ON r.id = c.requisition_id
              WHERE ($1::boolean OR c.department_id = ANY($2::uuid[]))
              ORDER BY c.created_at DESC`,
            [candidateAccess.companyWide, candidateAccess.departmentIds]
          )
        : { rows: [] };

      const interviews = interviewAccess.allowed
        ? await client.query(
            `SELECT i.*,
                    jsonb_build_object('id', c.id, 'full_name', c.full_name,
                                       'email', c.email, 'department_id', c.department_id) AS candidate
               FROM public.interview_schedules i
               JOIN public.recruitment_candidates c ON c.id = i.candidate_id
              WHERE ($1::boolean OR c.department_id = ANY($2::uuid[]))
              ORDER BY i.scheduled_at ASC`,
            [interviewAccess.companyWide, interviewAccess.departmentIds]
          )
        : { rows: [] };

      const allAccess = [reqAccess, candidateAccess, interviewAccess].filter((item) => item.allowed);
      const companyWide = allAccess.some((item) => item.companyWide);
      const departmentIds = [...new Set(allAccess.flatMap((item) => item.departmentIds))];
      const departments = companyWide
        ? await client.query(`SELECT id, name FROM public.departments ORDER BY name`)
        : departmentIds.length
          ? await client.query(`SELECT id, name FROM public.departments WHERE id = ANY($1::uuid[]) ORDER BY name`, [departmentIds])
          : { rows: [] };

      return {
        status: 200,
        body: {
          success: true,
          requisitions: requisitions.rows,
          candidates: candidates.rows,
          interviews: interviews.rows,
          departments: departments.rows,
        },
      };
    });

    return response(result.body, result.status);
  } catch (error) {
    console.error("Recruitment GET error:", error);
    return response({ success: false, error: "Failed to load recruitment data." }, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const token = await getToken(request);
    if (!token) return response({ success: false, error: "Unauthorized." }, 401);

    let body: Record<string, unknown>;
    try {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
      body = parsed as Record<string, unknown>;
    } catch {
      return response({ success: false, error: "Invalid request body." }, 400);
    }

    const entity = String(body.entity ?? "");
    const result = await withCognitoTransaction(token, async (client, actorId) => {
      if (entity === "requisition") {
        const departmentId = String(body.department_id ?? "");
        const title = String(body.title ?? "").trim();
        const access = await getAccess(client, actorId, "recruitment.requisitions", "create");
        if (!UUID_RE.test(departmentId) || !title) {
          return { status: 400, body: { success: false, error: "Valid department_id and title are required." } };
        }
        if (!inScope(access, departmentId)) {
          return { status: 403, body: { success: false, error: "Requisition create permission denied for this department." } };
        }
        const openings = Number(body.openings_count ?? 1);
        if (!Number.isInteger(openings) || openings < 1) {
          return { status: 400, body: { success: false, error: "openings_count must be a positive integer." } };
        }
        const inserted = await client.query(
          `INSERT INTO public.job_requisitions
             (title, department_id, designation_name, openings_count, employment_type,
              location, description, status, requested_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'pending_approval',$8)
           RETURNING *`,
          [title, departmentId, body.designation_name ?? null, openings,
           body.employment_type ?? "full-time", body.location ?? null,
           body.description ?? null, actorId]
        );
        return { status: 201, body: { success: true, requisition: inserted.rows[0] } };
      }

      if (entity === "candidate") {
        const departmentId = String(body.department_id ?? "");
        const fullName = String(body.full_name ?? "").trim();
        const email = String(body.email ?? "").trim();
        const access = await getAccess(client, actorId, "recruitment.candidates", "create");
        if (!UUID_RE.test(departmentId) || !fullName || !email) {
          return { status: 400, body: { success: false, error: "Department, candidate name and email are required." } };
        }
        if (!inScope(access, departmentId)) {
          return { status: 403, body: { success: false, error: "Candidate create permission denied for this department." } };
        }
        const requisitionId = body.requisition_id ? String(body.requisition_id) : null;
        if (requisitionId) {
          if (!UUID_RE.test(requisitionId)) return { status: 400, body: { success: false, error: "Invalid requisition_id." } };
          const requisition = await client.query(
            `SELECT id FROM public.job_requisitions WHERE id = $1 AND department_id = $2`,
            [requisitionId, departmentId]
          );
          if (!requisition.rows.length) return { status: 400, body: { success: false, error: "Requisition does not belong to the selected department." } };
        }
        const inserted = await client.query(
          `INSERT INTO public.recruitment_candidates
             (requisition_id, department_id, full_name, email, phone, source, notes, stage, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'applied',$8)
           RETURNING *`,
          [requisitionId, departmentId, fullName, email,
           body.phone ?? null, body.source ?? null, body.notes ?? null, actorId]
        );
        return { status: 201, body: { success: true, candidate: inserted.rows[0] } };
      }

      if (entity === "interview") {
        const candidateId = String(body.candidate_id ?? "");
        const roundName = String(body.round_name ?? "").trim();
        const scheduledAt = String(body.scheduled_at ?? "").trim();
        if (!UUID_RE.test(candidateId) || !roundName || !scheduledAt || Number.isNaN(Date.parse(scheduledAt))) {
          return { status: 400, body: { success: false, error: "Valid candidate_id, round_name and scheduled_at are required." } };
        }
        const candidate = await client.query(
          `SELECT id, department_id, requisition_id FROM public.recruitment_candidates WHERE id = $1`,
          [candidateId]
        );
        if (!candidate.rows.length) return { status: 404, body: { success: false, error: "Candidate not found." } };
        const candidateRow = candidate.rows[0];
        const access = await getAccess(client, actorId, "recruitment.interviews", "create");
        if (!inScope(access, candidateRow.department_id)) {
          return { status: 403, body: { success: false, error: "Interview create permission denied for this department." } };
        }
        const inserted = await client.query(
          `INSERT INTO public.interview_schedules
             (candidate_id, requisition_id, round_name, scheduled_at, meeting_link, status, created_by)
           VALUES ($1,$2,$3,$4,$5,'scheduled',$6)
           RETURNING *`,
          [candidateId, candidateRow.requisition_id, roundName, scheduledAt, body.meeting_link ?? null, actorId]
        );
        return { status: 201, body: { success: true, interview: inserted.rows[0] } };
      }

      return { status: 400, body: { success: false, error: "Unknown recruitment entity." } };
    });

    return response(result.body, result.status);
  } catch (error) {
    console.error("Recruitment POST error:", error);
    return response({ success: false, error: "Failed to create recruitment record." }, 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const token = await getToken(request);
    if (!token) return response({ success: false, error: "Unauthorized." }, 401);

    let body: Record<string, unknown>;
    try {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
      body = parsed as Record<string, unknown>;
    } catch {
      return response({ success: false, error: "Invalid request body." }, 400);
    }

    const id = String(body.id ?? "");
    const entity = String(body.entity ?? "");
    if (!UUID_RE.test(id)) return response({ success: false, error: "Valid id is required." }, 400);

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      if (entity === "requisition_decision") {
        const decision = String(body.decision ?? "");
        if (!["approve", "reject"].includes(decision)) {
          return { status: 400, body: { success: false, error: "Decision must be approve or reject." } };
        }
        const requisition = await client.query(
          `SELECT id, department_id, status FROM public.job_requisitions WHERE id = $1 FOR UPDATE`,
          [id]
        );
        if (!requisition.rows.length) return { status: 404, body: { success: false, error: "Requisition not found." } };
        const row = requisition.rows[0];
        const action = decision === "approve" ? "approve" : "reject";
        const access = await getAccess(client, actorId, "recruitment.requisitions", action);
        if (!inScope(access, row.department_id)) {
          return { status: 403, body: { success: false, error: "Requisition decision permission denied." } };
        }
        if (row.status !== "pending_approval") {
          return { status: 409, body: { success: false, error: "Only pending requisitions can be decided." } };
        }
        const updated = await client.query(
          `UPDATE public.job_requisitions
              SET status = $2, approved_by = $3, approved_at = CASE WHEN $2 = 'open' THEN now() ELSE approved_at END,
                  rejection_reason = CASE WHEN $2 = 'rejected' THEN $4 ELSE NULL END,
                  updated_at = now()
            WHERE id = $1
            RETURNING *`,
          [id, decision === "approve" ? "open" : "rejected", actorId,
           decision === "reject" ? String(body.rejection_reason ?? "").trim() || "Rejected by reviewer" : null]
        );
        await client.query(
          `INSERT INTO public.hr_permission_audit_logs
             (actor_user_id, event_type, module, action, metadata)
           VALUES ($1,$2,'recruitment.requisitions','decision',$3::jsonb)`,
          [actorId, `requisition_${decision}`, JSON.stringify({ requisitionId: id, decision })]
        );
        return { status: 200, body: { success: true, requisition: updated.rows[0] } };
      }

      if (entity === "candidate_stage") {
        const stage = String(body.stage ?? "");
        if (!STAGES.includes(stage)) {
          return { status: 400, body: { success: false, error: "Invalid candidate stage." } };
        }
        const candidate = await client.query(
          `SELECT id, department_id FROM public.recruitment_candidates WHERE id = $1 FOR UPDATE`,
          [id]
        );
        if (!candidate.rows.length) return { status: 404, body: { success: false, error: "Candidate not found." } };
        const access = await getAccess(client, actorId, "recruitment.candidates", "edit");
        if (!inScope(access, candidate.rows[0].department_id)) {
          return { status: 403, body: { success: false, error: "Candidate edit permission denied." } };
        }
        const updated = await client.query(
          `UPDATE public.recruitment_candidates SET stage = $2, updated_at = now()
            WHERE id = $1 RETURNING *`,
          [id, stage]
        );
        return { status: 200, body: { success: true, candidate: updated.rows[0] } };
      }

      return { status: 400, body: { success: false, error: "Unsupported recruitment update." } };
    });

    return response(result.body, result.status);
  } catch (error) {
    console.error("Recruitment PATCH error:", error);
    return response({ success: false, error: "Failed to update recruitment record." }, 500);
  }
}
