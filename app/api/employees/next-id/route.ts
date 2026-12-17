import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export async function GET(request: NextRequest) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }

  try {
    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query<{ role: string }>(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const role = profileResult.rows[0]?.role;

        if (!["hr", "ceo"].includes(role ?? "")) {
          return {
            status: 403,
            body: { error: "Not authorized to generate employee IDs." },
          };
        }

        const employeesResult = await client.query<{
          employee_id: string | null;
        }>(
          `SELECT employee_id
           FROM public.employees
           WHERE employee_id LIKE 'TN%'`
        );

        const numbers = employeesResult.rows
          .map((employee) => {
            const match = employee.employee_id?.match(/^TN(\d+)$/);
            return match ? Number(match[1]) : null;
          })
          .filter((number): number is number => number !== null);

        const nextNumber =
          numbers.length > 0 ? Math.max(...numbers) + 1 : 5000;

        return {
          status: 200,
          body: { employee_id: `TN${nextNumber}` },
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "";

    if (message.startsWith("Unauthorized:")) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    console.error("Error generating employee ID:", error);

    return NextResponse.json(
      { error: "Failed to generate employee ID." },
      { status: 500 }
    );
  }
}
