import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const revalidate = 0;

async function verifyAccess(accessToken: string | undefined) {
  return Boolean(
    accessToken && (await verifyCognitoAccessToken(accessToken))
  );
}

async function verifyHROrCEO(
  client: Parameters<Parameters<typeof withCognitoTransaction>[1]>[0],
  actorId: string
) {
  const result = await client.query(
    `SELECT role
     FROM public.profiles
     WHERE id = $1
     LIMIT 1`,
    [actorId]
  );

  return result.rows[0]?.role === "hr" || result.rows[0]?.role === "ceo";
}

// GET - MASTER SALARY COMPONENTS
export async function GET(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!(await verifyAccess(accessToken))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const result = await withCognitoTransaction(accessToken!, async (client, actorId) => {
      if (!(await verifyHROrCEO(client, actorId))) {
        return {
          status: 403,
          body: {
            error: "Only HR and CEO can view master salary components.",
          },
        };
      }

      const componentsResult = await client.query(
        `SELECT
           id,
           name,
           code,
           type,
           calculation_type,
           value,
           affects_lop,
           is_active,
           is_statutory,
           description
         FROM public.salary_components
         ORDER BY type ASC, name ASC`
      );

      const components = componentsResult.rows.map((component) => ({
        ...component,
        value: Number(component.value),
      }));

      return {
        status: 200,
        body: components,
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to load components";

    console.error("GET /api/payroll/components:", error);

    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// PATCH - UPDATE MASTER SALARY COMPONENT
export async function PATCH(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!(await verifyAccess(accessToken))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();

    const {
      id,
      name,
      code,
      type,
      calculation_type,
      value,
      affects_lop,
      is_active,
      description,
    } = body;

    if (!id) {
      return NextResponse.json(
        { error: "Salary component id is required." },
        { status: 400 }
      );
    }

    const updates: Record<string, string | number | boolean> = {};

    if (name !== undefined) {
      updates.name = String(name).trim();
    }

    if (code !== undefined) {
      updates.code = String(code).trim().toUpperCase();
    }

    if (type !== undefined) {
      if (!["earning", "deduction"].includes(type)) {
        return NextResponse.json(
          { error: "Invalid component type." },
          { status: 400 }
        );
      }

      updates.type = type;
    }

    if (calculation_type !== undefined) {
      if (
        ![
          "fixed",
          "percentage_of_basic",
          "percentage_of_gross",
        ].includes(calculation_type)
      ) {
        return NextResponse.json(
          { error: "Invalid calculation type." },
          { status: 400 }
        );
      }

      updates.calculation_type = calculation_type;
    }

    if (value !== undefined) {
      const numericValue = Number(value);

      if (!Number.isFinite(numericValue) || numericValue < 0) {
        return NextResponse.json(
          { error: "Value must be a valid positive number." },
          { status: 400 }
        );
      }

      updates.value = numericValue;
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

    if (is_active !== undefined) {
      if (typeof is_active !== "boolean") {
        return NextResponse.json(
          { error: "is_active must be a boolean." },
          { status: 400 }
        );
      }

      updates.is_active = is_active;
    }

    if (description !== undefined) {
      updates.description = String(description).trim();
    }

    const updateEntries = Object.entries(updates);

    const result = await withCognitoTransaction(accessToken!, async (client, actorId) => {
      if (!(await verifyHROrCEO(client, actorId))) {
        return {
          status: 403,
          body: {
            error: "Only HR and CEO can update master salary components.",
          },
        };
      }

      if (updateEntries.length === 0) {
        const existing = await client.query(
          `SELECT *
           FROM public.salary_components
           WHERE id = $1
           LIMIT 1`,
          [id]
        );

        if (existing.rows.length === 0) {
          return {
            status: 404,
            body: { error: "Salary component not found." },
          };
        }

        return {
          status: 200,
          body: {
            success: true,
            component: {
              ...existing.rows[0],
              value: Number(existing.rows[0].value),
            },
          },
        };
      }

      const values: unknown[] = [id];
      const setClauses = updateEntries.map(([key, value], index) => {
        values.push(value);
        return `${key} = $${index + 2}`;
      });

      const updateResult = await client.query(
        `UPDATE public.salary_components
         SET ${setClauses.join(", ")}
         WHERE id = $1
         RETURNING *`,
        values
      );

      if (updateResult.rows.length === 0) {
        return {
          status: 404,
          body: { error: "Salary component not found." },
        };
      }

      return {
        status: 200,
        body: {
          success: true,
          component: {
            ...updateResult.rows[0],
            value: Number(updateResult.rows[0].value),
          },
        },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error: unknown) {
    console.error("PATCH /api/payroll/components:", error);

    const message =
      error instanceof Error
        ? error.message
        : "Failed to update salary component";

    return NextResponse.json({ error: message }, { status: 500 });
  }
}
