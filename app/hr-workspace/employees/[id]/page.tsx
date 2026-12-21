import { createAdminClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";
import EmployeeDetail from "@/components/EmployeeDetail";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import {
  getHrAccessContext,
  hasPermission,
} from "@/lib/hr-permissions";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { notFound } from "next/navigation";
import type { Employee, EmployeeDocument } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HrEmployeeDetailPage(props: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await props.params;
  const ctx = await getHrAccessContext();

  if (!ctx || !ctx.isPromotedHR) {
    return (
      <AccessDeniedCard
        title="Employee Profile Access Denied"
        message="You do not have active Employee Management HR permissions."
      />
    );
  }

  const employee = await DataStore.getEmployeeById(id);
  if (!employee) {
    return notFound();
  }

  const canView =
    hasPermission(
      ctx,
      "employees.directory",
      "view",
      employee.department_id ?? null
    ) ||
    hasPermission(
      ctx,
      "employees.profiles",
      "view",
      employee.department_id ?? null
    );

  if (!canView) {
    return (
      <AccessDeniedCard
        title="Department Scope Restricted"
        message="You do not have permission to view employees in this department."
        backHref="/hr-workspace/employees"
        backLabel="Back to Employee Directory"
      />
    );
  }

  const adminClient = await createAdminClient();

  let reportingManagerName = "Not Assigned";
  if (employee.reporting_manager_id) {
    const { data: manager } = await adminClient
      .from("employees")
      .select("first_name, last_name, employee_id")
      .eq("id", employee.reporting_manager_id)
      .maybeSingle();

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

  const [educationRes, prevEmpRes, docsRes] = await Promise.all([
    adminClient
      .from("employee_education")
      .select("*")
      .eq("employee_id", employee.id)
      .order("year_of_passing", { ascending: true }),
    adminClient
      .from("employee_previous_employment")
      .select("*")
      .eq("employee_id", employee.id)
      .order("employment_start_date", { ascending: false }),
    adminClient
      .from("employee_documents")
      .select("*")
      .eq("employee_id", employee.id)
      .order("uploaded_at", { ascending: false }),
  ]);

  const canViewDocuments = hasPermission(
    ctx,
    "employees.documents",
    "view",
    employee.department_id ?? null
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <nav className="flex items-center space-x-2 text-xs font-semibold text-slate-400">
        <Link
          href="/hr-workspace"
          className="transition-colors hover:text-indigo-600"
        >
          HR Workspace
        </Link>

        <ChevronRight className="h-3.5 w-3.5" />

        <Link
          href="/hr-workspace/employees"
          className="transition-colors hover:text-indigo-600"
        >
          Employees
        </Link>

        <ChevronRight className="h-3.5 w-3.5" />

        <span className="font-bold text-slate-900">
          {employee.first_name} {employee.last_name}
        </span>
      </nav>

      <EmployeeDetail
        employee={employeeWithManager as Employee}
        documents={
          canViewDocuments ? ((docsRes.data ?? []) as EmployeeDocument[]) : []
        }
        educationRecords={educationRes.data ?? []}
        previousEmploymentRecords={prevEmpRes.data ?? []}
        resignationRequests={[]}
        resignationRevertRequests={[]}
        role={ctx.role}
      />
    </div>
  );
}
