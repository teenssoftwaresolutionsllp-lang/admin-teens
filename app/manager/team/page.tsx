
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import Link from "next/link";
import {
  Users,
  ArrowLeft,
  BriefcaseBusiness,
} from "lucide-react";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function normalizeStatus(status?: string | null) {
  return String(status || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function isActiveEmployee(status?: string | null) {
  const value = normalizeStatus(status);

  return ![
    "terminated",
    "resigned",
    "inactive",
    "terminated_member",
    "resigned_member",
  ].includes(value);
}

export default async function ManagerTeamPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const managerData = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query(
        `SELECT role
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId]
      );

      const role = String(profileResult.rows[0]?.role || "").toLowerCase();

      if (role !== "employee") {
        return { accessDenied: true as const, employees: [], projects: [] };
      }

      const managerResult = await client.query(
        `SELECT id, is_reporting_manager
         FROM public.employees
         WHERE user_id = $1
         LIMIT 1`,
        [actorId]
      );

      const manager = managerResult.rows[0];

      if (!manager || manager.is_reporting_manager !== true) {
        return { accessDenied: true as const, employees: [], projects: [] };
      }

      const employeeResult = await client.query(
        `SELECT
           id, employee_id, first_name, last_name, email,
           designation, status, project_id
         FROM public.employees
         WHERE reporting_manager_id = $1
         ORDER BY first_name ASC`,
        [manager.id]
      );

      const employees = employeeResult.rows;

      const projectIds = Array.from(
        new Set(
          employees
            .map((employee: any) => employee.project_id)
            .filter(Boolean)
        )
      );

      const projectResult = projectIds.length > 0
        ? await client.query(
            `SELECT id, name
             FROM public.projects
             WHERE id = ANY($1::uuid[])`,
            [projectIds]
          )
        : { rows: [] };

      return {
        accessDenied: false as const,
        employees,
        projects: projectResult.rows,
      };
    }
  );

  if (managerData.accessDenied) {
    redirect("/portal");
  }

  const activeEmployees = managerData.employees.filter(
    (employee: any) => isActiveEmployee(employee.status)
  );

  const projectMap = new Map(
    managerData.projects.map((project: any) => [
      project.id,
      project.name,
    ])
  );

  return (
    <div className="min-h-screen bg-[#f5f6f8] p-4 text-slate-900 sm:p-6 lg:p-8">

      {/* HEADER */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">

        <div>
          <Link
            href="/manager"
            className="mb-3 inline-flex items-center gap-2 text-sm font-medium text-purple-700 hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Dashboard
          </Link>

          <h1 className="text-2xl font-bold">
            Team Members
          </h1>

          <p className="mt-1 text-sm text-slate-500">
            View all active employees assigned to you.
          </p>
        </div>

        {/* ACTIVE TEAM COUNT */}
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <div className="rounded-lg bg-purple-50 p-2">
            <Users className="h-5 w-5 text-purple-700" />
          </div>

          <div>
            <p className="text-xs text-slate-500">
              Active Team Members
            </p>

            <p className="text-xl font-bold text-slate-900">
              {activeEmployees.length}
            </p>
          </div>
        </div>
      </div>

      {/* EMPLOYEE TABLE CARD */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">

        {/* TABLE HEADER */}
        <div className="border-b border-slate-100 p-5">
          <h2 className="text-base font-bold">
            Employee Details
          </h2>

          <p className="mt-1 text-xs text-slate-500">
            Name, Employee ID, Designation and Assigned Project
          </p>
        </div>

        {activeEmployees.length === 0 ? (
          <div className="px-4 py-16 text-center">
            <Users className="mx-auto mb-3 h-10 w-10 text-slate-300" />

            <h3 className="text-sm font-semibold text-slate-700">
              No active team members found
            </h3>

            <p className="mt-1 text-xs text-slate-400">
              Active employees assigned to you will appear here.
            </p>
          </div>
        ) : (
          <>
            {/* SCROLLABLE TABLE */}
            <div className="max-h-[550px] overflow-x-auto overflow-y-auto">

              <table className="w-full min-w-[800px] border-collapse text-left">

                {/* STICKY TABLE HEADER */}
                <thead className="sticky top-0 z-10 bg-slate-100">
                  <tr>
                    <th className="px-6 py-4 text-xs font-bold uppercase tracking-wide text-slate-600">
                      S.No
                    </th>

                    <th className="px-6 py-4 text-xs font-bold uppercase tracking-wide text-slate-600">
                      Employee Name
                    </th>

                    <th className="px-6 py-4 text-xs font-bold uppercase tracking-wide text-slate-600">
                      Employee ID
                    </th>

                    <th className="px-6 py-4 text-xs font-bold uppercase tracking-wide text-slate-600">
                      Designation
                    </th>

                    <th className="px-6 py-4 text-xs font-bold uppercase tracking-wide text-slate-600">
                      Project
                    </th>

                    <th className="px-6 py-4 text-xs font-bold uppercase tracking-wide text-slate-600">
                      Status
                    </th>
                  </tr>
                </thead>

                {/* TABLE BODY */}
                <tbody className="divide-y divide-slate-100">

                  {activeEmployees.map((employee, index) => {
                    const fullName = [
                      employee.first_name,
                      employee.last_name,
                    ]
                      .filter(Boolean)
                      .join(" ");

                    const projectName = employee.project_id
                      ? projectMap.get(employee.project_id)
                      : null;

                    return (
                      <tr
                        key={employee.id}
                        className="transition hover:bg-slate-50"
                      >
                        <td className="px-6 py-4 text-sm text-slate-500">
                          {index + 1}
                        </td>

                        <td className="px-6 py-4">
                          <p className="text-sm font-bold text-slate-900">
                            {fullName || "Unknown Employee"}
                          </p>

                          <p className="mt-1 text-xs text-slate-400">
                            {employee.email || "-"}
                          </p>
                        </td>

                        <td className="px-6 py-4 text-sm font-medium text-slate-700">
                          {employee.employee_id || "-"}
                        </td>

                        <td className="px-6 py-4 text-sm text-slate-600">
                          {employee.designation || "Employee"}
                        </td>

                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            <BriefcaseBusiness className="h-4 w-4 shrink-0 text-purple-500" />

                            <span className="text-sm text-slate-700">
                              {projectName || "Not Assigned"}
                            </span>
                          </div>
                        </td>

                        <td className="px-6 py-4">
                          <span className="inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                            Active
                          </span>
                        </td>
                      </tr>
                    );
                  })}

                </tbody>
              </table>
            </div>

            {/* TABLE FOOTER */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-6 py-4">

              <p className="text-xs text-slate-500">
                Showing {activeEmployees.length} active employees
              </p>

              <p className="text-xs font-medium text-slate-600">
                Reporting Manager Team
              </p>

            </div>
          </>
        )}
      </div>
    </div>
  );
}
