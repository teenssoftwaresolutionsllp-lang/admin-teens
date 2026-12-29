import EmployeeDetail from "@/components/EmployeeDetail";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import { withHrWorkspacePageData, hasHrPagePermission, getHrPageDepartmentScope } from "../../../../lib/hr-workspace-page-access";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function HrEmployeeDetailPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const data = await withHrWorkspacePageData(async (client, ctx) => {
    const result = await client.query(
      `SELECT e.*, d.name AS department_name, to_jsonb(d) AS department,
              m.first_name AS manager_first_name, m.last_name AS manager_last_name,
              m.employee_id AS manager_employee_code
         FROM public.employees e
         LEFT JOIN public.departments d ON d.id = e.department_id
         LEFT JOIN public.employees m ON m.id = e.reporting_manager_id
        WHERE e.id = $1`,
      [id]
    );
    const employee = result.rows[0];
    if (!employee) return { missing: true as const };
    const allowed =
      (hasHrPagePermission(ctx, "employees.directory", "view") &&
        (getHrPageDepartmentScope(ctx, "employees.directory", "view") === null ||
         getHrPageDepartmentScope(ctx, "employees.directory", "view")!.includes(employee.department_id))) ||
      (hasHrPagePermission(ctx, "employees.profiles", "view") &&
        (getHrPageDepartmentScope(ctx, "employees.profiles", "view") === null ||
         getHrPageDepartmentScope(ctx, "employees.profiles", "view")!.includes(employee.department_id)));
    if (!allowed) return { denied: true as const };

    const [education, previous, documents] = await Promise.all([
      client.query(`SELECT * FROM public.employee_education WHERE employee_id = $1 ORDER BY year_of_passing`, [id]),
      client.query(`SELECT * FROM public.employee_previous_employment WHERE employee_id = $1 ORDER BY employment_start_date DESC`, [id]),
      hasHrPagePermission(ctx, "employees.documents", "view") &&
      (getHrPageDepartmentScope(ctx, "employees.documents", "view") === null ||
       getHrPageDepartmentScope(ctx, "employees.documents", "view")!.includes(employee.department_id))
        ? client.query(`SELECT * FROM public.employee_documents WHERE employee_id = $1 ORDER BY uploaded_at DESC`, [id])
        : Promise.resolve({ rows: [] }),
    ]);
    const managerName = [employee.manager_first_name, employee.manager_last_name].filter(Boolean).join(" ") || employee.manager_employee_code || "Not Assigned";
    employee.assigned_reporting_manager_name = managerName;
    return { employee, education: education.rows, previous: previous.rows, documents: documents.rows, role: ctx.role };
  });

  if (!data || "denied" in data) return <AccessDeniedCard title="Employee Profile Access Denied" message="You do not have permission to view this employee profile." backHref="/hr-workspace/employees" backLabel="Back to Employee Directory" />;
  if ("missing" in data) notFound();

  return (
    <EmployeeDetail
      employee={data.employee as never}
      documents={data.documents as never[]}
      educationRecords={data.education}
      previousEmploymentRecords={data.previous}
      role={data.role as never}
    />
  );
}
