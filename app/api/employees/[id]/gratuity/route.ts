import { NextRequest, NextResponse } from "next/server";
import type { PoolClient } from "pg";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { calculateGratuity } from "@/lib/calculations";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type GratuityContextResult =
  | {
      status: 200;
      employee: any;
      basicComponent: any;
      monthlyBasic: number;
      isResigned: boolean;
      asOfDate: Date;
      gratuity: ReturnType<typeof calculateGratuity>;
    }
  | {
      status: 400 | 403 | 404;
      body: Record<string, unknown>;
    };

async function getGratuityContext(
  client: PoolClient,
  actorId: string,
  employeeId: string
): Promise<GratuityContextResult> {
  const profileResult = await client.query(
    `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
    [actorId]
  );
  const profile = profileResult.rows[0];

  if (!profile) {
    return { status: 403, body: { error: "Unable to verify user permissions." } };
  }

  const role = String(profile.role || "").toLowerCase();
  if (!["hr", "ceo", "employee"].includes(role)) {
    return {
      status: 403,
      body: { error: "You are not authorized to access this employee record." },
    };
  }

  if (!UUID_REGEX.test(employeeId)) {
    return { status: 400, body: { error: "Invalid employee ID." } };
  }

  const employeeResult = await client.query(
    `SELECT id, user_id, joining_date, salary, status, exit_date
     FROM public.employees
     WHERE id = $1
     LIMIT 1`,
    [employeeId]
  );
  const employee = employeeResult.rows[0];

  if (!employee) {
    return { status: 404, body: { error: "Employee not found" } };
  }

  if (role === "employee" && employee.user_id !== actorId) {
    return {
      status: 403,
      body: { error: "You are not authorized to access this employee record." },
    };
  }

  const componentsResult = await client.query(
    `SELECT
       esc.id,
       esc.salary_component_id,
       esc.value,
       esc.gratuity_5_year_taken,
       esc.gratuity_5_year_taken_date,
       esc.gratuity_5_year_amount,
       esc.gratuity_10_year_taken,
       esc.gratuity_10_year_taken_date,
       esc.gratuity_10_year_amount,
       sc.code
     FROM public.employee_salary_components esc
     LEFT JOIN public.salary_components sc
       ON sc.id = esc.salary_component_id
     WHERE esc.employee_id = $1
       AND esc.is_active = TRUE`,
    [employee.id]
  );

  const components = componentsResult.rows;
  if (!components.length) {
    return {
      status: 400,
      body: { error: "Employee salary components not found" },
    };
  }

  const basicComponent = components.find(
    (component: { code: string | null }) => component.code === "BASIC"
  );

  if (!basicComponent) {
    return {
      status: 400,
      body: { error: "Employee BASIC salary component not found" },
    };
  }

  const annualCtcLakh = Number(employee.salary || 0);
  const monthlyGross = Number(
    ((annualCtcLakh * 100000) / 12).toFixed(2)
  );
  const basicPercent = Number(basicComponent.value || 47);
  const monthlyBasic = Number(
    ((monthlyGross * basicPercent) / 100).toFixed(2)
  );

  const isResigned = employee.status?.toLowerCase() === "resigned";
  const asOfDate =
    isResigned && employee.exit_date
      ? new Date(employee.exit_date)
      : new Date();

  const gratuity = calculateGratuity(
    employee.joining_date,
    monthlyBasic,
    asOfDate
  );

  return {
    status: 200,
    employee,
    basicComponent,
    monthlyBasic,
    isResigned,
    asOfDate,
    gratuity,
  };
}

function sendResult(result: { status: number; body?: unknown }) {
  return NextResponse.json(result.body ?? {}, { status: result.status });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;
  if (!accessToken) {
    return NextResponse.json(
      { error: "Unauthorized. Please log in." },
      { status: 401 }
    );
  }

  try {
    const { id } = await params;
    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const context = await getGratuityContext(client, actorId, id);
        if (context.status !== 200) return context;

        const { basicComponent, monthlyBasic, isResigned, asOfDate, gratuity } =
          context;

        return {
          status: 200,
          body: {
            completedYears: gratuity.completedYears,
            completedMonths: gratuity.completedMonths,
            serviceYearsText: gratuity.serviceYearsText,
            gratuityServiceYears: gratuity.gratuityServiceYears,
            monthlyBasic,
            gratuityAmount: gratuity.gratuityAmount,
            gratuity5YearTaken: basicComponent.gratuity_5_year_taken,
            gratuity5YearTakenDate: basicComponent.gratuity_5_year_taken_date,
            gratuity5YearTakenAmount: basicComponent.gratuity_5_year_amount,
            gratuity10YearTaken: basicComponent.gratuity_10_year_taken,
            gratuity10YearTakenDate: basicComponent.gratuity_10_year_taken_date,
            gratuity10YearTakenAmount: basicComponent.gratuity_10_year_amount,
            isResigned,
            calculationDate: asOfDate.toISOString().split("T")[0],
          },
        };
      }
    );

    return sendResult(result);
  } catch (error) {
    console.error("Get gratuity error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to load gratuity",
      },
      { status: 500 }
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;
  if (!accessToken) {
    return NextResponse.json(
      { error: "Unauthorized. Please log in." },
      { status: 401 }
    );
  }

  try {
    const { id } = await params;
    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const context = await getGratuityContext(client, actorId, id);
        if (context.status !== 200) return context;

        const { basicComponent, monthlyBasic, asOfDate, gratuity } = context;

        if (gratuity.gratuityServiceYears < 5) {
          return {
            status: 400,
            body: {
              error: "Employee is not eligible for gratuity yet",
              completedYears: gratuity.completedYears,
              completedMonths: gratuity.completedMonths,
              serviceYearsText: gratuity.serviceYearsText,
            },
          };
        }

        if (basicComponent.gratuity_5_year_taken) {
          return {
            status: 400,
            body: {
              error: "Gratuity has already been taken",
              takenDate: basicComponent.gratuity_5_year_taken_date,
              takenAmount: basicComponent.gratuity_5_year_amount,
            },
          };
        }

        const amount = gratuity.gratuityAmount;
        const today = new Date().toISOString().split("T")[0];

        const updateResult = await client.query(
          `UPDATE public.employee_salary_components
           SET gratuity_5_year_taken = TRUE,
               gratuity_5_year_taken_date = $2,
               gratuity_5_year_amount = $3
           WHERE id = $1
             AND gratuity_5_year_taken IS NOT TRUE
           RETURNING *`,
          [basicComponent.id, today, amount]
        );

        const updated = updateResult.rows[0];
        if (!updated) {
          const latestResult = await client.query(
            `SELECT gratuity_5_year_taken_date, gratuity_5_year_amount
             FROM public.employee_salary_components
             WHERE id = $1`,
            [basicComponent.id]
          );
          return {
            status: 400,
            body: {
              error: "Gratuity has already been taken",
              takenDate: latestResult.rows[0]?.gratuity_5_year_taken_date,
              takenAmount: latestResult.rows[0]?.gratuity_5_year_amount,
            },
          };
        }

        return {
          status: 200,
          body: {
            success: true,
            completedYears: gratuity.completedYears,
            completedMonths: gratuity.completedMonths,
            serviceYearsText: gratuity.serviceYearsText,
            gratuityServiceYears: gratuity.gratuityServiceYears,
            monthlyBasic,
            amount,
            calculationDate: asOfDate.toISOString().split("T")[0],
            data: updated,
          },
        };
      }
    );

    return sendResult(result);
  } catch (error) {
    console.error("Gratuity API error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to process gratuity",
      },
      { status: 500 }
    );
  }
}
