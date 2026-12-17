import { NextRequest, NextResponse } from "next/server";
import type { PoolClient } from "pg";

import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type HolidayScope = "company" | "project";

interface AffectedEmployee {
  id: string;
  user_id: string | null;
  project_id: string | null;
  retained_project_id: string | null;
  status: string | null;
  joining_date: string | null;
  planned_last_working_date: string | null;
}

interface EmergencyHolidayRow {
  id: string;
  holiday_date: string;
  title: string;
  reason: string | null;
  scope: HolidayScope;
  project_id: string | null;
  status: string;
  holiday_type?: string;
  created_at?: string;
}

function isValidDate(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value
  );
}

function isEligibleOnDate(
  employee: AffectedEmployee,
  holidayDate: string
): boolean {
  if (!["active", "on_notice"].includes(employee.status ?? "")) {
    return false;
  }

  if (
    employee.joining_date &&
    employee.joining_date > holidayDate
  ) {
    return false;
  }

  if (
    employee.planned_last_working_date &&
    employee.planned_last_working_date < holidayDate
  ) {
    return false;
  }

  return true;
}

async function authorizeHrOrCeo(
  client: PoolClient,
  actorId: string
): Promise<boolean> {
  const result = await client.query<{ role: string }>(
    `
      SELECT role
      FROM public.profiles
      WHERE id = $1
      LIMIT 1
    `,
    [actorId]
  );

  const role = String(result.rows[0]?.role ?? "").toLowerCase();

  return role === "hr" || role === "ceo";
}

async function getAffectedEmployees(
  client: PoolClient,
  holiday: Pick<
    EmergencyHolidayRow,
    "holiday_date" | "scope" | "project_id"
  >
): Promise<AffectedEmployee[]> {
  const result = await client.query<AffectedEmployee>(
    `
      SELECT
        id::text AS id,
        user_id::text AS user_id,
        project_id::text AS project_id,
        retained_project_id::text AS retained_project_id,
        status,
        joining_date::text AS joining_date,
        planned_last_working_date::text AS planned_last_working_date
      FROM public.employees
      WHERE status IN ('active', 'on_notice')
        AND (
          joining_date IS NULL
          OR joining_date <= $1::date
        )
        AND (
          planned_last_working_date IS NULL
          OR planned_last_working_date >= $1::date
        )
        AND (
          $2::text = 'company'
          OR COALESCE(project_id, retained_project_id) = $3::uuid
        )
    `,
    [
      holiday.holiday_date,
      holiday.scope,
      holiday.project_id,
    ]
  );

  return result.rows.filter((employee) =>
    isEligibleOnDate(employee, holiday.holiday_date)
  );
}

async function notifyEmployees(
  client: PoolClient,
  employees: AffectedEmployee[],
  title: string,
  message: string
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;

  for (const employee of employees) {
    await client.query("SAVEPOINT emergency_notification_item");

    try {
      const existing = await client.query(
        `
          SELECT id
          FROM public.notifications
          WHERE employee_id = $1
            AND title = $2
            AND message = $3
          LIMIT 1
        `,
        [employee.id, title, message]
      );

      if (existing.rows.length > 0) {
        await client.query(
          "RELEASE SAVEPOINT emergency_notification_item"
        );
        continue;
      }

      await client.query(
        `
          INSERT INTO public.notifications (
            employee_id,
            recipient_user_id,
            title,
            message,
            type,
            is_read
          )
          VALUES ($1, $2, $3, $4, 'emergency_holiday', false)
        `,
        [
          employee.id,
          employee.user_id,
          title,
          message,
        ]
      );

      await client.query(
        "RELEASE SAVEPOINT emergency_notification_item"
      );

      sent += 1;
    } catch (error) {
      await client.query(
        "ROLLBACK TO SAVEPOINT emergency_notification_item"
      );
      await client.query(
        "RELEASE SAVEPOINT emergency_notification_item"
      );

      failed += 1;

      console.error(
        "Emergency holiday notification failed:",
        error instanceof Error ? error.message : error
      );
    }
  }

  return { sent, failed };
}

function getErrorCode(error: unknown): string | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }

  return undefined;
}

async function getAuthorizedAccessToken(
  request: NextRequest
): Promise<string | null> {
  const accessToken =
    request.cookies.get("hrms_access_token")?.value;

  if (
    !accessToken ||
    !(await verifyCognitoAccessToken(accessToken))
  ) {
    return null;
  }

  return accessToken;
}

// =========================================================
// CREATE EMERGENCY HOLIDAY
// =========================================================

