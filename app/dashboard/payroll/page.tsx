import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import PayrollManager from "@/components/admin/PayrollManager";
import type { Employee, Payslip, SalaryComponent } from "@/lib/types";

type PayrollEmployeeRow = Employee & {
  department: { id: string; name: string } | null;
};

export default async function PayrollPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const payrollData = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query<{ role: string | null }>(
        `SELECT role
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId]
      );

      const role = String(profileResult.rows[0]?.role ?? "").toLowerCase();

      if (role !== "hr" && role !== "ceo") {
        return {
          authorized: false as const,
          role,
          components: [] as SalaryComponent[],
          payslips: [] as Payslip[],
          employees: [] as Employee[],
        };
      }

      const [componentsResult, payslipsResult, employeesResult] =
        await Promise.all([
          client.query<SalaryComponent>(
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
          ),

          client.query<Payslip>(
            `SELECT
               ps.*,
               CASE
                 WHEN e.id IS NULL THEN NULL
                 ELSE
                   to_jsonb(e) ||
                   jsonb_build_object(
                     'department',
                     CASE
                       WHEN d.id IS NULL THEN NULL
                       ELSE jsonb_build_object(
                         'id', d.id,
                         'name', d.name
                       )
                     END
                   )
               END AS employee
             FROM public.payslips ps
             LEFT JOIN public.employees e
               ON e.id = ps.employee_id
             LEFT JOIN public.departments d
               ON d.id = e.department_id
             WHERE ps.is_current = true
             ORDER BY
               ps.payroll_year DESC,
               ps.payroll_month DESC`
          ),

          client.query<PayrollEmployeeRow>(
            `SELECT
               e.*,
               CASE
                 WHEN d.id IS NULL THEN NULL
                 ELSE jsonb_build_object(
                   'id', d.id,
                   'name', d.name
                 )
               END AS department
             FROM public.employees e
             LEFT JOIN public.departments d
               ON d.id = e.department_id
             ORDER BY e.created_at DESC`
          ),
        ]);

      return {
        authorized: true as const,
        role,
        components: componentsResult.rows,
        payslips: payslipsResult.rows,
        employees: employeesResult.rows as Employee[],
      };
    }
  );

  if (!payrollData.authorized) {
    redirect("/dashboard");
  }

  return (
    <PayrollManager
      initialComponents={payrollData.components}
      initialPayslips={payrollData.payslips}
      employees={payrollData.employees}
      role={payrollData.role as "hr" | "ceo"}
    />
  );
}
