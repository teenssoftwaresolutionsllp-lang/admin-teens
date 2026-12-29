"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  FolderKanban,
  RefreshCw,
  Search,
  CalendarDays,
  Users,
  CheckCircle2,
  X,
} from "lucide-react";

import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import { createClient as createSupabaseBrowserClient } from "@/lib/supabase-browser";
import type { Profile } from "@/lib/types";

type Project = {
  id: string;
  code: string;
  name: string;
  manager: string;
  employees: number;
  progress: number;
  status: string;
  dueDate: string;
  description?: string;
  startDate?: string;
  priority?: string;
  reportingManagers: ProjectPerson[];
  assignedEmployees: ProjectPerson[];
};

type ProjectPerson = {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  designation: string;
  status: string;
};

type DashboardResponse = {
  success: boolean;
  projects?: Array<Record<string, unknown>>;
  message?: string;
};

function mapProject(project: Record<string, unknown>): Project {
  const mapPeople = (value: unknown): ProjectPerson[] =>
    Array.isArray(value)
      ? value.flatMap((person) => {
          if (!person || typeof person !== "object") return [];

          const record = person as Record<string, unknown>;

          return [{
            id: String(record.id ?? ""),
            employeeId: String(record.employeeId ?? ""),
            name: String(record.name ?? "Unknown"),
            email: String(record.email ?? ""),
            designation: String(record.designation ?? ""),
            status: String(record.status ?? "Unknown"),
          }];
        })
      : [];

  return {
    id: String(project.id ?? ""),
    code: String(project.code ?? ""),
    name: String(project.name ?? "Untitled Project"),
    manager: String(project.manager ?? "Not Assigned"),
    employees: Number(project.employees ?? 0),
    progress: Number(project.progress ?? 0),
    status: String(project.status ?? "Planning"),
    dueDate: String(
      project.dueDate ?? project.end_date ?? project.endDate ?? ""
    ),
    description: String(project.description ?? ""),
    startDate: String(project.startDate ?? ""),
    priority: String(project.priority ?? ""),
    reportingManagers: mapPeople(project.reportingManagers),
    assignedEmployees: mapPeople(project.assignedEmployees),
  };
}

function isActiveProject(project: Project) {
  const status = project.status.toLowerCase();
  return status === "active" || status.includes("progress");
}

function getStatusClass(status: string) {
  const value = status.toLowerCase().replaceAll("_", " ");

  if (value.includes("complete")) {
    return "bg-emerald-50 text-emerald-700";
  }

  if (value.includes("active") || value.includes("progress")) {
    return "bg-blue-50 text-blue-700";
  }

  if (value.includes("hold")) {
    return "bg-rose-50 text-rose-700";
  }

  if (value.includes("cancel")) {
    return "bg-slate-100 text-slate-600";
  }

  return "bg-amber-50 text-amber-700";
}