export async function POST(request: NextRequest) {
  try {
    const accessToken = await getAuthorizedAccessToken(request);

    if (!accessToken) {
      return NextResponse.json(
        { error: "Unauthorized." },
        { status: 401 }
      );
    }

    const body = await request.json();

    const holidayDate = body.holiday_date;

    const title =
      typeof body.title === "string"
        ? body.title.trim()
        : "";

    const reason =
      typeof body.reason === "string"
        ? body.reason.trim()
        : "";

    const scope = body.scope as HolidayScope;

    if (!isValidDate(holidayDate)) {
      return NextResponse.json(
        { error: "Please provide a valid holiday date." },
        { status: 400 }
      );
    }

    if (!title || title.length > 150) {
      return NextResponse.json(
        {
          error: "Holiday title must contain 1–150 characters.",
        },
        { status: 400 }
      );
    }

    if (!reason || reason.length > 1000) {
      return NextResponse.json(
        {
          error:
            "Reason is required and must not exceed 1000 characters.",
        },
        { status: 400 }
      );
    }

    if (!["company", "project"].includes(scope)) {
      return NextResponse.json(
        { error: "Invalid holiday scope." },
        { status: 400 }
      );
    }

    let projectIds: string[] = [];

    if (scope === "project") {
      if (!Array.isArray(body.project_ids)) {
        return NextResponse.json(
          { error: "Select at least one project." },
          { status: 400 }
        );
      }

      const selectedProjectIds: string[] =
        body.project_ids.filter(
          (id: unknown): id is string =>
            typeof id === "string" &&
            id.trim().length > 0
        );

      projectIds = Array.from(new Set(selectedProjectIds));

      if (
        projectIds.length === 0 ||
        projectIds.some((id) => !isValidUuid(id))
      ) {
        return NextResponse.json(
          { error: "Select at least one valid project." },
          { status: 400 }
        );
      }
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const authorized = await authorizeHrOrCeo(
          client,
          actorId
        );

        if (!authorized) {
          return {
            status: 403,
            body: {
              error:
                "Only HR and CEO can manage emergency holidays.",
            },
          };
        }

        if (scope === "project") {
          const projects = await client.query(
            `
              SELECT id
              FROM public.projects
              WHERE id = ANY($1::uuid[])
            `,
            [projectIds]
          );

          if (projects.rows.length !== projectIds.length) {
            return {
              status: 400,
              body: {
                error:
                  "One or more selected projects are invalid.",
              },
            };
          }
        }

        const rowsToInsert =
          scope === "company"
            ? [null]
            : projectIds;

        const createdRows: EmergencyHolidayRow[] = [];

        await client.query(
          "SAVEPOINT emergency_holiday_insert"
        );

        try {
          for (const projectId of rowsToInsert) {
            const insertResult =
              await client.query<EmergencyHolidayRow>(
                `
                  INSERT INTO public.holidays (
                    calendar_id,
                    holiday_date,
                    title,
                    is_optional,
                    is_working_day,
                    holiday_type,
                    scope,
                    project_id,
                    reason,
                    status,
                    created_by
                  )
                  VALUES (
                    NULL,
                    $1::date,
                    $2,
                    false,
                    false,
                    'emergency',
                    $3,
                    $4::uuid,
                    $5,
                    'active',
                    $6::uuid
                  )
                  RETURNING
                    id::text AS id,
                    holiday_date::text AS holiday_date,
                    title,
                    reason,
                    scope,
                    project_id::text AS project_id,
                    status
                `,
                [
                  holidayDate,
                  title,
                  scope,
                  projectId,
                  reason,
                  actorId,
                ]
              );

            if (insertResult.rows[0]) {
              createdRows.push(insertResult.rows[0]);
            }
          }

          await client.query(
            "RELEASE SAVEPOINT emergency_holiday_insert"
          );
        } catch (error) {
          await client.query(
            "ROLLBACK TO SAVEPOINT emergency_holiday_insert"
          );
          await client.query(
            "RELEASE SAVEPOINT emergency_holiday_insert"
          );

          if (getErrorCode(error) === "23505") {
            return {
              status: 409,
              body: {
                error:
                  "An emergency holiday already exists for this date and scope. Review the existing entry first.",
              },
            };
          }

          throw error;
        }

        const notificationResults = [];

        for (const holiday of createdRows) {
          await client.query(
            "SAVEPOINT emergency_notification_batch"
          );

          try {
            const affected = await getAffectedEmployees(
              client,
              holiday
            );

            const notification = await notifyEmployees(
              client,
              affected,
              "Emergency Holiday Declared",
              `${holiday.title} has been declared as an emergency holiday for ${holiday.holiday_date}. Reason: ${holiday.reason || "Not provided"}.`
            );

            await client.query(
              "RELEASE SAVEPOINT emergency_notification_batch"
            );

            notificationResults.push({
              holiday_id: holiday.id,
              affected_employees: affected.length,
              ...notification,
            });
          } catch (error) {
            await client.query(
              "ROLLBACK TO SAVEPOINT emergency_notification_batch"
            );
            await client.query(
              "RELEASE SAVEPOINT emergency_notification_batch"
            );

            console.error(
              "Emergency holiday notification processing failed:",
              error
            );

            return {
              status: 500,
              body: {
                error:
                  "Emergency holiday was created, but affected employees could not be notified. Please review notifications.",
              },
            };
          }
        }

        return {
          status: 200,
          body: {
            success: true,
            holidays: createdRows,
            notifications: notificationResults,
          },
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
    });
  } catch (error) {
    console.error(
      "Emergency holiday creation failed:",
      error
    );

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to create emergency holiday.",
      },
      { status: 500 }
    );
  }
}

