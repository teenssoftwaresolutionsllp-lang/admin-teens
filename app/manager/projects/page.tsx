
import { createClient, createAdminClient } from "@/lib/supabase-server";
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
  // AUTHENTICATION
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // PROFILE
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile || String(profile.role).toLowerCase() !== "employee") {
    redirect("/portal");
  }

  // ADMIN CLIENT
  const admin = await createAdminClient();

  // REPORTING MANAGER DETAILS
  const { data: manager, error: managerError } = await admin
    .from("employees")
    .select("id, first_name, last_name, is_reporting_manager")
    .eq("user_id", user.id)
    .maybeSingle();

  if (
    managerError ||
    !manager ||
    manager.is_reporting_manager !== true
  ) {
    redirect("/portal");
  }

  // INDIA TODAY
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  // DIRECT TEAM MEMBERS
  const { data: teamData, error: teamError } = await admin
    .from("employees")
    .select(
      "id, project_id, status, planned_last_working_date, exit_date"
    )
    .eq("reporting_manager_id", manager.id);

  if (teamError) {
    console.error("Team fetch error:", teamError.message);
  }

  // FILTER ACTIVE TEAM MEMBERS
  const teamMembers = (teamData || []).filter((member) => {
    const status = normalizeStatus(member.status);

    if (
      ["terminated", "inactive", "laid_off", "resigned"].includes(status)
    ) {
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

  // FETCH PROJECTS ASSIGNED DIRECTLY TO THIS REPORTING MANAGER
  const { data: assignmentData, error: assignmentError } = await admin
    .from("project_reporting_managers")
    .select("project_id")
    .eq("reporting_manager_employee_id", manager.id)
    .eq("is_active", true);

  if (assignmentError) {
    console.error(
      "Reporting Manager project assignment fetch error:",
      assignmentError.message
    );
  }

  // PROJECT IDS FROM PROJECT MANAGER ASSIGNMENTS
  const assignedProjectIds = Array.from(
    new Set(
      (assignmentData || [])
        .map((assignment) => assignment.project_id)
        .filter(
          (id): id is string =>
            typeof id === "string" && id.length > 0
        )
    )
  );

  // FETCH PROJECT DETAILS
  const { data: projectsData, error: projectsError } =
    assignedProjectIds.length > 0
      ? await admin
          .from("projects")
          .select(
            "id, name, timezone, shift_start_time, shift_end_time"
          )
          .in("id", assignedProjectIds)
          .order("name", { ascending: true })
      : { data: [], error: null };

  if (projectsError) {
    console.error("Projects fetch error:", projectsError.message);
  }

  const projects = projectsData || [];

  const managerName = [
    manager.first_name,
    manager.last_name,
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
      <div className="min-h-full p-3 sm:p-4 lg:p-5">

        {/* HEADER */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <Link
              href="/manager"
              className="mb-2 inline-flex items-center gap-1 text-[9px] font-semibold text-purple-700 hover:underline sm:text-xs"
            >
              <ArrowLeft className="h-3 w-3" />
              Back to Overview
            </Link>

            <h1 className="text-base font-bold sm:text-lg">
              My Team Projects
            </h1>

            <p className="mt-1 text-[9px] text-slate-500 sm:text-xs">
              Projects assigned to {managerName || "your team"}
            </p>
          </div>

          {/* TOTAL PROJECTS */}
          <div className="flex items-center gap-2 rounded-lg border border-purple-100 bg-white px-2.5 py-2 shadow-sm">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-purple-50 text-purple-700">
              <FolderKanban className="h-3.5 w-3.5" />
            </div>

            <div>
              <p className="text-[9px] font-medium text-slate-500 sm:text-[10px]">
                Total Projects
              </p>

              <p className="text-base font-bold text-purple-700 sm:text-lg">
                {projects.length}
              </p>
            </div>
          </div>
        </div>

        {/* PROJECT CARDS */}
        {projects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white py-10 text-center">
            <FolderKanban className="mx-auto mb-2 h-7 w-7 text-slate-300" />

            <h2 className="text-xs font-bold text-slate-700 sm:text-sm">
              No Projects Found
            </h2>

            <p className="mt-1 text-[10px] text-slate-400 sm:text-xs">
              Projects assigned to your team will appear here.
            </p>
          </div>
        ) : (
          <>
            <div className="mb-2">
              <h2 className="text-[10px] font-bold text-slate-700 sm:text-xs">
                All Projects ({projects.length})
              </h2>
            </div>

            {/* PROJECT GRID */}
            <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:gap-4">
              {projects.map((project) => {
                const memberCount = teamMembers.filter(
                  (member) => member.project_id === project.id
                ).length;

                return (
                  <div
                    key={project.id}
                    className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white p-2 shadow-sm transition hover:border-purple-200 hover:shadow-md sm:rounded-xl sm:p-3 lg:p-4"
                  >
                    {/* PROJECT LABEL */}
                    <div className="mb-2 flex flex-wrap items-center gap-1.5">
                      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-purple-50 text-purple-700 sm:h-8 sm:w-8">
                        <FolderKanban className="h-3 w-3 sm:h-4 sm:w-4" />
                      </div>

                      <span className="rounded-full bg-purple-50 px-1.5 py-1 text-[7px] font-bold text-purple-700 sm:px-2 sm:text-[9px]">
                        Team Project
                      </span>
                    </div>

                    {/* PROJECT NAME */}
                    <h3 className="break-words text-[10px] font-bold leading-tight text-slate-900 sm:text-xs lg:text-sm">
                      {project.name}
                    </h3>

                    <p className="mt-1 text-[8px] font-semibold text-slate-500 sm:text-[10px]">
                      Project configuration
                    </p>

                    {/* PROJECT DETAILS */}
                    <div className="mt-3 space-y-2 border-t border-slate-100 pt-2">

                      {/* TEAM MEMBERS */}
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex min-w-0 items-center gap-1 text-[8px] font-bold text-slate-600 sm:text-[10px]">
                          <Users className="h-3 w-3 shrink-0 text-purple-600" />
                          <span>Team Members</span>
                        </div>

                        <span className="text-[9px] font-bold text-slate-900 sm:text-xs">
                          {memberCount}
                        </span>
                      </div>

                      {/* TIMEZONE */}
                      {project.timezone && (
                        <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                          <span className="text-[8px] font-bold text-slate-600 sm:text-[10px]">
                            Timezone
                          </span>

                          <span className="break-all text-[8px] font-bold text-slate-900 sm:text-right sm:text-[10px]">
                            {project.timezone}
                          </span>
                        </div>
                      )}

                      {/* SHIFT */}
                      {project.shift_start_time &&
                        project.shift_end_time && (
                          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                            <div className="flex items-center gap-1 text-[8px] font-bold text-slate-600 sm:text-[10px]">
                              <Clock3 className="h-3 w-3 shrink-0 text-purple-600" />
                              Shift
                            </div>

                            <span className="break-words text-[8px] font-bold text-slate-900 sm:text-right sm:text-[10px]">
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
        <footer className="mt-5 border-t border-slate-200 pt-3 text-[9px] text-slate-400 sm:text-[10px]">
          © 2026 Teens Software Solutions LLP
        </footer>
      </div>
    </div>
  );
}
