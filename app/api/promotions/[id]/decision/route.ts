import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";

type RouteContext = { params: Promise<{ id: string }> };

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(request: NextRequest, context: RouteContext) {
  const token = request.cookies.get("hrms_access_token")?.value;
  if (!token) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: "Promotion ID is invalid." }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const decision = String(body.decision ?? "").toLowerCase();
  if (!["approved", "rejected"].includes(decision)) {
    return NextResponse.json({ error: "Decision must be approved or rejected." }, { status: 400 });
  }

  const rejectionReason = String(body.rejection_reason ?? "").trim();
  if (decision === "rejected" && !rejectionReason) {
    return NextResponse.json({ error: "A rejection reason is required." }, { status: 400 });
  }

  try {
    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const profile = await client.query(
        `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
        [actorId]
      );
      if (String(profile.rows[0]?.role ?? "").toLowerCase() !== "ceo") {
        return { status: 403, body: { error: "Only the CEO can approve or reject promotions." } };
      }

      const promotionResult = await client.query(
        `SELECT id, status, created_by, employee_id, effective_date,
                new_designation_name
         FROM public.employee_promotions
         WHERE id = $1
         FOR UPDATE`,
        [id]
      );
      const promotion = promotionResult.rows[0];

      if (!promotion) {
        return { status: 404, body: { error: "Promotion request not found." } };
      }
      if (promotion.status !== "pending") {
        return { status: 409, body: { error: "Only pending promotion requests can be decided." } };
      }
      if (promotion.created_by === actorId) {
        return {
          status: 403,
          body: { error: "You cannot approve or reject a promotion request you created." },
        };
      }

      const updatedResult = await client.query(
        `UPDATE public.employee_promotions
         SET status = $2,
             approved_by = CASE WHEN $2 = 'approved' THEN $3 ELSE approved_by END,
             approved_at = CASE WHEN $2 = 'approved' THEN now() ELSE approved_at END,
             rejection_reason = CASE WHEN $2 = 'rejected' THEN $4 ELSE NULL END,
             updated_at = now()
         WHERE id = $1 AND status = 'pending'
         RETURNING *`,
        [id, decision, actorId, decision === "rejected" ? rejectionReason : null]
      );

      const updated = updatedResult.rows[0];
      if (!updated) {
        return { status: 409, body: { error: "This promotion was already processed. Refresh and try again." } };
      }

      const assignments = decision === "approved"
        ? await client.query(
            `UPDATE public.hr_role_assignments
             SET status = 'active', approved_by = $2, updated_at = now()
             WHERE promotion_id = $1 AND status = 'pending'
             RETURNING id, hr_role`,
            [id, actorId]
          )
        : await client.query(
            `UPDATE public.hr_role_assignments
             SET status = 'revoked', revoked_by = $2, revoked_at = now(),
                 revoke_reason = $3, updated_at = now()
             WHERE promotion_id = $1 AND status = 'pending'
             RETURNING id, hr_role`,
            [id, actorId, rejectionReason]
          );

      if (assignments.rows.length) {
        await client.query(
          `INSERT INTO public.hr_permission_audit_logs
            (actor_user_id, target_employee_id, event_type, metadata)
           VALUES ($1,$2,$3,$4::jsonb)`,
          [
            actorId,
            promotion.employee_id,
            decision === "approved" ? "promotion_assignments_activated" : "promotion_assignments_revoked",
            JSON.stringify({
              promotionId: id,
              assignments: assignments.rows.map((a) => ({ id: a.id, hrRole: a.hr_role })),
            }),
          ]
        );
      }

      // Notifications are part of the same transaction so the decision
      // and its notifications remain consistent.
      const hrTitle = decision === "approved" ? "Promotion Approved" : "Promotion Rejected";
      const hrMessage = decision === "approved"
        ? `Your promotion request for ${updated.new_designation_name} has been approved by the CEO.`
        : `Your promotion request for ${updated.new_designation_name} has been rejected by the CEO. Reason: ${rejectionReason}`;

      if (promotion.created_by) {
        await client.query(
          `INSERT INTO public.notifications
            (employee_id, recipient_user_id, title, message, type, is_read)
           VALUES ($1,$2,$3,$4,'promotion',FALSE)`,
          [promotion.employee_id, promotion.created_by, hrTitle, hrMessage]
        );
      }

      if (decision === "approved") {
        const employeeResult = await client.query(
          `SELECT id, user_id FROM public.employees WHERE id = $1`,
          [promotion.employee_id]
        );
        const employee = employeeResult.rows[0];

        if (employee?.user_id) {
          const effectiveDate = new Intl.DateTimeFormat("en-IN", {
            day: "2-digit",
            month: "long",
            year: "numeric",
            timeZone: "Asia/Kolkata",
          }).format(new Date(`${String(promotion.effective_date).slice(0, 10)}T00:00:00+05:30`));

          await client.query(
            `INSERT INTO public.notifications
              (employee_id, recipient_user_id, title, message, type, is_read)
             VALUES ($1,$2,'Promotion Approved',$3,'promotion',FALSE)`,
            [
              employee.id,
              employee.user_id,
              `Your promotion to ${updated.new_designation_name} has been approved. Your new designation and revised salary will be effective from ${effectiveDate}.`,
            ]
          );
        }
      }

      return {
        status: 200,
        body: {
          success: true,
          message: decision === "approved"
            ? "Promotion approved. It will take effect on its effective date."
            : "Promotion rejected successfully.",
          promotion: updated,
        },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("[Promotion Decision]", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Failed to process promotion decision." }, { status: 500 });
  }
}
