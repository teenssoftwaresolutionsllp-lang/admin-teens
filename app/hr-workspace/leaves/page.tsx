import LeaveManager from "@/components/admin/LeaveManager";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import { withHrWorkspacePageData, hasHrPagePermission, getHrPageDepartmentScope } from "../../../lib/hr-workspace-page-access";

export const dynamic = "force-dynamic";

export default async function HrLeavesPage() {
  const data = await withHrWorkspacePageData(async (client, ctx) => {
    if (!hasHrPagePermission(ctx, "leave.requests", "view")) return null;
    const scope = getHrPageDepartmentScope(ctx, "leave.requests", "view");
    const [types, employees, requests, balances] = await Promise.all([
      client.query(`SELECT * FROM public.leave_types WHERE is_active IS NOT FALSE ORDER BY name`),
      client.query(
        `SELECT e.*, d.name AS department_name, to_jsonb(d) AS department
           FROM public.employees e LEFT JOIN public.departments d ON d.id = e.department_id
          WHERE ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
          ORDER BY e.first_name, e.last_name`,
        [scope]
      ),
      client.query(
        `SELECT lr.*, jsonb_build_object('id', lt.id, 'name', lt.name, 'code', lt.code) AS leave_type,
                to_jsonb(e) AS employee
           FROM public.leave_requests lr
           JOIN public.employees e ON e.id = lr.employee_id
           LEFT JOIN public.leave_types lt ON lt.id = lr.leave_type_id
          WHERE ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
          ORDER BY lr.created_at DESC`,
        [scope]
      ),
      client.query(
        `SELECT b.* FROM public.employee_leave_balances b
           JOIN public.employees e ON e.id = b.employee_id
          WHERE ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
          ORDER BY b.year DESC`,
        [scope]
      ),
    ]);
    return { types: types.rows, employees: employees.rows, requests: requests.rows, balances: balances.rows };
  });

  if (!data) return <AccessDeniedCard title="Leave Management Access Denied" message="You do not have permission to view leave management." />;

  return (
    <LeaveManager
      leaveTypes={data.types as never[]}
      leaveRequests={data.requests as never[]}
      employees={data.employees as never[]}
      leaveBalances={data.balances as never[]}
    />
  );
}
