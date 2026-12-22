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
};

type DashboardResponse = {
  success: boolean;
  projects?: Array<Record<string, unknown>>;
  message?: string;
};

function mapProject(project: Record<string, unknown>): Project {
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
  };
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

    if (!query) return projects;

    return projects.filter((project) =>
      [
        project.name,
        project.code,
        project.manager,
        project.status,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query)
    );
  }, [projects, search]);

  // Project statistics
  const activeCount = projects.filter((project) => {
    const status = project.status.toLowerCase();

    return status === "active" || status.includes("progress");
  }).length;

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
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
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
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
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
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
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
              </div>
            </section>

            {/* PROJECT LIST */}
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:p-5">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    All Projects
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
                            <p className="text-sm font-semibold text-slate-800">
                              {project.name}
                            </p>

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
    </div>
  );
}
