
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  FolderKanban,
  Users,
  Clock3,
  ArrowLeft,
} from "lucide-react";

function normalizeStatus(status?: string | null) {
  return String(status || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

export default async function ManagerProjectsPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const pageData = await withCognitoTransaction(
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
        return { accessDenied: true as const, manager: null, projects: [], teamMembers: [] };
      }

      const managerResult = await client.query(
        `SELECT id, first_name, last_name, is_reporting_manager
         FROM public.employees
         WHERE user_id = $1
         LIMIT 1`,
        [actorId]
      );

      const manager = managerResult.rows[0];

      if (!manager || manager.is_reporting_manager !== true) {
        return { accessDenied: true as const, manager: null, projects: [], teamMembers: [] };
      }

      const teamResult = await client.query(
        `SELECT
           id, project_id, status,
           planned_last_working_date, exit_date
         FROM public.employees
         WHERE reporting_manager_id = $1`,
        [manager.id]
      );

      const teamMembers = teamResult.rows.filter((member: any) => {
        const status = normalizeStatus(member.status);

        if (["terminated", "inactive", "laid_off"].includes(status)) {
          return false;
        }

        const lastWorkingDate =
          member.planned_last_working_date || member.exit_date;

        if (
          lastWorkingDate &&
          today > String(lastWorkingDate).slice(0, 10)
        ) {
          return false;
        }

        return true;
      });

      const projectIds = Array.from(
        new Set(
          teamMembers
            .map((member: any) => member.project_id)
            .filter(
              (id: unknown): id is string =>
                typeof id === "string" && id.length > 0
            )
        )
      );

      const projectsResult = projectIds.length > 0
        ? await client.query(
            `SELECT id, name, timezone, shift_start_time, shift_end_time
             FROM public.projects
             WHERE id = ANY($1::uuid[])
             ORDER BY name ASC`,
            [projectIds]
          )
        : { rows: [] };

      return {
        accessDenied: false as const,
        manager,
        projects: projectsResult.rows,
        teamMembers,
      };
    }
  );

  if (pageData.accessDenied || !pageData.manager) {
    redirect("/portal");
  }

  const projects = pageData.projects;
  const teamMembers = pageData.teamMembers;
  const managerName = [
    pageData.manager.first_name,
    pageData.manager.last_name,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className="h-screen w-full overflow-x-hidden overflow-y-scroll bg-[#f5f6f8] text-slate-900"
      style={{
        scrollbarWidth: "thin",
        scrollbarColor: "#94a3b8 #f1f5f9",
      }}
    >
      <div className="min-h-full p-4 sm:p-6 lg:p-7">

        {/* HEADER */}
        <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link
              href="/manager"
              className="mb-3 inline-flex items-center gap-2 text-xs font-semibold text-purple-700 hover:underline"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Overview
            </Link>

            <h1 className="text-2xl font-bold">
              My Team Projects
            </h1>

            <p className="mt-1 text-sm text-slate-500">
              Projects assigned to {managerName || "your team"}
            </p>
          </div>

          {/* TOTAL PROJECTS */}
          <div className="flex items-center gap-3 rounded-xl border border-purple-100 bg-white px-5 py-3 shadow-sm">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-purple-50 text-purple-700">
              <FolderKanban className="h-5 w-5" />
            </div>

            <div>
              <p className="text-xs font-medium text-slate-500">
                Total Projects
              </p>

              <p className="text-2xl font-bold text-purple-700">
                {projects.length}
              </p>
            </div>
          </div>
        </div>

        {/* PROJECT CARDS */}
        {projects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center">
            <FolderKanban className="mx-auto mb-3 h-10 w-10 text-slate-300" />

            <h2 className="text-base font-bold text-slate-700">
              No Projects Found
            </h2>

            <p className="mt-2 text-sm text-slate-400">
              Projects assigned to your team will appear here.
            </p>
          </div>
        ) : (
          <>
            <div className="mb-4">
              <h2 className="text-sm font-bold text-slate-700">
                All Projects ({projects.length})
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {projects.map((project) => {
                const memberCount = teamMembers.filter(
                  (member) => member.project_id === project.id
                ).length;

                return (
                  <div
                    key={project.id}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-purple-200 hover:shadow-md"
                  >
                    {/* PROJECT LABEL */}
                    <div className="mb-4 flex items-center gap-2">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
                        <FolderKanban className="h-5 w-5" />
                      </div>

                      <span className="rounded-full bg-purple-50 px-3 py-1 text-[10px] font-bold text-purple-700">
                        Team Project
                      </span>
                    </div>

                    {/* PROJECT NAME */}
                    <h3 className="text-base font-bold text-slate-900">
                      {project.name}
                    </h3>

                    <p className="mt-2 text-xs font-semibold text-slate-500">
                      Project configuration
                    </p>

                    {/* PROJECT DETAILS */}
                    <div className="mt-5 space-y-4 border-t border-slate-100 pt-4">

                      {/* TEAM MEMBERS */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-bold text-slate-600">
                          <Users className="h-4 w-4 text-purple-600" />
                          Team Members
                        </div>

                        <span className="text-sm font-bold text-slate-900">
                          {memberCount}
                        </span>
                      </div>

                      {/* TIMEZONE */}
                      {project.timezone && (
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-xs font-bold text-slate-600">
                            Timezone
                          </span>

                          <span className="text-xs font-bold text-slate-900">
                            {project.timezone}
                          </span>
                        </div>
                      )}

                      {/* SHIFT */}
                      {project.shift_start_time &&
                        project.shift_end_time && (
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2 text-xs font-bold text-slate-600">
                              <Clock3 className="h-4 w-4 text-purple-600" />
                              Shift
                            </div>

                            <span className="text-xs font-bold text-slate-900">
                              {project.shift_start_time} -{" "}
                              {project.shift_end_time}
                            </span>
                          </div>
                        )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* FOOTER */}
        <footer className="mt-8 border-t border-slate-200 pt-5 text-xs text-slate-400">
          © 2026 Teens Software Solutions LLP
        </footer>
      </div>
    </div>
  );
}
