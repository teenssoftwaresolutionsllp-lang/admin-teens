import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import LeaveManager from "@/components/admin/LeaveManager";

export const dynamic = "force-dynamic";

export default async function AdminLeavesPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const result = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profile = await client.query(
        `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
        [actorId]
      );

      if (!profile.rows[0]) {
        return { authorized: false as const };
      }

      const [types, requests, employees, balances] = await Promise.all([
        client.query(
          `SELECT id, name, code, annual_quota, is_paid, is_active, description
           FROM public.leave_types
           ORDER BY name`
        ),
        client.query(
          `SELECT lr.*,
                  CASE WHEN lt.id IS NULL THEN NULL
                       ELSE to_jsonb(lt) END AS leave_type,
                  CASE WHEN e.id IS NULL THEN NULL
                       ELSE to_jsonb(e) || jsonb_build_object(
                         'department',
                         CASE WHEN d.id IS NULL THEN NULL
                              ELSE jsonb_build_object('id', d.id, 'name', d.name)
                         END
                       ) END AS employee
           FROM public.leave_requests lr
           LEFT JOIN public.leave_types lt ON lt.id = lr.leave_type_id
           LEFT JOIN public.employees e ON e.id = lr.employee_id
           LEFT JOIN public.departments d ON d.id = e.department_id
           ORDER BY lr.created_at DESC`
        ),
        client.query(
          `SELECT e.*,
                  CASE WHEN d.id IS NULL THEN NULL
                       ELSE jsonb_build_object('id', d.id, 'name', d.name)
                  END AS department
           FROM public.employees e
           LEFT JOIN public.departments d ON d.id = e.department_id
           ORDER BY e.first_name, e.last_name`
        ),
        client.query(
          `SELECT b.*,
                  CASE WHEN lt.id IS NULL THEN NULL
                       ELSE to_jsonb(lt) END AS leave_type
           FROM public.employee_leave_balances b
           LEFT JOIN public.leave_types lt ON lt.id = b.leave_type_id
           ORDER BY b.year DESC`
        ),
      ]);

      return {
        authorized: true as const,
        leaveTypes: types.rows,
        leaveRequests: requests.rows,
        employees: employees.rows,
        leaveBalances: balances.rows,
      };
    }
  );

  if (!result.authorized) redirect("/login");

  return (
    <LeaveManager
      leaveTypes={result.leaveTypes}
      leaveRequests={result.leaveRequests}
      employees={result.employees}
      leaveBalances={result.leaveBalances}
    />
  );
}
