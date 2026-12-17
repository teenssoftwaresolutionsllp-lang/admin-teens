import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function errorResponse(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return errorResponse(
        "Your session has expired. Please log in again.",
        401
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const query = await client.query(
          `
            SELECT
              ar.*,
              to_jsonb(e) AS employee
            FROM public.attendance_regularizations ar
            LEFT JOIN public.employees e
              ON e.id = ar.employee_id
            ORDER BY ar.created_at DESC
          `
        );

        return {
          status: 200,
          body: query.rows,
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Attendance regularization GET error:", error);

    return NextResponse.json(
      { error: "Unable to fetch attendance regularization requests." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return errorResponse(
        "Your session has expired. Please log in again.",
        401
      );
    }

    let body: Record<string, unknown>;

    try {
      const parsed = await request.json();

      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed)
      ) {
        return errorResponse("Invalid request body.", 400);
      }

      body = parsed as Record<string, unknown>;
    } catch {
      return errorResponse("Invalid request body.", 400);
    }

    const employeeId =
      typeof body.employeeId === "string" ? body.employeeId.trim() : "";
    const attendanceDate =
      typeof body.attendanceDate === "string"
        ? body.attendanceDate.trim()
        : "";
    const proposedCheckIn =
      typeof body.proposedCheckIn === "string"
        ? body.proposedCheckIn.trim()
        : "";
    const proposedCheckOut =
      typeof body.proposedCheckOut === "string"
        ? body.proposedCheckOut.trim()
        : "";
    const reason =
      typeof body.reason === "string" ? body.reason.trim() : "";

    if (
      !employeeId ||
      !attendanceDate ||
      !proposedCheckIn ||
      !proposedCheckOut ||
      !reason
    ) {
      return errorResponse("All fields are required.");
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const employeeQuery = UUID_REGEX.test(employeeId)
          ? await client.query(
              `
                SELECT id
                FROM public.employees
                WHERE id = $1
                LIMIT 1
              `,
              [employeeId]
            )
          : await client.query(
              `
                SELECT id
                FROM public.employees
                WHERE employee_id = $1
                LIMIT 1
              `,
              [employeeId]
            );

        const employee = employeeQuery.rows[0];

        if (!employee) {
          return {
            status: 404,
            body: { error: "Employee not found." },
          };
        }

        const insertQuery = await client.query(
          `
            WITH inserted AS (
              INSERT INTO public.attendance_regularizations (
                employee_id,
                attendance_date,
                proposed_check_in,
                proposed_check_out,
                reason,
                submitted_by
              )
              VALUES ($1, $2, $3, $4, $5, $6)
              RETURNING *
            )
            SELECT
              inserted.*,
              to_jsonb(e) AS employee
            FROM inserted
            LEFT JOIN public.employees e
              ON e.id = inserted.employee_id
          `,
          [
            employee.id,
            attendanceDate,
            proposedCheckIn,
            proposedCheckOut,
            reason,
            actorId,
          ]
        );

        return {
          status: 201,
          body: {
            success: true,
            regularization: insertQuery.rows[0],
          },
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Attendance regularization POST error:", error);

    return NextResponse.json(
      { error: "Unable to create attendance regularization request." },
      { status: 500 }
    );
  }
}
