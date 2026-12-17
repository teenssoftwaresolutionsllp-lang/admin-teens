import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function errorResponse(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return errorResponse("Unauthorized", 401);
    }

    const { id } = await params;

    let body: Record<string, unknown>;

    try {
      const parsed = await request.json();

      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed)
      ) {
        return errorResponse("Invalid request body", 400);
      }

      body = parsed as Record<string, unknown>;
    } catch {
      return errorResponse("Invalid request body", 400);
    }

    const status =
      body.status === "approved" || body.status === "rejected"
        ? body.status
        : null;

    const rejectionReason =
      typeof body.rejectionReason === "string"
        ? body.rejectionReason.trim()
        : "";

    if (!status) {
      return errorResponse(
        "Status must be approved or rejected"
      );
    }

    if (status === "rejected" && !rejectionReason) {
      return errorResponse(
        "A rejection reason is required"
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const regularizationResult = await client.query(
          `
            SELECT
              id,
              employee_id,
              attendance_date,
              proposed_check_in,
              proposed_check_out,
              status
            FROM public.attendance_regularizations
            WHERE id = $1
            FOR UPDATE
          `,
          [id]
        );

        const regularization = regularizationResult.rows[0];

        if (!regularization) {
          return {
            status: 404,
            body: {
              success: false,
              error: "Regularization request not found",
            },
            employeeId: null,
          };
        }

        if (regularization.status !== "pending") {
          throw new Error(
            `Attendance regularization has already been ${regularization.status}`
          );
        }

        if (status === "approved") {
          const checkInDate = new Date(
            `${regularization.attendance_date}T${regularization.proposed_check_in}`
          );

          const checkOutDate = new Date(
            `${regularization.attendance_date}T${regularization.proposed_check_out}`
          );

          const totalHours = Number(
            (
              (checkOutDate.getTime() - checkInDate.getTime()) /
              (1000 * 60 * 60)
            ).toFixed(2)
          );

          await client.query(
            `
              INSERT INTO public.attendance_logs (
                employee_id,
                attendance_date,
                check_in_time,
                check_out_time,
                total_hours,
                status,
                is_late,
                is_regularized
              )
              VALUES ($1, $2, $3, $4, $5, 'present', false, true)
              ON CONFLICT (employee_id, attendance_date)
              DO UPDATE SET
                check_in_time = EXCLUDED.check_in_time,
                check_out_time = EXCLUDED.check_out_time,
                total_hours = EXCLUDED.total_hours,
                status = 'present',
                is_late = false,
                is_regularized = true,
                absence_marked_by = NULL,
                absence_marked_at = NULL,
                absence_reason = NULL
            `,
            [
              regularization.employee_id,
              regularization.attendance_date,
              checkInDate.toISOString(),
              checkOutDate.toISOString(),
              totalHours,
            ]
          );

          await client.query(
            `SELECT public.restore_leave_for_attendance_date($1::uuid, $2::date)`,
            [regularization.employee_id, regularization.attendance_date]
          );
        }

        await client.query(
          `
            UPDATE public.attendance_regularizations
            SET
              status = $1,
              reviewed_by = $2,
              reviewed_at = NOW(),
              rejection_reason = $3
            WHERE id = $4
          `,
          [
            status,
            actorId,
            rejectionReason || null,
            id,
          ]
        );

        if (regularization.employee_id) {
          try {
            await client.query("SAVEPOINT regularization_notification");

            await client.query(
              `
                INSERT INTO public.notifications (
                  employee_id,
                  title,
                  message,
                  type,
                  is_read
                )
                VALUES ($1, $2, $3, 'attendance_regularization', false)
              `,
              [
                regularization.employee_id,
                status === "approved"
                  ? "Attendance Regularization Approved"
                  : "Attendance Regularization Rejected",
                status === "approved"
                  ? "Your attendance regularization request has been approved."
                  : `Your attendance regularization request was rejected.${
                      rejectionReason
                        ? ` Reason: ${rejectionReason}`
                        : ""
                    }`,
              ]
            );

            await client.query(
              "RELEASE SAVEPOINT regularization_notification"
            );
          } catch (notificationError) {
            await client.query(
              "ROLLBACK TO SAVEPOINT regularization_notification"
            );
            await client.query(
              "RELEASE SAVEPOINT regularization_notification"
            );

            console.error(
              "Failed to create regularization notification:",
              notificationError
            );
          }
        }

        return {
          status: 200,
          body: { success: true },
          employeeId: regularization.employee_id,
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Internal server error";

    console.error("Attendance regularization review error:", error);

    return NextResponse.json(
      { error: message },
      { status: 500 }
    );
  }
}