// =========================================================
// CANCEL EMERGENCY HOLIDAY
// =========================================================

export async function PATCH(request: NextRequest) {
  try {
    const accessToken = await getAuthorizedAccessToken(request);

    if (!accessToken) {
      return NextResponse.json(
        { error: "Unauthorized." },
        { status: 401 }
      );
    }

    const body = await request.json();

    const holidayId =
      typeof body.id === "string"
        ? body.id.trim()
        : "";

    if (!holidayId || !isValidUuid(holidayId)) {
      return NextResponse.json(
        {
          error: "A valid emergency holiday ID is required.",
        },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const authorized = await authorizeHrOrCeo(
          client,
          actorId
        );

        if (!authorized) {
          return {
            status: 403,
            body: {
              error:
                "Only HR and CEO can manage emergency holidays.",
            },
          };
        }

        const loadResult =
          await client.query<EmergencyHolidayRow>(
            `
              SELECT
                id::text AS id,
                holiday_date::text AS holiday_date,
                title,
                reason,
                scope,
                project_id::text AS project_id,
                status,
                holiday_type
              FROM public.holidays
              WHERE id = $1::uuid
                AND holiday_type = 'emergency'
              FOR UPDATE
            `,
            [holidayId]
          );

        const holiday = loadResult.rows[0];

        if (!holiday) {
          return {
            status: 404,
            body: {
              error: "Emergency holiday not found.",
            },
          };
        }

        if (holiday.status === "cancelled") {
          return {
            status: 409,
            body: {
              error:
                "This emergency holiday is already cancelled.",
            },
          };
        }

        const updateResult =
          await client.query<EmergencyHolidayRow>(
            `
              UPDATE public.holidays
              SET
                status = 'cancelled',
                cancelled_by = $2::uuid,
                cancelled_at = NOW()
              WHERE id = $1::uuid
                AND status = 'active'
              RETURNING
                id::text AS id,
                holiday_date::text AS holiday_date,
                title,
                reason,
                scope,
                project_id::text AS project_id,
                holiday_type,
                status,
                created_at::text AS created_at
            `,
            [holidayId, actorId]
          );

        const updated = updateResult.rows[0];

        if (!updated) {
          return {
            status: 409,
            body: {
              error: "The holiday was already cancelled.",
            },
          };
        }

        await client.query(
          "SAVEPOINT emergency_notification_batch"
        );

        try {
          const affected = await getAffectedEmployees(
            client,
            holiday
          );

          const notification = await notifyEmployees(
            client,
            affected,
            "Emergency Holiday Cancelled",
            `The emergency holiday "${holiday.title}" scheduled for ${holiday.holiday_date} has been cancelled. Normal attendance rules apply.`
          );

          await client.query(
            "RELEASE SAVEPOINT emergency_notification_batch"
          );

          return {
            status: 200,
            body: {
              success: true,
              holiday: updated,
              affected_employees: affected.length,
              notifications: notification,
            },
          };
        } catch (error) {
          await client.query(
            "ROLLBACK TO SAVEPOINT emergency_notification_batch"
          );
          await client.query(
            "RELEASE SAVEPOINT emergency_notification_batch"
          );

          console.error(
            "Emergency holiday cancellation notification processing failed:",
            error
          );

          return {
            status: 500,
            body: {
              error:
                "Emergency holiday was cancelled, but affected employees could not be notified. Please review notifications.",
            },
          };
        }
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
    });
  } catch (error) {
    console.error(
      "Emergency holiday cancellation failed:",
      error
    );

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to cancel emergency holiday.",
      },
      { status: 500 }
    );
  }
}
