import { NextRequest, NextResponse } from "next/server";
import type { PoolClient } from "pg";

import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type EmployeeRow = {
  id: string;
  employee_id: string | null;
  user_id: string | null;
  reporting_manager_id: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  status: string | null;
};

type ApiResult = {
  status: number;
  body: Record<string, unknown>;
};

function getIndiaToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const year = parts.find((part) => part.type === "year")!.value;
  const month = parts.find((part) => part.type === "month")!.value;
  const day = parts.find((part) => part.type === "day")!.value;

  return `${year}-${month}-${day}`;
}

async function getAuthenticatedEmployee(
  client: PoolClient,
  actorId: string
): Promise<
  | { employee: EmployeeRow }
  | { error: string; status: number }
> {
  const result = await client.query<EmployeeRow>(
    `SELECT
       id,
       employee_id,
       user_id,
       reporting_manager_id,
       first_name,
       last_name,
       email,
       status
     FROM public.employees
     WHERE user_id = $1
     LIMIT 2`,
    [actorId]
  );

  if (result.rows.length > 1) {
    return {
      error: "Multiple employee accounts found. Please contact HR.",
      status: 409,
    };
  }

  const employee = result.rows[0];

  if (!employee) {
    return {
      error: "Employee account not found. Please contact HR.",
      status: 403,
    };
  }

  const employeeStatus = String(employee.status ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");

  if (!["active", "on_notice"].includes(employeeStatus)) {
    return {
      error: `Your employee account is '${employeeStatus || "not active"}'. Please contact HR.`,
      status: 403,
    };
  }

  return { employee };
}

// GET: Fetch the authenticated employee's WFH requests.
export async function GET(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in again." },
        { status: 401 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId): Promise<ApiResult> => {
        const employeeResult = await getAuthenticatedEmployee(
          client,
          actorId
        );

        if ("error" in employeeResult) {
          return {
            status: employeeResult.status,
            body: { error: employeeResult.error },
          };
        }

        const { employee } = employeeResult;

        const requestsResult = await client.query(
          `SELECT *
           FROM public.wfh_requests
           WHERE employee_id = $1
           ORDER BY request_date DESC, created_at DESC`,
          [employee.id]
        );

        return {
          status: 200,
          body: { requests: requestsResult.rows },
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
        Pragma: "no-cache",
        Expires: "0",
      },
    });
  } catch (error) {
    console.error("WFH GET error:", error);

    return NextResponse.json(
      { error: "Internal server error." },
      { status: 500 }
    );
  }
}

// POST: Create a WFH request and notify the assigned reporting manager.
export async function POST(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in again." },
        { status: 401 }
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const payload = body as {
      request_date?: unknown;
      reason?: unknown;
    };

    const requestDate =
      typeof payload.request_date === "string"
        ? payload.request_date.trim()
        : "";

    const reason =
      typeof payload.reason === "string"
        ? payload.reason.trim()
        : "";

    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestDate)) {
      return NextResponse.json(
        { error: "Please provide a valid WFH date." },
        { status: 400 }
      );
    }

    const [year, month, day] = requestDate.split("-").map(Number);
    const parsedDate = new Date(Date.UTC(year, month - 1, day));

    const isValidCalendarDate =
      parsedDate.getUTCFullYear() === year &&
      parsedDate.getUTCMonth() === month - 1 &&
      parsedDate.getUTCDate() === day;

    if (!isValidCalendarDate) {
      return NextResponse.json(
        { error: "Please provide a valid calendar date." },
        { status: 400 }
      );
    }

    if (requestDate < getIndiaToday()) {
      return NextResponse.json(
        { error: "WFH requests cannot be submitted for past dates." },
        { status: 400 }
      );
    }

    if (!reason || reason.length < 5) {
      return NextResponse.json(
        { error: "Please provide a reason of at least 5 characters." },
        { status: 400 }
      );
    }

    if (reason.length > 1000) {
      return NextResponse.json(
        { error: "Reason cannot exceed 1000 characters." },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId): Promise<ApiResult> => {
        const employeeResult = await getAuthenticatedEmployee(
          client,
          actorId
        );

        if ("error" in employeeResult) {
          return {
            status: employeeResult.status,
            body: { error: employeeResult.error },
          };
        }

        const { employee } = employeeResult;

        if (!employee.reporting_manager_id) {
          return {
            status: 400,
            body: {
              error:
                "No reporting manager is assigned to your account. Please contact HR.",
            },
          };
        }

        const managerResult = await client.query<{
          id: string;
          user_id: string | null;
          first_name: string | null;
          last_name: string | null;
        }>(
          `SELECT id, user_id, first_name, last_name
           FROM public.employees
           WHERE id = $1
           LIMIT 1`,
          [employee.reporting_manager_id]
        );

        const manager = managerResult.rows[0];

        if (!manager || !manager.user_id) {
          return {
            status: 400,
            body: {
              error:
                "Your reporting manager does not have a linked user account. Please contact HR.",
            },
          };
        }

        let createdRequest: Record<string, unknown>;

        await client.query("SAVEPOINT wfh_request_insert");

        try {
          const insertResult = await client.query(
            `INSERT INTO public.wfh_requests (
               employee_id,
               request_date,
               reason,
               status
             )
             VALUES ($1, $2, $3, 'pending_manager')
             RETURNING *`,
            [employee.id, requestDate, reason]
          );

          createdRequest = insertResult.rows[0];
          await client.query("RELEASE SAVEPOINT wfh_request_insert");
        } catch (error) {
          const databaseError = error as { code?: string };

          await client.query("ROLLBACK TO SAVEPOINT wfh_request_insert");
          await client.query("RELEASE SAVEPOINT wfh_request_insert");

          if (databaseError.code === "23505") {
            return {
              status: 409,
              body: {
                error: "You already have a WFH request for this date.",
              },
            };
          }

          console.error("WFH request creation failed:", error);

          return {
            status: 500,
            body: { error: "Unable to submit WFH request." },
          };
        }

        const employeeName =
          `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim() ||
          employee.employee_id ||
          "An employee";

        let notificationSent = false;

        try {
          await client.query("SAVEPOINT wfh_manager_notification");

          await client.query(
            `INSERT INTO public.notifications (
               recipient_user_id,
               employee_id,
               title,
               message,
               type,
               is_read
             )
             VALUES ($1, $2, $3, $4, 'manager_wfh', false)`,
            [
              manager.user_id,
              employee.id,
              "New WFH Request - Manager Review",
              `${employeeName} has submitted a Work From Home request for ${requestDate}. Please review it.`,
            ]
          );

          await client.query(
            "RELEASE SAVEPOINT wfh_manager_notification"
          );

          notificationSent = true;
        } catch (notificationError) {
          await client.query(
            "ROLLBACK TO SAVEPOINT wfh_manager_notification"
          );
          await client.query(
            "RELEASE SAVEPOINT wfh_manager_notification"
          );

          console.error(
            "WFH manager notification failed:",
            notificationError
          );
        }

        return {
          status: 201,
          body: {
            success: true,
            message:
              "WFH request submitted successfully and sent to your reporting manager.",
            request: createdRequest,
            notificationSent,
          },
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("WFH POST error:", error);

    return NextResponse.json(
      { error: "Internal server error." },
      { status: 500 }
    );
  }
}