function formatDueDate(value: string) {
  if (!value || value === "Not Set") return "Not Set";

  const date = new Date(`${value.slice(0, 10)}T00:00:00`);

  if (Number.isNaN(date.getTime())) return "Not Set";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function ManagerWorkspaceProjectsPage() {
  const router = useRouter();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);

  const [mobileOpen, setMobileOpen] = useState(false);

  const [projects, setProjects] = useState<Project[]>([]);
  const [search, setSearch] = useState("");
  const [projectFilter, setProjectFilter] = useState<
    "all" | "active" | "completed"
  >("all");
  const [selectedProject, setSelectedProject] =
    useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Load logged-in profile
  useEffect(() => {
    let cancelled = false;

    async function loadProfile() {
      try {
        const supabase = createSupabaseBrowserClient();

        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          router.replace("/login");
          return;
        }

        const { data: profileData, error: profileError } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", user.id)
          .maybeSingle();

        if (profileError) {
          throw profileError;
        }

        if (cancelled) return;

        const userProfile: Profile = {
          id: user.id,
          email: profileData?.email || user.email || "",
          full_name:
            profileData?.full_name ||
            user.user_metadata?.full_name ||
            user.user_metadata?.name ||
            user.email ||
            "Project Manager",
          role: "employee",
          avatar_url: profileData?.avatar_url || null,
          created_at: String(
            profileData?.created_at || user.created_at || ""
          ),
          updated_at: String(
            profileData?.updated_at ||
              profileData?.created_at ||
              user.updated_at ||
              user.created_at ||
              ""
          ),
        };

        setProfile(userProfile);
      } catch (err) {
        console.error("Project Manager profile loading error:", err);

        if (!cancelled) {
          router.replace("/login");
        }
      } finally {
        if (!cancelled) {
          setProfileLoading(false);
        }
      }
    }

    loadProfile().catch((err: unknown) => {
      console.error("Profile loading failed:", err);
    });

    return () => {
      cancelled = true;
    };
  }, [router]);

  // Load projects without using the void operator
  const loadProjects = useCallback((): void => {
    setLoading(true);
    setError("");

    fetch("/api/project-manager/dashboard", {
      method: "GET",
      cache: "no-store",
    })
      .then(async (response) => {
        const result: DashboardResponse = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.message || "Unable to load projects."
          );
        }

        setProjects((result.projects ?? []).map(mapProject));
      })
      .catch((err: unknown) => {
        console.error("Projects loading error:", err);

        setError(
          err instanceof Error
            ? err.message
            : "Unable to load projects."
        );
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  // Load projects when the page opens
  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadProjects();
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [loadProjects]);

  // Search projects
  const filteredProjects = useMemo(() => {
    const query = search.trim().toLowerCase();

    return projects.filter((project) => {
      const matchesFilter =
        projectFilter === "all" ||
        (projectFilter === "active" && isActiveProject(project)) ||
        (projectFilter === "completed" &&
          project.status.toLowerCase().includes("complete"));

      const matchesSearch =
        !query ||
        [
          project.name,
          project.code,
          project.manager,
          project.status,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query);

      return matchesFilter && matchesSearch;
    });
  }, [projects, projectFilter, search]);

  // Project statistics
  const activeCount = projects.filter(isActiveProject).length;

  const completedCount = projects.filter((project) =>
    project.status.toLowerCase().includes("complete")
  ).length;

  return (
    <div className="pm-page flex h-[100dvh] min-h-0 w-full overflow-hidden bg-[#F4F6FB] text-slate-900">
      {/* SIDEBAR */}
      <Sidebar
        role="employee"
        isProjectManager={true}
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
      />

      {/* MAIN CONTENT */}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* HEADER */}
        {profileLoading ? (
          <div className="flex h-16 shrink-0 items-center justify-center border-b border-slate-200 bg-white">
            <RefreshCw className="h-5 w-5 animate-spin text-blue-600" />
            <span className="ml-2 text-xs text-slate-500">
              Loading workspace...
            </span>
          </div>
        ) : profile ? (
          <Header
            profile={profile}
            onMenuClick={() => setMobileOpen(true)}
          />
        ) : null}

        {/* MAIN CONTENT SCROLLBAR */}
        <div className="pm-content-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div className="mx-auto w-full max-w-[1700px] space-y-6 p-4 sm:p-5 lg:p-6">
            {/* PAGE HEADER */}
            <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2 text-blue-600">
                  <FolderKanban size={20} />
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Manager Workspace
                  </span>
                </div>

                <h1 className="mt-2 text-2xl font-bold text-slate-900">
                  Projects
                </h1>

                <p className="mt-1 text-sm text-slate-500">
                  View and monitor all projects in your workspace.
                </p>
              </div>

              <button
                type="button"
                onClick={loadProjects}
                disabled={loading}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  size={15}
                  className={loading ? "animate-spin" : ""}
                />
                Refresh
              </button>
            </section>

            {/* ERROR MESSAGE */}
            {error && (
              <div className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                <AlertCircle size={18} className="shrink-0" />
                <span className="flex-1">{error}</span>

                <button
                  type="button"
                  onClick={() => setError("")}
                  aria-label="Close error"
                >
                  ×
                </button>
              </div>
            )}

            {/* STATISTICS */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <a
                href="#all-projects"
                onClick={() => setProjectFilter("all")}
                className={`block rounded-xl border bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  projectFilter === "all"
                    ? "border-blue-300 ring-1 ring-blue-100"
                    : "border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">
                    Total Projects
                  </p>
                  <FolderKanban className="text-blue-600" size={22} />
                </div>

                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {projects.length}
                </h2>

                <p className="mt-1 text-xs text-slate-400">
                  All registered projects
                </p>
              </a>

              <a
                href="#all-projects"
                onClick={() => setProjectFilter("active")}
                className={`block rounded-xl border bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  projectFilter === "active"
                    ? "border-blue-300 ring-1 ring-blue-100"
                    : "border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">
                    Active Projects
                  </p>
                  <Users className="text-blue-600" size={22} />
                </div>

                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {activeCount}
                </h2>

                <p className="mt-1 text-xs text-slate-400">
                  Currently in progress
                </p>
              </a>

              <a
                href="#all-projects"
                onClick={() => setProjectFilter("completed")}
                className={`block rounded-xl border bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  projectFilter === "completed"
                    ? "border-blue-300 ring-1 ring-blue-100"
                    : "border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">
                    Completed Projects
                  </p>
                  <CheckCircle2 className="text-emerald-600" size={22} />
                </div>

                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {completedCount}
                </h2>

                <p className="mt-1 text-xs text-slate-400">
                  Successfully completed
                </p>
              </a>
            </section>

            {/* PROJECT LIST */}
            <section
              id="all-projects"
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
            >
              <div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:p-5">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {projectFilter === "active"
                      ? "Active Projects"
                      : projectFilter === "completed"
                        ? "Completed Projects"
                        : "All Projects"}
                  </h2>

                  <p className="mt-1 text-xs text-slate-500">
                    Showing {filteredProjects.length} of {projects.length} projects
                  </p>
                </div>

                <div className="relative w-full sm:max-w-xs">
                  <Search
                    size={16}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />

                  <input
                    type="text"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search projects..."
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none focus:border-blue-400 focus:bg-white"
                  />
                </div>
              </div>

              {loading ? (
                <div className="flex min-h-[220px] items-center justify-center gap-3 text-sm text-slate-500">
                  <RefreshCw size={18} className="animate-spin" />
                  Loading projects...
                </div>
              ) : filteredProjects.length === 0 ? (
                <div className="flex min-h-[220px] flex-col items-center justify-center px-4 text-center">
                  <FolderKanban size={35} className="text-slate-300" />

                  <h3 className="mt-3 text-sm font-semibold text-slate-700">
                    No projects found
                  </h3>

                  <p className="mt-1 text-xs text-slate-400">
                    {search
                      ? "Try another search term."
                      : "There are no projects available."}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[850px] text-left">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50 text-xs text-slate-500">
                        <th className="px-5 py-4 font-semibold">
                          Project
                        </th>
                        <th className="px-4 py-4 font-semibold">
                          Manager
                        </th>
                        <th className="px-4 py-4 font-semibold">
                          Employees
                        </th>
                        <th className="px-4 py-4 font-semibold">
                          Progress
                        </th>
                        <th className="px-4 py-4 font-semibold">
                          Status
                        </th>
                        <th className="px-4 py-4 font-semibold">
                          Due Date
                        </th>
                      </tr>
                    </thead>

                    <tbody>
                      {filteredProjects.map((project) => (
                        <tr
                          key={project.id}
                          className="border-b border-slate-100 last:border-0 hover:bg-slate-50"
                        >
                          <td className="px-5 py-4">
                            <button
                              type="button"
                              onClick={() => setSelectedProject(project)}
                              className="text-left text-sm font-semibold text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                            >
                              {project.name}
                            </button>

                            <p className="mt-1 text-[11px] text-slate-400">
                              {project.code || project.id}
                            </p>
                          </td>

                          <td className="px-4 py-4 text-xs text-slate-600">
                            {project.manager}
                          </td>

                          <td className="px-4 py-4 text-xs text-slate-600">
                            {project.employees}
                          </td>

                          <td className="px-4 py-4">
                            <div className="w-28">
                              <div className="mb-1 flex justify-between text-[10px] font-semibold text-slate-600">
                                <span>{project.progress}%</span>
                              </div>

                              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-blue-600"
                                  style={{
                                    width: `${Math.max(
                                      0,
                                      Math.min(100, project.progress)
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </td>

                          <td className="px-4 py-4">
                            <span
                              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[10px] font-semibold ${getStatusClass(
                                project.status
                              )}`}
                            >
                              {project.status.replaceAll("_", " ")}
                            </span>
                          </td>

                          <td className="px-4 py-4">
                            <span className="flex items-center gap-2 text-xs text-slate-600">
                              <CalendarDays
                                size={14}
                                className="text-slate-400"
                              />
                              {formatDueDate(project.dueDate)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      </main>

      {selectedProject && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedProject(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="project-details-title"
            className="flex max-h-[calc(100dvh-2rem)] min-h-0 w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
          >
            <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 bg-white px-5 pb-4 pt-5 sm:px-6 sm:pt-6">
              <div>
                <h2
                  id="project-details-title"
                  className="text-xl font-bold text-slate-900"
                >
                  {selectedProject.name}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {selectedProject.code || selectedProject.id}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedProject(null)}
                aria-label="Close project details"
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X size={20} />
              </button>
            </header>

            <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto px-5 py-5 sm:px-6 sm:py-6 md:grid-cols-2">
              <section className="rounded-xl border border-slate-200 p-4">
                <h3 className="font-semibold text-slate-900">
                  Project details
                </h3>

                <dl className="mt-3 grid grid-cols-[120px_1fr] gap-x-3 gap-y-3 text-sm">
                  <dt className="text-slate-500">Status</dt>
                  <dd>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${getStatusClass(
                        selectedProject.status
                      )}`}
                    >
                      {selectedProject.status.replaceAll("_", " ")}
                    </span>
                  </dd>

                  <dt className="text-slate-500">Progress</dt>
                  <dd className="font-medium text-slate-800">
                    {selectedProject.progress}%
                  </dd>

                  <dt className="text-slate-500">Start date</dt>
                  <dd className="text-slate-800">
                    {selectedProject.startDate || "Not Set"}
                  </dd>

                  <dt className="text-slate-500">Due date</dt>
                  <dd className="text-slate-800">
                    {selectedProject.dueDate || "Not Set"}
                  </dd>

                  <dt className="text-slate-500">Priority</dt>
                  <dd className="capitalize text-slate-800">
                    {selectedProject.priority || "Not Set"}
                  </dd>

                  <dt className="text-slate-500">Description</dt>
                  <dd className="whitespace-pre-wrap text-slate-800">
                    {selectedProject.description || "No description provided."}
                  </dd>
                </dl>
              </section>

              <section className="rounded-xl border border-slate-200 p-4">
                <h3 className="font-semibold text-slate-900">
                  Reporting Managers ({selectedProject.reportingManagers.length})
                </h3>

                {selectedProject.reportingManagers.length > 0 ? (
                  <ul className="mt-3 space-y-3">
                    {selectedProject.reportingManagers.map((manager) => (
                      <li
                        key={manager.id}
                        className="rounded-lg bg-slate-50 p-3 text-sm"
                      >
                        <p className="font-semibold text-slate-900">
                          {manager.name}
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          Employee ID: {manager.employeeId || "Not Set"}
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          Designation: {manager.designation || "Not Set"}
                        </p>
                        {manager.email && (
                          <p className="mt-1 break-all text-xs text-slate-600">
                            Email: {manager.email}
                          </p>
                        )}
                        <p className="mt-1 text-xs text-slate-600">
                          Status: {manager.status}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">
                    No reporting manager assigned.
                  </p>
                )}
              </section>

              <section className="rounded-xl border border-slate-200 p-4 md:col-span-2">
                <h3 className="font-semibold text-slate-900">
                  Project Employees ({selectedProject.assignedEmployees.length})
                </h3>

                {selectedProject.assignedEmployees.length > 0 ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {selectedProject.assignedEmployees.map((employee) => (
                      <article
                        key={employee.id}
                        className="rounded-lg bg-slate-50 p-3 text-sm"
                      >
                        <p className="font-semibold text-slate-900">
                          {employee.name}
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          Employee ID: {employee.employeeId || "Not Set"}
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          Designation: {employee.designation || "Not Set"}
                        </p>
                        {employee.email && (
                          <p className="mt-1 break-all text-xs text-slate-600">
                            Email: {employee.email}
                          </p>
                        )}
                        <p className="mt-1 text-xs text-slate-600">
                          Status: {employee.status}
                        </p>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">
                    No employees assigned to this project.
                  </p>
                )}
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
