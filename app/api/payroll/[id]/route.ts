import { NextRequest, NextResponse } from "next/server";
import { Payslip } from "@/lib/types";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

// Employer-paid amounts must never appear in employee payslip data.
function isEmployerContribution(key: string, value: unknown): boolean {
  const v = value as Record<string, unknown> | null | undefined;

  const text = [
    key,
    v?.name,
    v?.component_name,
    v?.code,
    v?.component_code,
    v?.type,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_");

  return (
    text.includes("employer_contribution") ||
    text.includes("employer_pf") ||
    text.includes("employer_esi") ||
    text.includes("pf_admin") ||
    text.includes("gratuity_provision") ||
    text.includes("employer_gratuity")
  );
}

// Supports both array-based and object-based breakup formats.
function filterEmployeeBreakup(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.filter((item) => !isEmployerContribution("", item));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).filter(
        ([key, amount]) => !isEmployerContribution(key, amount)
      )
    );
  }

  return value;
}

function sanitizeEmployeePayslip(payslip: Payslip) {
  const {
    employer_pf,
    employer_esi,
    pf_admin,
    gratuity_provision,
    earnings_breakup,
    deductions_breakup,
    ...safePayslip
  } = payslip;

  return {
    ...safePayslip,
    earnings_breakup: filterEmployeeBreakup(earnings_breakup),
    deductions_breakup: filterEmployeeBreakup(deductions_breakup),
  };
}

