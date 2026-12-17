import { cookies } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import EmployeeDetail from "@/components/EmployeeDetail";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Employee, EmployeeDocument, UserRole } from "@/lib/types";

type EmployeeDetailPageProps = {
  params: Promise<{ id: string }>;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalizeDates(
  row: Record<string, unknown>,
  dateFields?: readonly string[]
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...row };

  for (const key of dateFields ?? Object.keys(result)) {
    const value = result[key];

    if (value instanceof Date) {
      result[key] = value.toISOString().slice(0, 10);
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
] as const;

export default async function EmployeeDetailPage(
  props: EmployeeDetailPageProps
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

      if (!profile || !["ceo", "hr", "employee"].includes(profile.role)) {
        return null;
      }

      const role = profile.role as UserRole;

      // Employees may view only their own employee record.
      if (role === "employee") {
        const ownEmployeeResult = await client.query<{
          id: string;
          employee_id: string;
        }>(
          `SELECT id, employee_id
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId]
        );

        const ownEmployee = ownEmployeeResult.rows[0];

        if (
          !ownEmployee ||
          (id !== ownEmployee.id && id !== ownEmployee.employee_id)
        ) {
          return null;
        }
      }

      const employeeCondition = UUID_REGEX.test(id)
        ? "e.id = $1::uuid"
        : "e.employee_id = $1";

      const employeeResult = await client.query(
        `SELECT
           e.*,
           CASE
             WHEN d.id IS NULL THEN NULL
             ELSE jsonb_build_object('id', d.id, 'name', d.name)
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
         LEFT JOIN public.departments d ON d.id = e.department_id
         LEFT JOIN public.projects p ON p.id = e.project_id
         LEFT JOIN public.holiday_calendars hc ON hc.id = p.calendar_id
         WHERE ${employeeCondition}
         LIMIT 1`,
        [id]
      );

      const employeeRow = employeeResult.rows[0] as
        | Record<string, unknown>
        | undefined;

      if (!employeeRow) {
        return null;
      }

      // Enforce ownership again against the actual returned employee.
      if (role === "employee" && employeeRow.user_id !== actorId) {
        return null;
      }

      const employee = normalizeDates(
        employeeRow,
        employeeDateFields
      ) as unknown as Employee;

      // Reporting manager.
      let reportingManagerName = "Not Assigned";

      if (employee.reporting_manager_id) {
        const managerResult = await client.query<{
          first_name: string | null;
          last_name: string | null;
          employee_id: string | null;
        }>(
          `SELECT first_name, last_name, employee_id
           FROM public.employees
           WHERE id = $1
           LIMIT 1`,
          [employee.reporting_manager_id]
        );

        const manager = managerResult.rows[0];

        if (manager) {
          reportingManagerName =
            `${manager.first_name ?? ""} ${manager.last_name ?? ""}`.trim() ||
            manager.employee_id ||
            "Not Assigned";
        }
      }

      const employeeWithManager = {
        ...employee,
        assigned_reporting_manager_name: reportingManagerName,
      };

      // Education records.
      const educationResult = await client.query(
        `SELECT *
         FROM public.employee_education
         WHERE employee_id = $1
         ORDER BY year_of_passing ASC`,
        [employee.id]
      );

      const educationRecords = educationResult.rows.map((row) =>
        normalizeDates(row as Record<string, unknown>)
      );

      // Previous employment records.
      const previousEmploymentResult = await client.query(
        `SELECT *
         FROM public.employee_previous_employment
         WHERE employee_id = $1
         ORDER BY employment_start_date DESC`,
        [employee.id]
      );

      const previousEmploymentRecords = previousEmploymentResult.rows.map(
        (row) => normalizeDates(row as Record<string, unknown>)
      );

      // Employee documents.
      const documentsResult = await client.query(
        `SELECT *
         FROM public.employee_documents
         WHERE employee_id = $1
         ORDER BY uploaded_at DESC`,
        [employee.id]
      );

      const documentRows = documentsResult.rows as Record<string, unknown>[];

      const hasBankPassbook = documentRows.some(
        (doc) =>
          String(doc.document_type ?? "").trim().toLowerCase() ===
          "bank passbook"
      );

      let bankDetails = {
        bank_name: null as string | null,
        bank_account_number: null as string | null,
        ifsc_code: null as string | null,
      };

      if (hasBankPassbook) {
        const bankResult = await client.query<{
          bank_name: string | null;
          bank_account_number: string | null;
          ifsc_code: string | null;
        }>(
          `SELECT bank_name, bank_account_number, ifsc_code
           FROM public.employees
           WHERE id = $1
           LIMIT 1`,
          [employee.id]
        );

        const bankEmployee = bankResult.rows[0];

        bankDetails = {
          bank_name: bankEmployee?.bank_name ?? null,
          bank_account_number:
            bankEmployee?.bank_account_number ?? null,
          ifsc_code: bankEmployee?.ifsc_code ?? null,
        };
      }

      const documents = documentRows.map((doc) => {
        const isBankPassbook =
          String(doc.document_type ?? "").trim().toLowerCase() ===
          "bank passbook";

        return {
          ...normalizeDates(doc),
          ...(isBankPassbook ? bankDetails : {}),
        };
      }) as EmployeeDocument[];

      return {
        employee: employeeWithManager,
        documents,
        educationRecords,
        previousEmploymentRecords,
        role,
      };
    }
  );

  if (!result) {
    return notFound();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <nav className="flex items-center space-x-2 text-xs font-semibold text-slate-400">
        <Link
          href="/dashboard"
          className="transition-colors hover:text-indigo-600"
        >
          Dashboard
        </Link>

        <ChevronRight className="h-3.5 w-3.5" />

        <Link
          href="/dashboard/employees"
          className="transition-colors hover:text-indigo-600"
        >
          Employees
        </Link>

        <ChevronRight className="h-3.5 w-3.5" />

        <span className="font-bold text-slate-900">
          {result.employee.first_name} {result.employee.last_name}
        </span>
      </nav>

      <EmployeeDetail
        employee={result.employee as Employee}
        documents={result.documents}
        educationRecords={result.educationRecords}
        previousEmploymentRecords={result.previousEmploymentRecords}
        role={result.role}
      />
    </div>
  );
}
