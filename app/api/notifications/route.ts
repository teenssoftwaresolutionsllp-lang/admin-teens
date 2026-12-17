import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

const noCacheHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
  Expires: "0",
};

function jsonResponse(
  data: Record<string, unknown>,
  status = 200
) {
  return new NextResponse(JSON.stringify(data), {
    status,
    headers: noCacheHeaders,
  });
}

async function getEmployeeId(
  client: import("pg").PoolClient,
  actorId: string,
  email: string | null
): Promise<string | null> {
  const byUserId = await client.query<{ id: string }>(
    `
      SELECT id
      FROM public.employees
      WHERE user_id = $1
      LIMIT 1
    `,
    [actorId]
  );

  if (byUserId.rows[0]?.id) {
    return byUserId.rows[0].id;
  }

  if (!email) {
    return null;
  }

  const byEmail = await client.query<{ id: string }>(
    `
      SELECT id
      FROM public.employees
      WHERE email = $1
      LIMIT 1
    `,
    [email]
  );

  return byEmail.rows[0]?.id ?? null;
}

export async function GET(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return jsonResponse(
        {
          success: false,
          error: "Unauthorized",
          notifications: [],
          unreadCount: 0,
        },
        401
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query<{ email: string | null }>(
          `
            SELECT email
            FROM public.profiles
            WHERE id = $1
            LIMIT 1
          `,
          [actorId]
        );

        const email = profileResult.rows[0]?.email ?? null;

        const employeeId = await getEmployeeId(
          client,
          actorId,
          email
        );

        let reportingManager = false;

        if (employeeId) {
          const managerResult = await client.query<{
            is_reporting_manager: boolean | null;
          }>(
            `
              SELECT is_reporting_manager
              FROM public.employees
              WHERE id = $1
              LIMIT 1
            `,
            [employeeId]
          );

          reportingManager =
            managerResult.rows[0]?.is_reporting_manager === true;
        }

        const recipientResult = await client.query(
          `
            SELECT
              id,
              recipient_user_id,
              employee_id,
              title,
              message,
              type,
              is_read,
              created_at
            FROM public.notifications
            WHERE recipient_user_id = $1
              AND ($2::boolean OR type <> 'manager_leave')
            ORDER BY created_at DESC
            LIMIT 50
          `,
          [actorId, reportingManager]
        );

        let employeeRows: typeof recipientResult.rows = [];

        if (employeeId) {
          const employeeResult = await client.query(
            `
              SELECT
                id,
                recipient_user_id,
                employee_id,
                title,
                message,
                type,
                is_read,
                created_at
              FROM public.notifications
              WHERE employee_id = $1
                AND recipient_user_id IS NULL
              ORDER BY created_at DESC
              LIMIT 50
            `,
            [employeeId]
          );

          employeeRows = employeeResult.rows;
        }

        const uniqueRows = new Map(
          [
            ...recipientResult.rows,
            ...employeeRows,
          ].map((item) => [item.id, item])
        );

        const notifications = [...uniqueRows.values()]
          .sort(
            (a, b) =>
              new Date(b.created_at).getTime() -
              new Date(a.created_at).getTime()
          )
          .slice(0, 50)
          .map((item) => ({
            id: item.id,
            title: item.title,
            message: item.message,
            type: item.type ?? "info",
            time: item.created_at,
            created_at: item.created_at,
            read: Boolean(item.is_read),
            is_read: Boolean(item.is_read),
          }));

        const unreadCount = notifications.filter(
          (item) => !item.read
        ).length;

        return {
          status: 200,
          body: {
            success: true,
            notifications,
            unreadCount,
          },
        };
      }
    );

    return jsonResponse(result.body, result.status);
  } catch (error: unknown) {
    console.error("GET /api/notifications failed:", error);

    return jsonResponse(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to load notifications.",
        notifications: [],
        unreadCount: 0,
      },
      500
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return jsonResponse(
        {
          success: false,
          error: "Unauthorized",
        },
        401
      );
    }

    const requestBody = await request.text();

    let body: {
      notificationId?: string | number;
      id?: string | number;
      markAllAsRead?: boolean;
    } = {};

    if (requestBody.trim()) {
      try {
        body = JSON.parse(requestBody);
      } catch {
        return jsonResponse(
          {
            success: false,
            error: "Invalid request body.",
          },
          400
        );
      }
    }

    const requestedId = body.notificationId ?? body.id;

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query<{ email: string | null }>(
          `
            SELECT email
            FROM public.profiles
            WHERE id = $1
            LIMIT 1
          `,
          [actorId]
        );

        const employeeId = await getEmployeeId(
          client,
          actorId,
          profileResult.rows[0]?.email ?? null
        );

        if (
          requestedId !== undefined &&
          requestedId !== null
        ) {
          const notificationId = String(requestedId).trim();

          if (!notificationId) {
            return {
              status: 400,
              body: {
                success: false,
                error: "Invalid notification ID.",
              },
            };
          }

          const updated = await client.query(
            `
              UPDATE public.notifications
              SET is_read = true
              WHERE id = $1
                AND is_read = false
                AND (
                  recipient_user_id = $2
                  OR (
                    employee_id = $3
                    AND recipient_user_id IS NULL
                  )
                )
              RETURNING id
            `,
            [notificationId, actorId, employeeId]
          );

          if (updated.rows.length === 0) {
            const existing = await client.query(
              `
                SELECT id
                FROM public.notifications
                WHERE id = $1
                  AND (
                    recipient_user_id = $2
                    OR (
                      employee_id = $3
                      AND recipient_user_id IS NULL
                    )
                  )
                LIMIT 1
              `,
              [notificationId, actorId, employeeId]
            );

            if (existing.rows.length === 0) {
              return {
                status: 404,
                body: {
                  success: false,
                  error:
                    "Notification not found or you do not have permission to update it.",
                },
              };
            }
          }

          return {
            status: 200,
            body: {
              success: true,
              notificationId,
            },
          };
        }

        await client.query(
          `
            UPDATE public.notifications
            SET is_read = true
            WHERE recipient_user_id = $1
              AND is_read = false
          `,
          [actorId]
        );

        if (employeeId) {
          await client.query(
            `
              UPDATE public.notifications
              SET is_read = true
              WHERE employee_id = $1
                AND recipient_user_id IS NULL
                AND is_read = false
            `,
            [employeeId]
          );
        }

        return {
          status: 200,
          body: {
            success: true,
            message: "Notifications marked as read.",
          },
        };
      }
    );

    return jsonResponse(result.body, result.status);
  } catch (error: unknown) {
    console.error("PATCH /api/notifications failed:", error);

    return jsonResponse(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to mark notifications as read.",
      },
      500
    );
  }
}
