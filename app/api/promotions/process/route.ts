import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";

function indiaDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export async function GET(request: NextRequest) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const actorResult = await client.query(
          `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
          [actorId]
        );

        const role = String(actorResult.rows[0]?.role || "").toLowerCase();

        if (!["hr", "ceo"].includes(role)) {
          return {
            status: 403,
            body: { error: "Only HR or CEO can process promotions." },
          };
        }

        const today = indiaDate();

        const promotionsResult = await client.query(
          `SELECT
             p.id,
             p.employee_id,
             p.old_designation,
             p.new_designation_name,
             p.old_monthly_ctc,
             p.new_annual_ctc,
             p.effective_date,
             p.status,
             p.created_at,
             e.employee_id AS employee_code,
             e.first_name,
             e.last_name,
             e.email,
             e.department_id,
             d.name AS department_name
           FROM public.employee_promotions p
           JOIN public.employees e ON e.id = p.employee_id
           LEFT JOIN public.departments d ON d.id = e.department_id
           WHERE p.status = 'approved'
             AND p.effective_date <= $1::date
           ORDER BY p.effective_date ASC, p.created_at ASC`,
          [today]
        );

        return {
          status: 200,
          body: {
            success: true,
            mode: "dry_run",
            date: today,
            eligible_count: promotionsResult.rows.length,
            promotions: promotionsResult.rows,
            message:
              "Dry run completed. No employee or promotion records were changed.",
          },
        };
      }
    );

    if ("status" in result && "body" in result) {
      return NextResponse.json(result.body, { status: result.status });
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error(
      "[Promotions Process] Failed:",
      error instanceof Error ? error.message : "Unknown error"
    );
    return NextResponse.json(
      { error: "Unable to process promotion dry run." },
      { status: 500 }
    );
  }
}
