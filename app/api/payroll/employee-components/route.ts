import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const revalidate = 0;

async function verifyHRAccess(
  accessToken: string | undefined
): Promise<boolean> {
  return Boolean(
    accessToken && (await verifyCognitoAccessToken(accessToken))
  );
}

// =============================================================
// GET - EMPLOYEE-SPECIFIC SALARY COMPONENTS
// =============================================================

export async function GET(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!(await verifyHRAccess(accessToken))) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const employeeId = request.nextUrl.searchParams.get("employeeId");

    if (!employeeId) {
      return NextResponse.json(
        { error: "Employee ID is required." },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken!,
      async (client, actorId) => {
        const profileResult = await client.query(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        if (profileResult.rows[0]?.role !== "hr") {
          return {
            status: 403,
            body: {
              error: "Only HR can access employee salary components.",
            },
          };
        }

        const componentsResult = await client.query(
          `SELECT
             sc.id,
             esc.id AS employee_component_id,
             esc.employee_id,
             sc.name,
             sc.code,
             sc.type,
             esc.calculation_type,
             esc.value,
             esc.is_active,
             esc.affects_lop,
             sc.is_statutory,
             sc.description
           FROM public.employee_salary_components esc
           INNER JOIN public.salary_components sc
             ON sc.id = esc.salary_component_id
           WHERE esc.employee_id = $1
             AND sc.code NOT IN ('GRATUITY', 'EMPLOYER_PF')
           ORDER BY esc.created_at ASC`,
          [employeeId]
        );

        const components = componentsResult.rows.map((component) => ({
          id: component.id,
          employee_component_id: component.employee_component_id,
          employee_id: component.employee_id,
          name: component.name,
          code: component.code,
          type: component.type,
          calculation_type: component.calculation_type,
          value: Number(component.value ?? 0),
          is_active: component.is_active,
          affects_lop: component.affects_lop,
          is_statutory: Boolean(component.is_statutory),
          description: component.description || "",
        }));

        return {
          status: 200,
          body: { components },
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error: unknown) {
    console.error("GET /api/payroll/employee-components:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to load employee salary components.",
      },
      { status: 500 }
    );
  }
}

// =============================================================
// PATCH - UPDATE EMPLOYEE-SPECIFIC SALARY COMPONENT
// =============================================================

export async function PATCH(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!(await verifyHRAccess(accessToken))) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const body = await request.json();

    const {
      id,
      calculation_type,
      value,
      is_active,
      affects_lop,
    } = body;

    if (typeof id !== "string" || !id.trim()) {
      return NextResponse.json(
        {
          error: "Employee salary component ID is required.",
        },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {};

    if (calculation_type !== undefined) {
      const validCalculationTypes = [
        "fixed",
        "percentage_of_basic",
        "percentage_of_gross",
      ];

      if (
        typeof calculation_type !== "string" ||
        !validCalculationTypes.includes(calculation_type)
      ) {
        return NextResponse.json(
          { error: "Invalid calculation type." },
          { status: 400 }
        );
      }

      updates.calculation_type = calculation_type;
    }

    if (affects_lop !== undefined) {
      if (typeof affects_lop !== "boolean") {
        return NextResponse.json(
          { error: "affects_lop must be a boolean." },
          { status: 400 }
        );
      }

      updates.affects_lop = affects_lop;
    }

    if (value !== undefined) {
      const numericValue = Number(value);

      if (
        value === null ||
        value === "" ||
        !Number.isFinite(numericValue) ||
        numericValue < 0
      ) {
        return NextResponse.json(
          {
            error: "Value must be a valid non-negative number.",
          },
          { status: 400 }
        );
      }

      updates.value = numericValue;
    }

    if (is_active !== undefined) {
      if (typeof is_active !== "boolean") {
        return NextResponse.json(
          { error: "is_active must be a boolean." },
          { status: 400 }
        );
      }

      updates.is_active = is_active;
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        {
          error: "No valid fields provided for update.",
        },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken!,
      async (client, actorId) => {
        const profileResult = await client.query(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        if (profileResult.rows[0]?.role !== "hr") {
          return {
            status: 403,
            body: {
              error: "Only HR can access employee salary components.",
            },
          };
        }

        const allowedColumns: Record<string, string> = {
          calculation_type: "calculation_type",
          affects_lop: "affects_lop",
          value: "value",
          is_active: "is_active",
        };

        const entries = Object.entries(updates);
        const setClause = entries
          .map(([key], index) => `${allowedColumns[key]} = $${index + 1}`)
          .join(", ");

        const values = entries.map(([, updateValue]) => updateValue);
        values.push(id);

        const updateResult = await client.query(
          `UPDATE public.employee_salary_components
           SET ${setClause},
               updated_at = now()
           WHERE id = $${values.length}
           RETURNING
             id,
             employee_id,
             salary_component_id,
             calculation_type,
             value,
             is_active,
             affects_lop`,
          values
        );

        const updated = updateResult.rows[0];

        if (!updated) {
          return {
            status: 404,
            body: {
              error: "Employee salary component not found.",
            },
          };
        }

        return {
          status: 200,
          body: {
            success: true,
            component: updated,
          },
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error: unknown) {
    console.error("PATCH /api/payroll/employee-components:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to update employee salary component.",
      },
      { status: 500 }
    );
  }
}
