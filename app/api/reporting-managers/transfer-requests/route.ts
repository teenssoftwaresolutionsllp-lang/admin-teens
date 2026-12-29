import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const operational = (status: unknown) =>
  ["active", "on_notice"].includes(String(status ?? "").toLowerCase().replace(/\s+/g, "_"));

export async function PATCH(request: NextRequest) {
  try {
    const token = request.cookies.get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid request body." }, { status: 400 });
    }

    const requestId = typeof body.requestId === "string" ? body.requestId.trim() : "";
    const decision = body.decision;
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : null;

    if (!UUID_RE.test(requestId) || !["approve", "reject"].includes(decision)) {
      return NextResponse.json({
        success: false,
        error: "requestId and a valid decision are required.",
      }, { status: 400 });
    }

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const profile = await client.query(
        `SELECT role FROM public.profiles WHERE id = $1`,
        [actorId]
      );
      if (!["hr", "ceo"].includes(String(profile.rows[0]?.role ?? "").toLowerCase())) {
        return { status: 403, body: { success: false, error: "Only HR and CEO can review transfer requests." } };
      }

      const transferResult = await client.query(
        `SELECT id, employee_id, from_manager_id, to_manager_id, requested_by, status
         FROM public.reporting_manager_transfer_requests
         WHERE id = $1
         FOR UPDATE`,
        [requestId]
      );
      const transfer = transferResult.rows[0];

      if (!transfer) {
        return { status: 404, body: { success: false, error: "Transfer request not found." } };
      }
      if (transfer.status !== "pending") {
        return { status: 409, body: { success: false, error: "This transfer request has already been reviewed." } };
      }

      if (decision === "reject") {
        await client.query(
          `UPDATE public.reporting_manager_transfer_requests
           SET status = 'rejected',
               reviewed_by = $2,
               reviewed_at = now(),
               review_note = $3
           WHERE id = $1 AND status = 'pending'`,
          [requestId, actorId, note]
        );

        if (transfer.requested_by) {
          await client.query(
            `INSERT INTO public.notifications
             (recipient_user_id, employee_id, title, message, type, is_read)
             VALUES ($1, $2, $3, $4, $5, false)`,
            [
              transfer.requested_by,
              transfer.employee_id,
              "Reporting Manager Transfer Rejected",
              note || "Your reporting manager transfer request was rejected.",
              "general",
            ]
          );
        }

        return {
          status: 200,
          body: { success: true, message: "Transfer request rejected." },
        };
      }

      const employeeResult = await client.query(
        `SELECT id, user_id, first_name, last_name, status, reporting_manager_id
         FROM public.employees
         WHERE id = $1
         FOR UPDATE`,
        [transfer.employee_id]
      );
      const employee = employeeResult.rows[0];

      const managerResult = await client.query(
        `SELECT id, user_id, first_name, last_name, status, is_reporting_manager
         FROM public.employees
         WHERE id = $1
         FOR UPDATE`,
        [transfer.to_manager_id]
      );
      const newManager = managerResult.rows[0];

      if (!employee || !newManager) {
        return { status: 404, body: { success: false, error: "Employee or new reporting manager not found." } };
      }
      if (!operational(employee.status)) {
        return { status: 400, body: { success: false, error: "Only active or on-notice employees can be transferred." } };
      }
      if (String(employee.reporting_manager_id ?? "") !== String(transfer.from_manager_id ?? "")) {
        return {
          status: 409,
          body: {
            success: false,
            error: "The employee's reporting manager changed after this request was submitted. Refresh and review again.",
          },
        };
      }
      if (!operational(newManager.status) || newManager.is_reporting_manager !== true || !newManager.user_id) {
        return { status: 400, body: { success: false, error: "Selected reporting manager is not active or authorized." } };
      }
      if (employee.id === newManager.id) {
        return { status: 400, body: { success: false, error: "An employee cannot report to themselves." } };
      }

      // Walk upward from the proposed manager; the employee must not appear in that chain.
      const cycleResult = await client.query(
        `WITH RECURSIVE manager_chain AS (
           SELECT e.id, e.reporting_manager_id, ARRAY[e.id]::uuid[] AS path, false AS cycle
           FROM public.employees e
           WHERE e.id = $1
           UNION ALL
           SELECT parent.id,
                  parent.reporting_manager_id,
                  chain.path || parent.id,
                  parent.id = ANY(chain.path)
           FROM manager_chain chain
           JOIN public.employees parent ON parent.id = chain.reporting_manager_id
           WHERE NOT chain.cycle
             AND cardinality(chain.path) < 101
         )
         SELECT
           COALESCE(bool_or(id = $2), false) AS creates_cycle,
           COALESCE(bool_or(cycle), false) AS existing_cycle,
           COALESCE(bool_or(cardinality(path) >= 101), false) AS depth_exceeded
         FROM manager_chain`,
        [newManager.id, employee.id]
      );

      const cycle = cycleResult.rows[0];
      if (cycle.creates_cycle || cycle.existing_cycle || cycle.depth_exceeded) {
        return {
          status: 400,
          body: { success: false, error: "This transfer would create or encounter a circular reporting structure." },
        };
      }

      const previousManagerId = employee.reporting_manager_id;

      await client.query(
        `UPDATE public.employees
         SET reporting_manager_id = $2
         WHERE id = $1`,
        [employee.id, newManager.id]
      );

      await client.query(
        `UPDATE public.reporting_manager_transfer_requests
         SET status = 'approved',
             reviewed_by = $2,
             reviewed_at = now(),
             review_note = $3
         WHERE id = $1 AND status = 'pending'`,
        [requestId, actorId, note]
      );

      await client.query(
        `INSERT INTO public.reporting_manager_history
         (employee_id, previous_manager_id, new_manager_id, action, changed_by, note)
         VALUES ($1, $2, $3, 'transfer_approved', $4, $5)`,
        [employee.id, previousManagerId, newManager.id, actorId, note]
      );

      const notifications = new Map<string, { recipient: string; title: string; message: string }>();
      const addNotification = (recipient: unknown, title: string, message: string) => {
        if (typeof recipient === "string" && UUID_RE.test(recipient)) {
          notifications.set(recipient, { recipient, title, message });
        }
      };

      addNotification(
        newManager.user_id,
        "Transfer Request Approved",
        `${employee.first_name} ${employee.last_name} has been transferred to your team.`
      );
      addNotification(
        transfer.requested_by,
        "Reporting Manager Transfer Approved",
        `${employee.first_name} ${employee.last_name}'s reporting manager transfer was approved.`
      );
      addNotification(
        employee.user_id,
        "Reporting Manager Updated",
        `Your reporting manager has been changed to ${newManager.first_name} ${newManager.last_name}.`
      );

      if (previousManagerId && previousManagerId !== newManager.id) {
        const previousManagerResult = await client.query(
          `SELECT user_id FROM public.employees WHERE id = $1`,
          [previousManagerId]
        );
        addNotification(
          previousManagerResult.rows[0]?.user_id,
          "Team Member Transferred",
          `${employee.first_name} ${employee.last_name} has been transferred to another reporting manager.`
        );
      }

      for (const notification of notifications.values()) {
        await client.query(
          `INSERT INTO public.notifications
           (recipient_user_id, employee_id, title, message, type, is_read)
           VALUES ($1, $2, $3, $4, $5, false)`,
          [
            notification.recipient,
            employee.id,
            notification.title,
            notification.message,
            notification.title === "Transfer Request Approved" ? "manager_assignment" : notification.title === "Team Member Transferred" ? "manager_unassignment" : "general",
          ]
        );
      }

      return {
        status: 200,
        body: { success: true, message: "Reporting manager transfer approved." },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Reporting manager transfer PATCH error:", error);
    return NextResponse.json({
      success: false,
      error: "Failed to review reporting manager transfer.",
    }, { status: 500 });
  }
}
