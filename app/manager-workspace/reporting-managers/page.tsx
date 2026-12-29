
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  FolderKanban,
  RefreshCw,
  Search,
  Users,
  UserCheck,
  BriefcaseBusiness,
  CheckCircle2,
  UserRound,
} from "lucide-react";

import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import { createClient as createSupabaseBrowserClient } from "@/lib/supabase-browser";
import type { Profile } from "@/lib/types";

type ReportingManager = {
  id: string;
  name: string;
  initials: string;
  projects: number;
  employees: number;
  workload: number | null;
  color: string;
};

type DashboardResponse = {
  success: boolean;
  reportingManagers?: ReportingManager[];
  message?: string;
};

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function getAvatarColor(color: string) {
  const colors: Record<string, string> = {
    blue: "bg-blue-100 text-blue-700",
    violet: "bg-violet-100 text-violet-700",
    green: "bg-emerald-100 text-emerald-700",
    orange: "bg-orange-100 text-orange-700",
    pink: "bg-pink-100 text-pink-700",
    cyan: "bg-cyan-100 text-cyan-700",
  };

  return colors[color.toLowerCase()] || colors.blue;
}

export default function ReportingManagersPage() {
  const router = useRouter();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  const [reportingManagers, setReportingManagers] = useState<
    ReportingManager[]
  >([]);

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
        console.error("Profile loading error:", err);

        if (!cancelled) {
          router.replace("/login");
        }
      } finally {
        if (!cancelled) {
          setProfileLoading(false);
        }
      }
    }

    void loadProfile();

    return () => {
      cancelled = true;
    };
  }, [router]);

  // Load reporting managers
  const loadReportingManagers = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/project-manager/dashboard", {
        method: "GET",
        cache: "no-store",
      });

      const result: DashboardResponse = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Unable to load reporting managers."
        );
      }

      const managers = (result.reportingManagers ?? []).map((manager) => ({
        id: String(manager.id),
        name: String(manager.name || "Unnamed Manager"),
        initials: String(
          manager.initials || getInitials(manager.name || "Manager")
        ),
        projects: Number(manager.projects ?? 0),
        employees: Number(manager.employees ?? 0),
        workload:
          typeof manager.workload === "number"
            ? manager.workload
            : null,
        color: String(manager.color || "blue"),
      }));

      setReportingManagers(managers);
    } catch (err) {
      console.error("Reporting managers loading error:", err);

      setError(
        err instanceof Error
          ? err.message
          : "Unable to load reporting managers."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/reporting-managers", {
      method: "GET",
      cache: "no-store",
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to load reporting managers.");
        }
        return data;
      })
      .then((data) => {
        if (!active) return;
        const managers: ReportingManager[] = (
          Array.isArray(data.reportingManagers) ? data.reportingManagers : []
        ).map((manager: Record<string, unknown>) => ({
          id: String(manager.id || ""),
          employee_id: String(manager.employee_id || ""),
          name: String(manager.name || "Unknown Manager"),
          email: String(manager.email || ""),
          designation: String(manager.designation || "Reporting Manager"),
          department: String(manager.department || "Unassigned"),
          status: String(manager.status || "active"),
          assignedEmployees: Number(manager.assignedEmployees || 0),
          workload:
            typeof manager.workload === "number" ? manager.workload : null,
          color: String(manager.color || "blue"),
        }));
        setReportingManagers(managers);
        setError("");
      })
      .catch((err) => {
        console.error("Reporting managers loading error:", err);
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load reporting managers."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Search reporting managers
  const filteredManagers = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return reportingManagers;

    return reportingManagers.filter((manager) =>
      [
        manager.name,
        manager.id,
        manager.projects.toString(),
        manager.employees.toString(),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query)
    );
  }, [reportingManagers, search]);

  // Statistics
  const totalManagers = reportingManagers.length;

  const totalMembers = reportingManagers.reduce(
    (total, manager) => total + manager.employees,
    0
  );

  const managersWithProjects = reportingManagers.filter(
    (manager) => manager.projects > 0
  ).length;

  const managersWithoutMembers = reportingManagers.filter(
    (manager) => manager.employees === 0
  ).length;

  return (
    <div className="flex h-[100dvh] min-h-0 w-full overflow-hidden bg-[#F4F6FB] text-slate-900">

      {/* PROJECT MANAGER SIDEBAR */}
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

        {/* PAGE CONTENT */}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div className="mx-auto w-full max-w-[1700px] space-y-6 p-4 sm:p-5 lg:p-6">

            {/* PAGE HEADER */}
            <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2 text-blue-600">
                  <UserCheck size={20} />

                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Manager Workspace
                  </span>
                </div>

                <h1 className="mt-2 text-2xl font-bold text-slate-900">
                  Reporting Managers
                </h1>

                <p className="mt-1 text-sm text-slate-500">
                  View reporting managers and their assigned team members.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void loadReportingManagers()}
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

            {/* ERROR */}
            {error && (
              <div className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                <AlertCircle size={18} />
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
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">
                    Total Reporting Managers
                  </p>
                  <UserCheck size={22} className="text-blue-600" />
                </div>

                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {totalManagers}
                </h2>

                <p className="mt-1 text-xs text-slate-400">
                  Reporting managers in workspace
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">
                    Total Team Members
                  </p>
                  <Users size={22} className="text-violet-600" />
                </div>

                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {totalMembers}
                </h2>

                <p className="mt-1 text-xs text-slate-400">
                  Members reporting to these managers
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">
                    Managers With Projects
                  </p>
                  <FolderKanban size={22} className="text-emerald-600" />
                </div>

                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {managersWithProjects}
                </h2>

                <p className="mt-1 text-xs text-slate-400">
                  Managers assigned to projects
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">
                    Without Team Members
                  </p>
                  <UserRound size={22} className="text-orange-600" />
                </div>

                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {managersWithoutMembers}
                </h2>

                <p className="mt-1 text-xs text-slate-400">
                  Managers with no assigned members
                </p>
              </div>

            </section>

            {/* REPORTING MANAGERS LIST */}
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">

              <div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:p-5">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    All Reporting Managers
                  </h2>

                  <p className="mt-1 text-xs text-slate-500">
                    Showing {filteredManagers.length} of {totalManagers} reporting managers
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
                    placeholder="Search reporting managers..."
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none focus:border-blue-400 focus:bg-white"
                  />
                </div>
              </div>

              {loading ? (
                <div className="flex min-h-[220px] items-center justify-center gap-3 text-sm text-slate-500">
                  <RefreshCw size={18} className="animate-spin" />
                  Loading reporting managers...
                </div>
              ) : filteredManagers.length === 0 ? (
                <div className="flex min-h-[250px] flex-col items-center justify-center px-4 text-center">
                  <UserCheck size={38} className="text-slate-300" />

                  <h3 className="mt-3 text-sm font-semibold text-slate-700">
                    No reporting managers found
                  </h3>

                  <p className="mt-1 text-xs text-slate-400">
                    {search
                      ? "Try another search term."
                      : "There are no reporting managers available."}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[750px] text-left">

                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50 text-xs text-slate-500">
                        <th className="px-5 py-4 font-semibold">
                          Reporting Manager
                        </th>

                        <th className="px-4 py-4 font-semibold">
                          Team Members
                        </th>

                        <th className="px-4 py-4 font-semibold">
                          Assigned Projects
                        </th>

                        <th className="px-4 py-4 font-semibold">
                          Workload
                        </th>

                        <th className="px-4 py-4 font-semibold">
                          Team Status
                        </th>
                      </tr>
                    </thead>

                    <tbody>
                      {filteredManagers.map((manager) => (
                        <tr
                          key={manager.id}
                          className="border-b border-slate-100 last:border-0 hover:bg-slate-50"
                        >
                          {/* MANAGER */}
                          <td className="px-5 py-4">
                            <div className="flex items-center gap-3">
                              <div
                                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold ${getAvatarColor(
                                  manager.color
                                )}`}
                              >
                                {manager.initials ||
                                  getInitials(manager.name)}
                              </div>

                              <div>
                                <p className="text-sm font-semibold text-slate-800">
                                  {manager.name}
                                </p>

                                <p className="mt-1 text-[11px] text-slate-400">
                                  Manager ID: {manager.id}
                                </p>
                              </div>
                            </div>
                          </td>

                          {/* TEAM MEMBERS */}
                          <td className="px-4 py-4">
                            <div className="flex items-center gap-2">
                              <Users
                                size={15}
                                className="text-violet-600"
                              />

                              <span className="text-sm font-semibold text-slate-700">
                                {manager.employees}
                              </span>

                              <span className="text-xs text-slate-400">
                                members
                              </span>
                            </div>
                          </td>

                          {/* PROJECTS */}
                          <td className="px-4 py-4">
                            <div className="flex items-center gap-2">
                              <BriefcaseBusiness
                                size={15}
                                className="text-blue-600"
                              />

                              <span className="text-sm font-semibold text-slate-700">
                                {manager.projects}
                              </span>

                              <span className="text-xs text-slate-400">
                                projects
                              </span>
                            </div>
                          </td>

                          {/* WORKLOAD */}
                          <td className="px-4 py-4">
                            {manager.workload !== null ? (
                              <div className="w-28">
                                <div className="mb-1 flex justify-between text-[10px] font-semibold text-slate-600">
                                  <span>
                                    {manager.workload}%
                                  </span>
                                </div>

                                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                                  <div
                                    className="h-full rounded-full bg-blue-600"
                                    style={{
                                      width: `${Math.max(
                                        0,
                                        Math.min(100, manager.workload)
                                      )}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">
                                Not available
                              </span>
                            )}
                          </td>

                          {/* TEAM STATUS */}
                          <td className="px-4 py-4">
                            {manager.employees > 0 ? (
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-[10px] font-semibold text-emerald-700">
                                <CheckCircle2 size={12} />
                                Team Assigned
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full bg-amber-50 px-3 py-1.5 text-[10px] font-semibold text-amber-700">
                                No Members
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>

                  </table>
                </div>
              )}

              <div className="border-t border-slate-100 px-5 py-3">
                <p className="text-[11px] text-slate-500">
                  {filteredManagers.length} reporting managers displayed
                </p>
              </div>

            </section>

          </div>
        </div>
      </main>
    </div>
  );
}
