import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import PromotionsTabsClient from "@/components/admin/PromotionsTabsClient";

export const dynamic = "force-dynamic";

export default async function PromotionsPage() {
  const token = (await cookies()).get("hrms_access_token")?.value;
  if (!token || !(await verifyCognitoAccessToken(token))) redirect("/login");

  const result = await withCognitoTransaction(token, async (client, actorId) => {
    const profile = await client.query(
      "SELECT role FROM public.profiles WHERE id = $1 LIMIT 1",
      [actorId]
    );
    const role = String(profile.rows[0]?.role ?? "").toLowerCase();

    if (!["hr", "ceo"].includes(role)) return { role: null, employees: [] };

    const employees = await client.query(
      `SELECT e.id, e.employee_id, e.first_name, e.last_name, e.email,
              e.designation, e.salary, d.name AS department
         FROM public.employees e
         LEFT JOIN public.departments d ON d.id = e.department_id
        WHERE LOWER(COALESCE(e.status, '')) = 'active'
        ORDER BY e.first_name, e.last_name`
    );

    return {
      role,
      employees: employees.rows.map((employee) => ({
        id: employee.id,
        employee_id: employee.employee_id,
        first_name: employee.first_name,
        last_name: employee.last_name,
        email: employee.email ?? null,
        designation: employee.designation ?? null,
        department: employee.department ?? null,
        salary: employee.salary ?? null,
      })),
    };
  });

  if (!result.role) redirect("/dashboard");

  return (
    <PromotionsTabsClient
      role={result.role as "hr" | "ceo"}
      employees={result.employees}
    />
  );
}
