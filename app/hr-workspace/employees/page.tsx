import EmployeeTable from "@/components/EmployeeTable";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import { withHrWorkspacePageData, hasHrPagePermission, getHrPageDepartmentScope } from "../../../lib/hr-workspace-page-access";

export const dynamic = "force-dynamic";

export default async function HrEmployeesPage() {
  const data = await withHrWorkspacePageData(async (client, ctx) => {
    const module = hasHrPagePermission(ctx, "employees.directory", "view")
      ? "employees.directory"
      : "employees.profiles";
    if (!hasHrPagePermission(ctx, module, "view")) return null;
    const scope = getHrPageDepartmentScope(ctx, module, "view");

    const [employees, departments] = await Promise.all([
      client.query(
        `SELECT e.*, d.name AS department_name, to_jsonb(d) AS department
           FROM public.employees e LEFT JOIN public.departments d ON d.id = e.department_id
          WHERE ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
          ORDER BY e.first_name, e.last_name`,
        [scope]
      ),
      client.query(
        `SELECT * FROM public.departments
          WHERE ($1::uuid[] IS NULL OR id = ANY($1::uuid[]))
          ORDER BY name`,
        [scope]
      ),
    ]);
    return { employees: employees.rows, departments: departments.rows, role: ctx.role, permissions: [...new Set(ctx.permissions.map((p) => `${p.module}:${p.action}`))] };
  });

  if (!data) return <AccessDeniedCard title="Employee Directory Access Denied" message="You do not have permission to view the employee directory." />;

  return (
    <EmployeeTable
      employees={data.employees as never[]}
      departments={data.departments as never[]}
      role={data.role as never}
      grantedPermissions={data.permissions}
      detailBasePath="/hr-workspace/employees"
    />
  );
}
