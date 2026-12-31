import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-server";
import {
  getAllowedDepartmentIds,
  getHrAccessContext,
  hasPermission,
  logHrAuditEvent,
  requireHrPermission,
} from "@/lib/hr-permissions";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET() {
  try {
    const ctx = await getHrAccessContext();
    if (!ctx) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const canViewReq = hasPermission(ctx, "recruitment.requisitions", "view");
    const canViewCand = hasPermission(ctx, "recruitment.candidates", "view");
    const canViewInt = hasPermission(ctx, "recruitment.interviews", "view");

    if (!canViewReq && !canViewCand && !canViewInt) {
      return NextResponse.json(
        { error: "You do not have permission to view Recruitment." },
        { status: 403 }
      );
    }

    const admin = await createAdminClient();

    const reqDeptScope = canViewReq
      ? getAllowedDepartmentIds(ctx, "recruitment.requisitions", "view")
      : [];
    const candDeptScope = canViewCand
      ? getAllowedDepartmentIds(ctx, "recruitment.candidates", "view")
      : [];
    const intDeptScope = canViewInt
      ? getAllowedDepartmentIds(ctx, "recruitment.interviews", "view")
      : [];

    let requisitions: unknown[] = [];
    if (canViewReq && (reqDeptScope === null || reqDeptScope.length > 0)) {
      let q = admin
        .from("job_requisitions")
        .select("*, department:departments(id, name)")
        .order("created_at", { ascending: false });
      if (reqDeptScope !== null) q = q.in("department_id", reqDeptScope);
      const { data, error } = await q;
      if (error) throw error;
      requisitions = data ?? [];
    }

    
    let candidates: unknown[] = [];

    if (canViewCand && (candDeptScope === null || candDeptScope.length > 0)) {
      let q = admin
        .from("recruitment_candidates")
        .select("*, department:departments(id, name), requisition:job_requisitions(id, title)")
        .order("created_at", { ascending: false });

      if (candDeptScope !== null) {
        q = q.in("department_id", candDeptScope);
      }

      const { data, error } = await q;
      if (error) throw error;

      const recruitmentCandidates = data ?? [];
      const candidateIds = recruitmentCandidates.map((candidate) => candidate.id);

      const historyByCandidate = new Map<string, unknown[]>();

      if (candidateIds.length > 0) {
        const { data: history, error: historyError } = await admin
          .from("recruitment_candidate_event_history")
          .select("*")
          .in("candidate_id", candidateIds)
          .order("event_at", { ascending: true });

        if (historyError) throw historyError;

        for (const event of history ?? []) {
          const events = historyByCandidate.get(event.candidate_id) ?? [];
          events.push(event);
          historyByCandidate.set(event.candidate_id, events);
        }
      }

      candidates = recruitmentCandidates.map((candidate) => ({
        ...candidate,
        event_history: historyByCandidate.get(candidate.id) ?? [],
      }));
    }

    let interviews: unknown[] = [];
    if (canViewInt && (intDeptScope === null || intDeptScope.length > 0)) {
      const { data, error } = await admin
        .from("interview_schedules")
        .select(
          "*, candidate:recruitment_candidates(id, full_name, email, department_id)"
        )
        .order("scheduled_at", { ascending: true });
      if (error) throw error;
      interviews = (data ?? []).filter((row) => {
        if (intDeptScope === null) return true;
        const deptId = (row.candidate as { department_id?: string } | null)
          ?.department_id;
        return Boolean(deptId && intDeptScope.includes(deptId));
      });
    }

    // Only return departments the user can view/create within
    const allScopes = [reqDeptScope, candDeptScope, intDeptScope];
    const hasCompanyWide = allScopes.some((s) => s === null);
    const mergedDeptIds = [
      ...new Set(
        allScopes.flatMap((s) => (Array.isArray(s) ? s : []))
      ),
    ];

    let departments: unknown[] = [];
    if (hasCompanyWide) {
      const { data } = await admin
        .from("departments")
        .select("id, name")
        .order("name");
      departments = data ?? [];
    } else if (mergedDeptIds.length > 0) {
      const { data } = await admin
        .from("departments")
        .select("id, name")
        .in("id", mergedDeptIds)
        .order("name");
      departments = data ?? [];
    }

    return NextResponse.json({
      success: true,
      requisitions,
      candidates,
      interviews,
      departments,
    });
  } catch (error) {
    console.error("Recruitment GET error:", error);
    return NextResponse.json(
      { error: "Failed to load recruitment data." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const entity = String(body.entity ?? "").trim();
    const admin = await createAdminClient();

    if (entity === "requisition") {
      const departmentId = String(body.department_id ?? "").trim();
      if (!UUID_REGEX.test(departmentId)) {
        return NextResponse.json(
          { error: "Valid department_id is required." },
          { status: 400 }
        );
      }

      const guard = await requireHrPermission("recruitment.requisitions", "create", {
        targetDepartmentId: departmentId,
      });
      if (!guard.ok) {
        return NextResponse.json({ error: guard.error }, { status: guard.status });
      }

      const title = String(body.title ?? "").trim();
      if (!title) {
        return NextResponse.json(
          { error: "Requisition title is required." },
          { status: 400 }
        );
      }

      const { data, error } = await admin
        .from("job_requisitions")
        .insert({
          title,
          department_id: departmentId,
          designation_name: body.designation_name ? String(body.designation_name).trim() : null,
          openings_count: Math.max(1, Number(body.openings_count) || 1),
          employment_type: String(body.employment_type ?? "full-time").trim(),
          location: body.location ? String(body.location).trim() : null,
          description: body.description ? String(body.description).trim() : null,
          status: "pending_approval",
          requested_by: guard.context.userId,
        })
        .select("*")
        .single();

      if (error) throw error;
      return NextResponse.json({ success: true, requisition: data }, { status: 201 });
    }

    if (entity === "candidate") {
      const departmentId = String(body.department_id ?? "").trim();
      if (!UUID_REGEX.test(departmentId)) {
        return NextResponse.json(
          { error: "Valid department_id is required." },
          { status: 400 }
        );
      }

      const guard = await requireHrPermission("recruitment.candidates", "create", {
        targetDepartmentId: departmentId,
      });
      if (!guard.ok) {
        return NextResponse.json({ error: guard.error }, { status: guard.status });
      }

      const fullName = String(body.full_name ?? "").trim();
      const email = String(body.email ?? "").trim();
      if (!fullName || !email) {
        return NextResponse.json(
          { error: "Candidate name and email are required." },
          { status: 400 }
        );
      }

      const { data, error } = await admin
        .from("recruitment_candidates")
        .insert({
          requisition_id: UUID_REGEX.test(String(body.requisition_id ?? ""))
            ? String(body.requisition_id)
            : null,
          department_id: departmentId,
          full_name: fullName,
          email,
          phone: body.phone ? String(body.phone).trim() : null,
          source: body.source ? String(body.source).trim() : null,
          notes: body.notes ? String(body.notes).trim() : null,
          stage: "applied",
          created_by: guard.context.userId,
        })
        .select("*")
        .single();

      if (error) throw error;

      const { error: historyError } = await admin
        .from("recruitment_candidate_event_history")
        .insert({
          candidate_id: data.id,
          event_type: "stage_changed",
          event_key: "stage:applied",
          event_at: data.created_at,
          actor_type: "hr",
          actor_user_id: guard.context.userId,
          actor_label: "Recruitment HR",
          details: {
            previous_stage: null,
            new_stage: "applied",
          },
        });

      if (historyError) {
        console.error("Recruitment candidate history error:", historyError);
      }

      return NextResponse.json({ success: true, candidate: data }, { status: 201 });
    }

    if (entity === "interview") {
      const candidateId = String(body.candidate_id ?? "").trim();
      if (!UUID_REGEX.test(candidateId)) {
        return NextResponse.json(
          { error: "Valid candidate_id is required." },
          { status: 400 }
        );
      }

      const { data: candidate } = await admin
        .from("recruitment_candidates")
        .select("id, department_id, requisition_id")
        .eq("id", candidateId)
        .maybeSingle();

      if (!candidate) {
        return NextResponse.json({ error: "Candidate not found." }, { status: 404 });
      }

      const guard = await requireHrPermission("recruitment.interviews", "create", {
        targetDepartmentId: candidate.department_id,
      });
      if (!guard.ok) {
        return NextResponse.json({ error: guard.error }, { status: guard.status });
      }

      const roundName = String(body.round_name ?? "").trim();
      const scheduledAt = String(body.scheduled_at ?? "").trim();
      if (!roundName || !scheduledAt) {
        return NextResponse.json(
          { error: "Round name and scheduled_at are required." },
          { status: 400 }
        );
      }

      const { data, error } = await admin
        .from("interview_schedules")
        .insert({
          candidate_id: candidateId,
          requisition_id: candidate.requisition_id,
          round_name: roundName,
          scheduled_at: scheduledAt,
          meeting_link: body.meeting_link ? String(body.meeting_link).trim() : null,
          status: "scheduled",
          created_by: guard.context.userId,
        })
        .select("*")
        .single();

      if (error) throw error;
      return NextResponse.json({ success: true, interview: data }, { status: 201 });
    }

    return NextResponse.json({ error: "Unsupported entity." }, { status: 400 });
  } catch (error) {
    console.error("Recruitment POST error:", error);
    return NextResponse.json(
      { error: "Failed to create recruitment record." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const entity = String(body.entity ?? "").trim();
    const id = String(body.id ?? "").trim();

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: "Valid ID is required." }, { status: 400 });
    }

    const admin = await createAdminClient();

    if (entity === "requisition_decision") {
      const decision = String(body.decision ?? "").toLowerCase();
      if (!["approve", "reject"].includes(decision)) {
        return NextResponse.json({ error: "Invalid decision." }, { status: 400 });
      }

      const { data: reqRow } = await admin
        .from("job_requisitions")
        .select("id, department_id")
        .eq("id", id)
        .maybeSingle();

      if (!reqRow) {
        return NextResponse.json({ error: "Requisition not found." }, { status: 404 });
      }

      const guard = await requireHrPermission(
        "recruitment.requisitions",
        decision as "approve" | "reject",
        { targetDepartmentId: reqRow.department_id }
      );
      if (!guard.ok) {
        return NextResponse.json({ error: guard.error }, { status: guard.status });
      }

      const { data, error } = await admin
        .from("job_requisitions")
        .update({
          status: decision === "approve" ? "open" : "rejected",
          approved_by: guard.context.userId,
          approved_at: new Date().toISOString(),
          rejection_reason:
            decision === "reject" ? String(body.reason ?? "").trim() || null : null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .select("*")
        .single();

      if (error) throw error;

      await logHrAuditEvent({
        actorUserId: guard.context.userId,
        eventType: `requisition_${decision}`,
        module: "recruitment.requisitions",
        action: decision,
        metadata: { requisitionId: id },
      });

      return NextResponse.json({ success: true, requisition: data });
    }

  if (entity === "candidate_stage") {
    const validStages = [
      "applied",
      "screening",
      "shortlisted",
      "interview",
      "selected",
      "offer_released",
      "rejected",
      "withdrawn",
    ];

    const stage = String(body.stage ?? "").trim();

    if (!validStages.includes(stage)) {
      return NextResponse.json(
        { error: "Invalid recruitment stage." },
        { status: 400 }
      );
    }

    const { data: cand, error: candidateFetchError } = await admin
      .from("recruitment_candidates")
      .select("id, department_id, stage")
      .eq("id", id)
      .maybeSingle();

    if (candidateFetchError) throw candidateFetchError;

    if (!cand) {
      return NextResponse.json(
        { error: "Candidate not found." },
        { status: 404 }
      );
    }

    const guard = await requireHrPermission("recruitment.candidates", "edit", {
      targetDepartmentId: cand.department_id,
    });

    if (!guard.ok) {
      return NextResponse.json(
        { error: guard.error },
        { status: guard.status }
      );
    }

    if (cand.stage === stage) {
      return NextResponse.json({
        success: true,
        candidate: cand,
      });
    }

    const eventAt = new Date().toISOString();

    const { data, error } = await admin
      .from("recruitment_candidates")
      .update({
        stage,
        updated_at: eventAt,
      })
      .eq("id", id)
      .eq("stage", cand.stage)
      .select("*")
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      return NextResponse.json(
        {
          error:
            "Candidate stage changed concurrently. Refresh and try again.",
        },
        { status: 409 }
      );
    }

    const { error: historyError } = await admin
      .from("recruitment_candidate_event_history")
      .insert({
        candidate_id: id,
        event_type: "stage_changed",
        event_key: `stage:${stage}:${eventAt}`,
        event_at: eventAt,
        actor_type: "hr",
        actor_user_id: guard.context.userId,
        actor_label: "Recruitment HR",
        details: {
          previous_stage: cand.stage,
          new_stage: stage,
        },
      });

    if (historyError) {
      console.error("Recruitment stage history error:", historyError);
    }

    await logHrAuditEvent({
      actorUserId: guard.context.userId,
      eventType: "recruitment_candidate_stage_changed",
      module: "recruitment.candidates",
      action: "edit",
      metadata: {
        candidateId: id,
        previousStage: cand.stage,
        newStage: stage,
      },
    });

    return NextResponse.json({ success: true, candidate: data });
  }

    return NextResponse.json({ error: "Unsupported entity." }, { status: 400 });
  } catch (error) {
    console.error("Recruitment PATCH error:", error);
    return NextResponse.json(
      { error: "Failed to update recruitment record." },
      { status: 500 }
    );
  }
}
