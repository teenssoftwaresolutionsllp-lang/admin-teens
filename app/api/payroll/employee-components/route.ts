import { NextResponse } from "next/server";
import { createAdminClient, createClient } from "@/lib/supabase-server";
import { requireHrPermission, type HrAction } from "@/lib/hr-permissions";

// =============================================================
// HELPER - VERIFY HR ACCESS
// =============================================================

async function verifyHRAccess(
  _supabase: Awaited<ReturnType<typeof createClient>>,
  action: HrAction = "edit",
  employeeId?: string | null
) {
  let targetDepartmentId: string | null | undefined = undefined;
  if (employeeId) {
    const admin = await createAdminClient();
    const { data: emp } = await admin
      .from("employees")
      .select("department_id")
      .eq("id", employeeId)
      .maybeSingle();
    targetDepartmentId = emp?.department_id ?? null;
  }

  const guard = await requireHrPermission("payroll.assignments", action, {
    targetDepartmentId,
  });
  if (!guard.ok) {
    return {
      user: null,
      response: NextResponse.json(
        { error: guard.error },
        { status: guard.status }
      ),
    };
  }

  return {
    user: { id: guard.context.userId },
    response: null,
  };
}

// =============================================================
// GET - EMPLOYEE-SPECIFIC SALARY COMPONENTS
// =============================================================

export async function GET(request: Request) {
  try {
    const supabase = await createClient();

    const { searchParams } = new URL(request.url);
    const employeeId = searchParams.get("employeeId");

    if (!employeeId) {
      return NextResponse.json(
        { error: "Employee ID is required." },
        { status: 400 }
      );
    }

    const { response } = await verifyHRAccess(supabase, "view", employeeId);

    if (response) {
      return response;
    }

    // GET EMPLOYEE COMPONENTS

    const {
      data: employeeComponents,
      error: employeeComponentsError,
    } = await supabase
      .from("employee_salary_components")
      .select(`
        id,
        employee_id,
        salary_component_id,
        calculation_type,
        value,
        is_active,
        affects_lop,
        created_at
      `)
      .eq("employee_id", employeeId)
      .order("created_at", {
        ascending: true,
      });

    if (employeeComponentsError) {
      throw new Error(employeeComponentsError.message);
    }

    if (!employeeComponents?.length) {
      return NextResponse.json({
        components: [],
      });
    }

    // GET MASTER COMPONENT DETAILS

    const componentIds = employeeComponents.map(
      (component) => component.salary_component_id
    );

    const {
      data: masterComponents,
      error: masterComponentsError,
    } = await supabase
      .from("salary_components")
      .select(`
        id,
        name,
        code,
        type,
        calculation_type,
        value,
        affects_lop,
        is_statutory,
        description
      `)
      .in("id", componentIds);

    if (masterComponentsError) {
      throw new Error(masterComponentsError.message);
    }

    // MERGE EMPLOYEE + MASTER DATA

    const components = employeeComponents
      .map((employeeComponent) => {
        const masterComponent = masterComponents?.find(
          (component) =>
            component.id === employeeComponent.salary_component_id
        );

        if (!masterComponent) {
          return null;
        }

        // HIDE EMPLOYER PF AND GRATUITY

        if (
          masterComponent.code === "GRATUITY" ||
          masterComponent.code === "EMPLOYER_PF"
        ) {
          return null;
        }

        return {
          // Master component ID
          id: masterComponent.id,

          // Employee-specific component ID
          employee_component_id: employeeComponent.id,

          employee_id: employeeComponent.employee_id,

          name: masterComponent.name,
          code: masterComponent.code,
          type: masterComponent.type,

          // Employee-specific values
          calculation_type: employeeComponent.calculation_type,
          value: Number(employeeComponent.value ?? 0),
          is_active: employeeComponent.is_active,

          // Employee-specific LOP setting
          affects_lop: employeeComponent.affects_lop,

          // Master metadata
          is_statutory: Boolean(masterComponent.is_statutory),
          description: masterComponent.description || "",
        };
      })
      .filter(
        (
          component
        ): component is NonNullable<typeof component> =>
          component !== null
      );

    return NextResponse.json({
      components,
    });
  } catch (error: unknown) {
    console.error(
      "GET /api/payroll/employee-components:",
      error
    );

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

export async function PATCH(request: Request) {
  try {
    const supabase = await createClient();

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
        { error: "Employee salary component ID is required." },
        { status: 400 }
      );
    }

    const adminForLookup = await createAdminClient();
    const { data: compRow } = await adminForLookup
      .from("employee_salary_components")
      .select("employee_id")
      .eq("id", id)
      .maybeSingle();

    const { response } = await verifyHRAccess(
      supabase,
      "edit",
      compRow?.employee_id ?? null
    );

    if (response) {
      return response;
    }

    // VALIDATE EMPLOYEE COMPONENT ID

    if (
      typeof id !== "string" ||
      !id.trim()
    ) {
      return NextResponse.json(
        {
          error: "Employee salary component ID is required.",
        },
        { status: 400 }
      );
    }

    // BUILD UPDATE OBJECT

    const updates: Record<string, unknown> = {};

    // CALCULATION TYPE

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

    // LOP APPLICABLE

    if (affects_lop !== undefined) {
      if (typeof affects_lop !== "boolean") {
        return NextResponse.json(
          { error: "affects_lop must be a boolean." },
          { status: 400 }
        );
      }

      updates.affects_lop = affects_lop;
    }

    // VALUE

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

    // ACTIVE / DISABLED

    if (is_active !== undefined) {
      if (typeof is_active !== "boolean") {
        return NextResponse.json(
          { error: "is_active must be a boolean." },
          { status: 400 }
        );
      }

      updates.is_active = is_active;
    }

    // NOTHING TO UPDATE

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        {
          error: "No valid fields provided for update.",
        },
        { status: 400 }
      );
    }

    // UPDATE EMPLOYEE SALARY COMPONENT
    // The supplied ID must be employee_salary_components.id.

    const {
      data: updated,
      error,
    } = await supabase
      .from("employee_salary_components")
      .update(updates)
      .eq("id", id)
      .select(`
        id,
        employee_id,
        salary_component_id,
        calculation_type,
        value,
        is_active,
        affects_lop
      `)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    if (!updated) {
      return NextResponse.json(
        {
          error: "Employee salary component not found.",
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      component: updated,
    });
  } catch (error: unknown) {
    console.error(
      "PATCH /api/payroll/employee-components:",
      error
    );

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