function normalizePayslip(row: Record<string, unknown>): Payslip {
  const numericFields = [
    "working_days",
    "present_days",
    "paid_leaves",
    "lop_days",
    "gross_salary",
    "lop_deduction",
    "total_earnings",
    "total_deductions",
    "net_salary",
    "employer_pf",
    "gratuity_provision",
    "incentive",
    "bonus",
    "compensation",
    "pf_eligible_amount",
    "pf_deducted_amount",
    "pf_pending_amount",
    "esi_eligible_amount",
    "esi_deducted_amount",
    "esi_pending_amount",
    "employer_esi",
    "pf_admin",
    "version_number",
  ];

  const normalized = { ...row };

  for (const field of numericFields) {
    if (normalized[field] !== null && normalized[field] !== undefined) {
      normalized[field] = Number(normalized[field]);
    }
  }

  return normalized as unknown as Payslip;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (
      !accessToken ||
      !(await verifyCognitoAccessToken(accessToken))
    ) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const { id } = await context.params;

    if (!id) {
      return NextResponse.json(
        { error: "Payslip ID is required" },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        // Read the authenticated user's actual HRMS database role.
        const profileResult = await client.query(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const role = String(
          profileResult.rows[0]?.role || ""
        ).toLowerCase();

        const isAdmin = role === "hr" || role === "ceo";

        // Load the requested payslip from RDS.
        const payslipResult = await client.query(
          `SELECT *
           FROM public.payslips
           WHERE id = $1
           LIMIT 1`,
          [id]
        );

        if (payslipResult.rows.length === 0) {
          return {
            status: 404,
            body: { error: "Payslip not found" },
          };
        }

        const payslip = normalizePayslip(payslipResult.rows[0]);

        let employee: Record<string, unknown> | null = null;

        if (isAdmin) {
          // Preserve the complete employee object, department and project.
          if (payslip.employee_id) {
            const employeeResult = await client.query(
              `SELECT
                 to_jsonb(e) ||
                 jsonb_build_object(
                   'department',
                   CASE
                     WHEN d.id IS NULL THEN NULL
                     ELSE jsonb_build_object(
                       'id', d.id,
                       'name', d.name
                     )
                   END,
                   'project',
                   CASE
                     WHEN p.id IS NULL THEN NULL
                     ELSE to_jsonb(p)
                   END
                 ) AS employee
               FROM public.employees e
               LEFT JOIN public.departments d
                 ON d.id = e.department_id
               LEFT JOIN public.projects p
                 ON p.id = e.project_id
               WHERE e.id = $1
               LIMIT 1`,
              [payslip.employee_id]
            );

            employee =
              employeeResult.rows[0]?.employee ?? null;
          }
        } else {
          // Employees must have an exact user_id ownership match.
          const ownEmployeeResult = await client.query(
            `SELECT
               id,
               user_id,
               employee_id,
               first_name,
               last_name,
               designation,
               bank_name,
               bank_account_number,
               ifsc_code,
               uan_number,
               esi_number,
               pan_number
             FROM public.employees
             WHERE user_id = $1
             LIMIT 1`,
            [actorId]
          );

          const ownEmployee = ownEmployeeResult.rows[0];

          // Return 404 rather than revealing another employee's payslip.
          if (
            !ownEmployee ||
            ownEmployee.id !== payslip.employee_id
          ) {
            return {
              status: 404,
              body: { error: "Payslip not found" },
            };
          }

          employee = {
            employee_id: ownEmployee.employee_id,
            first_name: ownEmployee.first_name,
            last_name: ownEmployee.last_name,
            designation: ownEmployee.designation,
            bank_name: ownEmployee.bank_name,
            bank_account_number: ownEmployee.bank_account_number,
            ifsc_code: ownEmployee.ifsc_code,
            uan_number: ownEmployee.uan_number,
            esi_number: ownEmployee.esi_number,
            pan_number: ownEmployee.pan_number,
          };
        }

        // Load YTD records only after payslip access is authorized.
        const ytdPayslips: Payslip[] = [];

        if (payslip.employee_id) {
          const ytdResult = await client.query(
            `SELECT *
             FROM public.payslips
             WHERE employee_id = $1
               AND payroll_year = $2
               AND payroll_month <= $3
               AND is_current = true`,
            [
              payslip.employee_id,
              payslip.payroll_year,
              payslip.payroll_month,
            ]
          );

          ytdPayslips.push(
            ...ytdResult.rows.map((row: Record<string, unknown>) =>
              normalizePayslip(row)
            )
          );
        }

        const ytd = {
          earnings: {} as Record<string, number>,
          deductions: {} as Record<string, number>,
          grossSalary: 0,
          totalEarnings: 0,
          totalDeductions: 0,
          netSalary: 0,
          lopDeduction: 0,
        };

        for (const slip of ytdPayslips) {
          ytd.grossSalary += Number(slip.gross_salary || 0);
          ytd.totalEarnings += Number(slip.total_earnings || 0);
          ytd.totalDeductions += Number(slip.total_deductions || 0);
          ytd.netSalary += Number(slip.net_salary || 0);
          ytd.lopDeduction += Number(slip.lop_deduction || 0);

          const earnings = (isAdmin
            ? slip.earnings_breakup || {}
            : filterEmployeeBreakup(slip.earnings_breakup || {})) as Record<
            string,
            unknown
          >;

          for (const [key, value] of Object.entries(earnings)) {
            ytd.earnings[key] =
              (ytd.earnings[key] || 0) + Number(value || 0);
          }

          const deductions = (isAdmin
            ? slip.deductions_breakup || {}
            : filterEmployeeBreakup(slip.deductions_breakup || {})) as Record<
            string,
            unknown
          >;

          for (const [key, value] of Object.entries(deductions)) {
            ytd.deductions[key] =
              (ytd.deductions[key] || 0) + Number(value || 0);
          }
        }

        const responsePayslip = isAdmin
          ? payslip
          : sanitizeEmployeePayslip(payslip);

        return {
          status: 200,
          body: {
            success: true,
            payslip: responsePayslip,
            payroll: responsePayslip,
            employee,
            ytd,
          },
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
    });
  } catch (error: unknown) {
    console.error("Payslip API error:", error);

    const message =
      error instanceof Error
        ? error.message
        : "Failed to load payslip";

    return NextResponse.json(
      { error: message },
      { status: 500 }
    );
  }
}
