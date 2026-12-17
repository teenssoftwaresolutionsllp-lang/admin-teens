import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import EmployeePayslipsView from "@/components/portal/EmployeePayslipsView";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import type { Employee, Payslip } from "@/lib/types";

type EmployeePayslip = Omit<
  Payslip,
  | "employer_pf"
  | "employer_esi"
  | "pf_admin"
  | "gratuity_provision"
  | "employee"
>;

export default async function EmployeePayslipsPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken) {
    redirect("/login");
  }

  const claims = await verifyCognitoAccessToken(accessToken);

  if (!claims) {
    redirect("/login");
  }

  try {
    const pageData = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        // Exact ownership check: never fall back to email.
        const employeeResult = await client.query<Employee>(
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

        const employee = employeeResult.rows[0];

        if (!employee) {
          return { employee: null, payslips: [] as EmployeePayslip[] };
        }

        // Select only employee-visible fields.
        // Employer contributions and internal payroll fields are excluded.
        const payslipResult = await client.query<Payslip>(
          `SELECT
             id,
             employee_id,
             payroll_month,
             payroll_year,
             month_name,
             working_days,
             present_days,
             paid_leaves,
             lop_days,
             gross_salary,
             lop_deduction,
             total_earnings,
             total_deductions,
             net_salary,
             incentive,
             bonus,
             compensation,
             pf_eligible_amount,
             pf_deducted_amount,
             pf_pending_amount,
             esi_eligible_amount,
             esi_deducted_amount,
             esi_pending_amount,
             earnings_breakup,
             deductions_breakup,
             payment_status,
             created_at
           FROM public.payslips
           WHERE employee_id = $1
           ORDER BY payroll_year DESC, payroll_month DESC`,
          [employee.id]
        );

        return {
          employee,
          payslips: payslipResult.rows as EmployeePayslip[],
        };
      }
    );

    if (!pageData.employee) {
      return <div>Employee record not found for this account.</div>;
    }

    return (
      <EmployeePayslipsView
        employee={pageData.employee as unknown as Employee}
        payslips={pageData.payslips}
      />
    );
  } catch (error) {
    console.error("Failed to load employee payslips:", error);

    return (
      <div>
        Unable to load your payslips. Please try again later.
      </div>
    );
  }
}
