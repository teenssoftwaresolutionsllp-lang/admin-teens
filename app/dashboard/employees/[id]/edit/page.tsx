import { cookies } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import EmployeeForm from "@/components/EmployeeForm";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type {
  Department,
  Employee,
  EmployeeDocument,
  Project,
  UserRole,
} from "@/lib/types";

type EditEmployeePageProps = {
  params: Promise<{ id: string }>;
};

type EmployeeRow = Record<string, unknown>;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalizeDates(row: EmployeeRow): EmployeeRow {
  const result: EmployeeRow = { ...row };

  for (const [key, value] of Object.entries(result)) {
    if (value instanceof Date) {
      result[key] = value.toISOString();
    }
  }

  return result;
}

const employeeDateFields = [
  "joining_date",
  "planned_last_working_date",
  "exit_date",
  "appointment_date",
  "confirmation_date",
  "probation_end_date",
  "resignation_date",
  "date_of_birth",
  "professional_certification_issue_date",
  "professional_certification_expiry_date",
] as const;

export default async function EditEmployeePage(
  props: EditEmployeePageProps
) {
  const { id } = await props.params;

  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const result = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query<{ role: string }>(
        `SELECT role
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId]
      );

      const profile = profileResult.rows[0];

      if (!profile || !["hr", "ceo"].includes(profile.role)) {
        return { employee: null };
      }

      const employeeCondition = UUID_REGEX.test(id)
        ? "e.id = $1::uuid"
        : "e.employee_id = $1";

      const employeeResult = await client.query<EmployeeRow>(
        `SELECT
           e.*,
           CASE
             WHEN d.id IS NULL THEN NULL
             ELSE jsonb_build_object(
               'id', d.id,
               'name', d.name
             )
           END AS department,
           CASE
             WHEN p.id IS NULL THEN NULL
             ELSE to_jsonb(p) || jsonb_build_object(
               'calendar',
               CASE
                 WHEN hc.id IS NULL THEN NULL
                 ELSE to_jsonb(hc)
               END
             )
           END AS project
         FROM public.employees e
         LEFT JOIN public.departments d
           ON d.id = e.department_id
         LEFT JOIN public.projects p
           ON p.id = e.project_id
         LEFT JOIN public.holiday_calendars hc
           ON hc.id = p.calendar_id
         WHERE ${employeeCondition}
         LIMIT 1`,
        [id]
      );

      const employeeRow = employeeResult.rows[0];

      if (!employeeRow) {
        return { employee: null };
      }

      const employee = normalizeDates(employeeRow);

      for (const field of employeeDateFields) {
        const value = employee[field];

        if (typeof value === "string") {
          employee[field] = value.slice(0, 10);
        }
      }

      const documentsResult = await client.query<EmployeeRow>(
        `SELECT *
         FROM public.employee_documents
         WHERE employee_id = $1
         ORDER BY uploaded_at DESC`,
        [employee.id]
      );

      const documents = documentsResult.rows.map((row) =>
        normalizeDates(row)
      ) as unknown as EmployeeDocument[];

      const departmentsResult = await client.query<Department>(
        `SELECT id, name, description, created_at
         FROM public.departments
         ORDER BY name ASC`
      );

      const projectsResult = await client.query<EmployeeRow>(
        `SELECT
           to_jsonb(p) || jsonb_build_object(
             'calendar',
             CASE
               WHEN hc.id IS NULL THEN NULL
               ELSE to_jsonb(hc)
             END
           ) AS project
         FROM public.projects p
         LEFT JOIN public.holiday_calendars hc
           ON hc.id = p.calendar_id
         ORDER BY p.name ASC`
      );

      const projects = projectsResult.rows.map((row) =>
        normalizeDates(row.project as EmployeeRow)
      ) as unknown as Project[];

      return {
        employee: {
          ...employee,
          documents,
        } as unknown as Employee,
        departments: departmentsResult.rows,
        projects,
        role: profile.role as UserRole,
      };
    }
  );

  if (!result.employee) {
    notFound();
  }

  const frozenStatuses = [
    "resigned",
    "laid_off",
    "terminated",
    "inactive",
  ];

  if (frozenStatuses.includes(result.employee.status?.toLowerCase() ?? "")) {
    redirect(`/dashboard/employees/${id}`);
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <nav className="flex items-center text-xs font-semibold text-slate-400 space-x-2">
        <Link
          href="/dashboard"
          className="hover:text-indigo-600 transition-colors"
        >
          Dashboard
        </Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <Link
          href="/dashboard/employees"
          className="hover:text-indigo-600 transition-colors"
        >
          Employees
        </Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <Link
          href={`/dashboard/employees/${id}`}
          className="hover:text-indigo-600 transition-colors"
        >
          {result.employee.first_name} {result.employee.last_name}
        </Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <span className="text-slate-900 font-bold">Edit Profile</span>
      </nav>

      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Edit Employee
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          Update profile details and compensation for{" "}
          {result.employee.first_name} {result.employee.last_name}
        </p>
      </div>

      <EmployeeForm
        mode="edit"
        employee={result.employee}
        departments={result.departments ?? []}
        projects={result.projects ?? []}
        role={result.role ?? "hr"}
      />
    </div>
  );
}
