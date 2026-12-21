
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Award,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  FileBarChart,
  Flag,
  FolderKanban,
  Info,
  Laptop,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  UserRoundCheck,
  Users,
  X,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import { createClient as createSupabaseBrowserClient } from "@/lib/supabase-browser";
import type { Profile } from "@/lib/types";

type ProjectStatus =
  | "In Progress"
  | "Planning"
  | "Completed"
  | "On Hold"
  | "Cancelled";

type Project = {
  id: string;
  code: string;
  name: string;
  manager: string;
  employees: number;
  progress: number;
  status: ProjectStatus;
  dueDate: string;
  description?: string;
  startDate?: string;
  priority?: string;
  managerIds?: string[];
};

type ReportingManager = {
  id: string;
  name: string;
  initials: string;
  projects: number;
  employees: number;
  workload: number | null;
  color: string;
};

type Assignment = {
  id: string;
  title: string;
  manager: string;
  date: string;
  type: "manager" | "project" | "employee";
};

type DashboardStatistics = {
  totalProjects: number;
  activeProjects: number;
  totalReportingManagers: number;
  totalProjectEmployees: number;
  unassignedProjects: number;
};

type DashboardResponse = {
  success: boolean;
  statistics?: DashboardStatistics;
  projects?: Array<Record<string, unknown>>;
  reportingManagers?: Array<{
    id: string;
    name: string;
    initials?: string;
    projects: number;
    employees: number;
    workload: number | null;
    color?: string;
  }>;
  assignments?: Assignment[];
  message?: string;
};

type NewProject = {
  name: string;
  description: string;
  clientCountry: string;
  timezone: string;
  startDate: string;
  endDate: string;
  priority: "low" | "medium" | "high";
  status: "active" | "completed" | "on_hold" | "cancelled";
  managerIds: string[];
};

const emptyStatistics: DashboardStatistics = {
  totalProjects: 0,
  activeProjects: 0,
  totalReportingManagers: 0,
  totalProjectEmployees: 0,
  unassignedProjects: 0,
};

const emptyProject: NewProject = {
  name: "",
  description: "",
  clientCountry: "",
  timezone: "",
  startDate: "",
  endDate: "",
  priority: "medium",
  status: "active",
  managerIds: [],
};

const countryTimezones: Record<string, string> = {
  India: "Asia/Kolkata",
  "United States": "America/New_York",
  "United Kingdom": "Europe/London",
  Canada: "America/Toronto",
  Australia: "Australia/Sydney",
  Singapore: "Asia/Singapore",
  UAE: "Asia/Dubai",
};

const timezoneOptions = [
  "Asia/Kolkata",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "America/Toronto",
  "America/Vancouver",
  "Australia/Sydney",
  "Australia/Melbourne",
  "Asia/Singapore",
  "Asia/Dubai",
];

const statusClass: Record<ProjectStatus, string> = {
  "In Progress": "bg-blue-50 text-blue-700",
  Planning: "bg-amber-50 text-amber-700",
  Completed: "bg-emerald-50 text-emerald-700",
  "On Hold": "bg-rose-50 text-rose-700",
  Cancelled: "bg-slate-100 text-slate-600",
};

const managerColors = [
  "#4F7DF3",
  "#17B890",
  "#A78BFA",
  "#F59E0B",
  "#EC6B83",
  "#0EA5A4",
];

function getInitials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function formatDate(value?: string) {
  if (!value || value === "Not Set") return "Not Set";

  const date = new Date(`${value.slice(0, 10)}T00:00:00`);

  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function isOverdue(project: Project) {
  if (!project.dueDate || project.status === "Completed" || project.status === "Cancelled") {
    return false;
  }

  const due = new Date(`${project.dueDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(due.getTime())) return false;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return due < today;
}

function Avatar({
  initials,
  color = "blue",
  size = "normal",
}: {
  initials: string;
  color?: string;
  size?: "normal" | "small";
}) {
  const colors: Record<string, string> = {
    blue: "bg-blue-100 text-blue-700",
    green: "bg-emerald-100 text-emerald-700",
    purple: "bg-violet-100 text-violet-700",
    orange: "bg-orange-100 text-orange-700",
    slate: "bg-slate-100 text-slate-700",
  };

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full font-semibold ${
        size === "small" ? "h-8 w-8 text-[10px]" : "h-10 w-10 text-xs"
      } ${colors[color] || colors.blue}`}
    >
      {initials || "NA"}
    </div>
  );
}

function ProgressBar({ value }: { value: number }) {
  const safeValue = Math.max(0, Math.min(100, value));

  return (
    <div className="h-2 overflow-hidden rounded-full bg-slate-100">
      <div
        className="h-full rounded-full bg-blue-600 transition-all"
        style={{ width: `${safeValue}%` }}
      />
    </div>
  );
}

function mapStatus(status: string): ProjectStatus {
  switch (status.toLowerCase().trim()) {
    case "active":
    case "in_progress":
    case "in progress":
      return "In Progress";
    case "completed":
      return "Completed";
    case "on_hold":
    case "on hold":
      return "On Hold";
    case "cancelled":
    case "canceled":
      return "Cancelled";
    case "planning":
    default:
      return "Planning";
  }
}

function mapApiProject(project: Record<string, unknown>): Project {
  return {
    id: String(project.id ?? ""),
    code: String(project.code ?? project.project_code ?? ""),
    name: String(project.name ?? "Untitled Project"),
    manager: String(project.manager ?? "Not Assigned"),
    employees: Number(project.employees ?? 0),
    progress: Math.max(
      0,
      Math.min(100, Number(project.progress ?? 0))
    ),
    status: mapStatus(String(project.status ?? "planning")),
    dueDate: String(project.dueDate ?? project.end_date ?? ""),
    startDate: String(project.startDate ?? project.start_date ?? ""),
    description: String(project.description ?? ""),
    priority: String(project.priority ?? "medium"),
    managerIds: Array.isArray(project.managerIds)
      ? project.managerIds.map(String)
      : [],
  };
}

async function readApiResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type") || "";

  if (!contentType.includes("application/json")) {
    throw new Error(
      "The server returned an invalid response. Please check the API route."
    );
  }

  return (await response.json()) as T;
}

function SectionHeading({
  icon: Icon,
  title,
  subtitle,
  action,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
          <Icon size={18} />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-900">{title}</h2>
          {subtitle && (
            <p className="mt-0.5 text-[10px] text-slate-400">{subtitle}</p>
          )}
        </div>
      </div>
      {action}
    </div>
  );
}

function MiniStat({
  icon: Icon,
  value,
  label,
  color,
  change,
}: {
  icon: LucideIcon;
  value: number;
  label: string;
  color: "blue" | "green" | "orange" | "purple";
  change?: string;
}) {
  const styles = {
    blue: "bg-blue-50 text-blue-600",
    green: "bg-emerald-50 text-emerald-600",
    orange: "bg-orange-50 text-orange-600",
    purple: "bg-violet-50 text-violet-600",
  };

  return (
    <div className="group flex min-h-[92px] items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_8px_rgba(15,23,42,0.03)] transition hover:-translate-y-0.5 hover:shadow-md">
      <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${styles[color]}`}>
        <Icon size={21} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-2xl font-bold leading-none tracking-tight text-slate-900">
          {value}
        </p>
        <p className="mt-1.5 text-[10px] font-medium text-slate-500">
          {label}
        </p>
      </div>
      {change && (
        <span className="self-start rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-semibold text-emerald-600">
          {change}
        </span>
      )}
    </div>
  );
}

export default function ProjectManagerPage() {
  const router = useRouter();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);

  const [activeMenu, setActiveMenu] = useState("Dashboard");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dateRange, setDateRange] = useState("December 2026");
  const [chartRange, setChartRange] = useState("Last 7 Days");
  const [search, setSearch] = useState("");

  const [projects, setProjects] = useState<Project[]>([]);
  const [reportingManagers, setReportingManagers] = useState<ReportingManager[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [statistics, setStatistics] = useState<DashboardStatistics>(emptyStatistics);

  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAllProjects, setShowAllProjects] = useState(false);
  const [newProject, setNewProject] = useState<NewProject>(emptyProject);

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

        if (profileError) throw profileError;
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
          created_at: String(profileData?.created_at || user.created_at || ""),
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
        if (!cancelled) router.replace("/login");
      } finally {
        if (!cancelled) setProfileLoading(false);
      }
    }

    void loadProfile();

    return () => {
      cancelled = true;
    };
  }, [router]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/project-manager/dashboard", {
        method: "GET",
        cache: "no-store",
      });

      const result = await readApiResponse<DashboardResponse>(response);

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Unable to load Project Manager dashboard."
        );
      }

      setStatistics({
        ...emptyStatistics,
        ...(result.statistics ?? {}),
      });

      setProjects((result.projects ?? []).map(mapApiProject));

      setReportingManagers(
        (result.reportingManagers ?? []).map((manager, index) => ({
          id: String(manager.id),
          name: String(manager.name),
          initials: manager.initials || getInitials(manager.name),
          projects: Number(manager.projects ?? 0),
          employees: Number(manager.employees ?? 0),
          workload:
            typeof manager.workload === "number" ? manager.workload : null,
          color: manager.color || ["blue", "green", "purple", "orange"][index % 4],
        }))
      );

      setAssignments(result.assignments ?? []);
    } catch (err) {
      console.error("Dashboard loading error:", err);
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while loading dashboard."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const filteredProjects = useMemo(() => {
    const query = search.toLowerCase().trim();
    if (!query) return projects;

    return projects.filter(
      (project) =>
        project.name.toLowerCase().includes(query) ||
        project.code.toLowerCase().includes(query) ||
        project.manager.toLowerCase().includes(query)
    );
  }, [projects, search]);


const projectSummary = useMemo(() => {
  const completed = projects.filter(
    (project) => project.status === "Completed"
  ).length;

  const delayed = projects.filter(isOverdue).length;

  // Count only projects with an assigned Reporting Manager
  // and In Progress status.
  const onTrack = projects.filter(
    (project) =>
      Array.isArray(project.managerIds) &&
      project.managerIds.length > 0 &&
      project.status === "In Progress"
  ).length;

  const averageProgress =
    projects.length > 0
      ? Math.round(
          projects.reduce(
            (total, project) => total + project.progress,
            0
          ) / projects.length
        )
      : 0;

  return {
    total: statistics.totalProjects || projects.length,
    onTrack,
    delayed,
    completed,
    averageProgress,
  };
}, [projects, statistics.totalProjects]);


  const teamDistribution = useMemo(() => {
    const managers = reportingManagers.filter((manager) => manager.projects > 0);
    const total = managers.reduce((sum, manager) => sum + manager.projects, 0);

    let current = 0;
    const segments = managers.map((manager, index) => {
      const percentage = total > 0 ? (manager.projects / total) * 100 : 0;
      const start = current;
      current += percentage;

      return {
        ...manager,
        percentage,
        start,
        end: current,
        color: managerColors[index % managerColors.length],
      };
    });

    return { managers: segments, total };
  }, [reportingManagers]);

  const performancePoints = useMemo(() => {
    return [...projects]
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 7);
  }, [projects]);

  const averageTeamWorkload = useMemo(() => {
    const available = reportingManagers
      .map((manager) => manager.workload)
      .filter((value): value is number => value !== null);

    if (!available.length) return null;

    return Math.round(
      available.reduce((sum, value) => sum + value, 0) / available.length
    );
  }, [reportingManagers]);

  const title = activeMenu === "Dashboard" ? "Project Manager Dashboard" : activeMenu;

  function changePage(page: string) {
    setActiveMenu(page);
    setMobileOpen(false);
    setSearch("");
  }

  function toggleManager(managerId: string) {
    setNewProject((current) => ({
      ...current,
      managerIds: current.managerIds.includes(managerId)
        ? current.managerIds.filter((id) => id !== managerId)
        : [...current.managerIds, managerId],
    }));
  }

  function handleCountryChange(country: string) {
    setNewProject((current) => ({
      ...current,
      clientCountry: country,
      timezone: countryTimezones[country] || "",
    }));
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!newProject.name.trim()) {
      setError("Please enter a project name.");
      return;
    }

    if (!newProject.clientCountry) {
      setError("Please select a client country.");
      return;
    }

    if (!newProject.timezone) {
      setError("Please select a timezone.");
      return;
    }

    if (
      newProject.startDate &&
      newProject.endDate &&
      newProject.endDate < newProject.startDate
    ) {
      setError("End date cannot be earlier than start date.");
      return;
    }

    setCreating(true);
    setError("");
    setSuccessMessage("");

    try {
      const response = await fetch("/api/project-manager/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newProject.name.trim(),
          description: newProject.description.trim(),
          client_country: newProject.clientCountry,
          timezone: newProject.timezone,
          start_date: newProject.startDate || null,
          end_date: newProject.endDate || null,
          priority: newProject.priority,
          status: newProject.status,
          reporting_manager_ids: newProject.managerIds,
        }),
      });

      const result = await readApiResponse<{
        success?: boolean;
        message?: string;
      }>(response);

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Unable to create project.");
      }

      setShowCreateModal(false);
      setNewProject(emptyProject);
      setSuccessMessage("Project created successfully.");
      setActiveMenu("Dashboard");

      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create project.");
    } finally {
      setCreating(false);
    }
  }

  function openCreateProject() {
    setError("");
    setNewProject(emptyProject);
    setShowCreateModal(true);
  }

  const visibleProjects = showAllProjects
    ? filteredProjects
    : filteredProjects.slice(0, 4);

  const chartCoordinates = performancePoints.map((project, index) => {
    const x =
      performancePoints.length <= 1
        ? 50
        : 50 + (index / (performancePoints.length - 1)) * 620;
    const y = 175 - (project.progress / 100) * 145;

    return { x, y, project };
  });

  const progressLine = chartCoordinates
    .map((point) => `${point.x},${point.y}`)
    .join(" ");

  const donutBackground =
    teamDistribution.managers.length > 0
      ? `conic-gradient(${teamDistribution.managers
          .map(
            (manager) =>
              `${manager.color} ${manager.start}% ${manager.end}%`
          )
          .join(", ")})`
      : "#E2E8F0";

  return (
    <div className="pm-page flex h-[100dvh] min-h-0 w-full overflow-hidden bg-[#F5F6FC] text-slate-900">
      <Sidebar
        role="employee"
        isProjectManager={true}
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
      />

      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {profileLoading ? (
          <div className="flex h-16 shrink-0 items-center justify-center border-b border-slate-200 bg-white">
            <RefreshCw className="h-5 w-5 animate-spin text-indigo-600" />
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

        <div className="pm-content-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div className="mx-auto w-full max-w-[1700px] space-y-4 p-3 sm:p-5 lg:p-6">
            {error && (
              <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                <AlertCircle size={18} className="mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">Something went wrong</p>
                  <p className="mt-1 text-xs">{error}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setError("")}
                  aria-label="Dismiss error"
                >
                  <X size={17} />
                </button>
              </div>
            )}

            {successMessage && (
              <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-700">
                {successMessage}
                <button
                  type="button"
                  onClick={() => setSuccessMessage("")}
                  aria-label="Dismiss success message"
                >
                  <X size={16} />
                </button>
              </div>
            )}

            {activeMenu === "Dashboard" ? (
              <>
                {/* DASHBOARD TITLE */}
                <section className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700 shadow-sm">
                      <BriefcaseBusiness size={25} />
                    </div>
                    <div>
                      <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
                        Project Manager Dashboard
                      </h1>
                      <p className="mt-1 text-[11px] text-slate-500 sm:text-xs">
                        Create projects, assign to reporting managers, monitor progress and performance.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-start sm:self-center">
                    <div className="relative">
                      <CalendarDays
                        size={14}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
                      />
                      <select
                        value={dateRange}
                        onChange={(event) => setDateRange(event.target.value)}
                        className="h-10 appearance-none rounded-xl border border-slate-200 bg-white pl-9 pr-8 text-[10px] font-semibold text-slate-700 outline-none focus:border-indigo-400"
                      >
                        <option>December 2026</option>
                        <option>November 2026</option>
                        <option>October 2026</option>
                        <option>Last 30 Days</option>
                      </select>
                      <ChevronDown
                        size={13}
                        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => void loadDashboard()}
                      disabled={loading}
                      aria-label="Refresh dashboard"
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <RefreshCw
                        size={15}
                        className={loading ? "animate-spin" : ""}
                      />
                    </button>
                  </div>
                </section>

                {/* ROLE AND QUICK ACTIONS */}
                <section className="grid grid-cols-1 gap-3 xl:grid-cols-[1.05fr_2.95fr]">
                  <div className="relative overflow-hidden rounded-2xl border border-indigo-100 bg-gradient-to-br from-white via-indigo-50/80 to-blue-50 p-4 shadow-sm">
                    <div className="flex items-center gap-2">
                      <h2 className="text-xs font-bold text-slate-900">
                        Your Role & Duties
                      </h2>
                      <Info size={13} className="text-slate-400" />
                    </div>
                    <p className="mt-2 text-[10px] font-medium text-slate-600">
                      As a Project Manager, you are responsible for:
                    </p>
                    <ul className="mt-3 space-y-2">
                      {[
                        "Creating new projects",
                        "Assigning projects to Reporting Managers",
                        "Tracking project progress and performance",
                        "Reviewing reports and day-to-day updates",
                      ].map((item) => (
                        <li key={item} className="flex items-start gap-2 text-[9px] leading-4 text-slate-600">
                          <CheckCircle2 size={12} className="mt-0.5 shrink-0 text-indigo-500" />
                          {item}
                        </li>
                      ))}
                    </ul>
                    <div className="pointer-events-none absolute bottom-2 right-3 hidden h-12 w-12 items-center justify-center rounded-xl bg-white/70 text-indigo-400 sm:flex">
                      <BriefcaseBusiness size={29} />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
                    {[
                      {
                        title: "Create New Project",
                        subtitle: "Start a project",
                        icon: Plus,
                        color: "violet",
                        action: openCreateProject,
                      },
                      {
                        title: "Assign to Reporting Manager",
                        subtitle: "Manage assignments",
                        icon: UserRoundCheck,
                        color: "blue",
                        action: () => changePage("Project Assignments"),
                      },
                      {
                        title: "View Project Reports",
                        subtitle: "Review project reports",
                        icon: FileBarChart,
                        color: "green",
                        action: () => changePage("Project Reports"),
                      },
                      {
                        title: "Check Performance",
                        subtitle: "Monitor project progress",
                        icon: TrendingUp,
                        color: "orange",
                        action: () => changePage("Performance"),
                      },
                    ].map((action) => {
                      const Icon = action.icon;
                      const colorClass = {
                        violet: "bg-violet-100 text-violet-600",
                        blue: "bg-blue-100 text-blue-600",
                        green: "bg-emerald-100 text-emerald-600",
                        orange: "bg-orange-100 text-orange-600",
                      }[action.color];

                      return (
                        <button
                          key={action.title}
                          type="button"
                          onClick={action.action}
                          className="group flex min-h-[104px] flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${colorClass}`}>
                              <Icon size={19} />
                            </div>
                            <ArrowRight
                              size={15}
                              className="text-slate-300 transition group-hover:translate-x-1 group-hover:text-indigo-600"
                            />
                          </div>
                          <div>
                            <p className="text-[11px] font-bold leading-4 text-slate-800">
                              {action.title}
                            </p>
                            <p className="mt-1 text-[9px] text-slate-400">
                              {action.subtitle}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* PROJECT STATISTICS */}
                <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                  <MiniStat
                    icon={FolderKanban}
                    value={projectSummary.total}
                    label="Total Projects"
                    color="blue"
                  />
                  <MiniStat
                    icon={ShieldCheck}
                    value={projectSummary.onTrack}
                    label="On Track"
                    color="green"
                  />
                  <MiniStat
                    icon={Clock3}
                    value={projectSummary.delayed}
                    label="Delayed"
                    color="orange"
                  />
                  <MiniStat
                    icon={Flag}
                    value={projectSummary.completed}
                    label="Completed"
                    color="purple"
                  />
                </section>

                {/* CHARTS */}
                <section className="grid grid-cols-1 gap-4 xl:grid-cols-[1.55fr_1fr]">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <SectionHeading
                        icon={Activity}
                        title="Project Performance Overview"
                        subtitle="Project progress based on available project records"
                      />
                      <select
                        value={chartRange}
                        onChange={(event) => setChartRange(event.target.value)}
                        className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-[10px] text-slate-600 outline-none"
                      >
                        <option>Last 7 Days</option>
                        <option>Last 30 Days</option>
                        <option>Last 3 Months</option>
                      </select>
                    </div>

                    {performancePoints.length > 0 ? (
                      <>
                        <div className="mt-5 overflow-hidden">
                          <svg
                            viewBox="0 0 700 220"
                            className="h-[190px] w-full"
                            role="img"
                            aria-label="Project progress chart"
                          >
                            {[30, 75, 120, 165].map((y, index) => (
                              <g key={y}>
                                <line
                                  x1="45"
                                  y1={y}
                                  x2="680"
                                  y2={y}
                                  stroke="#E9EDF5"
                                  strokeDasharray="4 5"
                                />
                                <text
                                  x="27"
                                  y={y + 4}
                                  fontSize="10"
                                  fill="#94A3B8"
                                  textAnchor="middle"
                                >
                                  {[100, 75, 50, 25][index]}
                                </text>
                              </g>
                            ))}

                            <line
                              x1="45"
                              y1="175"
                              x2="680"
                              y2="175"
                              stroke="#CBD5E1"
                            />

                            {chartCoordinates.length > 1 && (
                              <polyline
                                points={progressLine}
                                fill="none"
                                stroke="#4778E8"
                                strokeWidth="3"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            )}

                            {chartCoordinates.map((point) => (
                              <g key={point.project.id}>
                                <circle
                                  cx={point.x}
                                  cy={point.y}
                                  r="5"
                                  fill="#4778E8"
                                  stroke="white"
                                  strokeWidth="2"
                                />
                                <text
                                  x={point.x}
                                  y="198"
                                  fontSize="9"
                                  fill="#94A3B8"
                                  textAnchor="middle"
                                >
                                  {point.project.name.length > 10
                                    ? `${point.project.name.slice(0, 9)}…`
                                    : point.project.name}
                                </text>
                              </g>
                            ))}
                          </svg>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-center gap-5 border-t border-slate-100 pt-3">
                          <div className="flex items-center gap-2 text-[10px] text-slate-500">
                            <span className="h-2 w-2 rounded-full bg-blue-500" />
                            Project progress
                          </div>
                          <p className="text-[10px] text-slate-400">
                            {performancePoints.length} project(s) displayed
                          </p>
                        </div>
                      </>
                    ) : (
                      <div className="mt-5 flex min-h-[190px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 text-center">
                        <Activity size={28} className="text-slate-300" />
                        <p className="mt-3 text-xs font-semibold text-slate-600">
                          No project progress data available
                        </p>
                        <p className="mt-1 max-w-sm text-[10px] leading-5 text-slate-400">
                          Create projects and add progress values to display the performance chart.
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                    <SectionHeading
                      icon={Users}
                      title="Team & Project Distribution"
                      subtitle="Projects by Reporting Manager"
                    />

                    <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row sm:justify-center xl:flex-col 2xl:flex-row">
                      <div
                        className="relative flex h-40 w-40 shrink-0 items-center justify-center rounded-full"
                        style={{ background: donutBackground }}
                      >
                        <div className="flex h-[104px] w-[104px] flex-col items-center justify-center rounded-full bg-white shadow-inner">
                          <span className="text-2xl font-extrabold text-slate-900">
                            {teamDistribution.total}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            Projects
                          </span>
                        </div>
                      </div>

                      <div className="w-full min-w-0 space-y-3">
                        {teamDistribution.managers.slice(0, 5).map((manager) => (
                          <div key={manager.id} className="flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: manager.color }}
                            />
                            <span className="min-w-0 flex-1 truncate text-[10px] font-medium text-slate-600">
                              {manager.name}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-700">
                              {manager.projects}
                            </span>
                            <span className="w-10 text-right text-[9px] text-slate-400">
                              {Math.round(manager.percentage)}%
                            </span>
                          </div>
                        ))}

                        {teamDistribution.managers.length === 0 && (
                          <p className="py-5 text-center text-xs text-slate-400">
                            No manager project distribution available.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </section>

                {/* RECENT PROJECTS, SUMMARY AND INSIGHTS */}
                <section className="grid grid-cols-1 gap-4 2xl:grid-cols-[1.35fr_0.85fr_0.85fr]">
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4">
                      <SectionHeading
                        icon={FolderKanban}
                        title="Recent Projects"
                        subtitle="Track project status and progress"
                      />
                      <button
                        type="button"
                        onClick={() => changePage("Projects")}
                        className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800"
                      >
                        View All <ArrowRight size={12} className="ml-1 inline" />
                      </button>
                    </div>

                    <div className="border-b border-slate-100 px-4 py-3">
                      <div className="relative max-w-xs">
                        <Search
                          size={14}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                        />
                        <input
                          value={search}
                          onChange={(event) => setSearch(event.target.value)}
                          placeholder="Search projects..."
                          className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-[10px] outline-none focus:border-indigo-400 focus:bg-white"
                        />
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[510px] text-left">
                        <thead>
                          <tr className="bg-slate-50 text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                            <th className="px-4 py-3">Project Name</th>
                            <th className="px-3 py-3">Status</th>
                            <th className="px-3 py-3">Progress</th>
                            <th className="px-3 py-3">Owner</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleProjects.map((project) => (
                            <tr
                              key={project.id}
                              className="border-t border-slate-100 hover:bg-slate-50/70"
                            >
                              <td className="px-4 py-3">
                                <p className="max-w-[150px] truncate text-[10px] font-bold text-slate-800">
                                  {project.name}
                                </p>
                                <p className="mt-1 text-[9px] text-slate-400">
                                  {project.code || "Project"}
                                </p>
                              </td>
                              <td className="px-3 py-3">
                                <span
                                  className={`whitespace-nowrap rounded-full px-2 py-1 text-[9px] font-semibold ${statusClass[project.status]}`}
                                >
                                  {isOverdue(project) ? "Delayed" : project.status}
                                </span>
                              </td>
                              <td className="px-3 py-3">
                                <div className="w-20">
                                  <p className="mb-1 text-[9px] font-semibold text-slate-600">
                                    {project.progress}%
                                  </p>
                                  <ProgressBar value={project.progress} />
                                </div>
                              </td>
                              <td className="px-3 py-3">
                                <div className="flex items-center gap-2">
                                  <Avatar
                                    initials={
                                      project.manager === "Not Assigned"
                                        ? "NA"
                                        : getInitials(project.manager)
                                    }
                                    size="small"
                                  />
                                  <span className="max-w-[90px] truncate text-[9px] text-slate-600">
                                    {project.manager}
                                  </span>
                                </div>
                              </td>
                            </tr>
                          ))}

                          {!loading && filteredProjects.length === 0 && (
                            <tr>
                              <td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-400">
                                No projects found.
                              </td>
                            </tr>
                          )}

                          {loading && (
                            <tr>
                              <td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-400">
                                Loading projects...
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
                      <span className="text-[9px] text-slate-400">
                        Showing {visibleProjects.length} of {filteredProjects.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAllProjects((value) => !value)}
                        className="text-[10px] font-semibold text-indigo-600"
                      >
                        {showAllProjects ? "Show less" : "View more"}
                      </button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <SectionHeading
                      icon={Award}
                      title="Performance Summary"
                      subtitle="Current project performance"
                    />

                    <div className="mt-5 rounded-xl bg-emerald-50/80 p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-[10px] font-medium text-slate-500">
                            Average Progress
                          </p>
                          <p className="mt-1 text-3xl font-extrabold text-emerald-700">
                            {projectSummary.averageProgress}%
                          </p>
                        </div>
                        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-emerald-600">
                          <Target size={23} />
                        </div>
                      </div>
                      <div className="mt-3">
                        <ProgressBar value={projectSummary.averageProgress} />
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <div className="rounded-xl bg-blue-50 p-3">
                        <p className="text-xl font-bold text-blue-700">
                          {projectSummary.completed}
                        </p>
                        <p className="mt-1 text-[9px] text-slate-500">
                          Completed Projects
                        </p>
                      </div>
                      <div className="rounded-xl bg-orange-50 p-3">
                        <p className="text-xl font-bold text-orange-600">
                          {projectSummary.delayed}
                        </p>
                        <p className="mt-1 text-[9px] text-slate-500">
                          Delayed Projects
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 rounded-xl border border-slate-100 p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-slate-500">
                          Reporting Manager Workload
                        </span>
                        <span className="text-xs font-bold text-slate-800">
                          {averageTeamWorkload === null
                            ? "N/A"
                            : `${averageTeamWorkload}%`}
                        </span>
                      </div>
                      {averageTeamWorkload !== null && (
                        <div className="mt-2">
                          <ProgressBar value={averageTeamWorkload} />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <SectionHeading
                      icon={Sparkles}
                      title="Quick Insights"
                      subtitle="Updates from your project records"
                    />

                    <div className="mt-5 space-y-3">
                      <div className="flex gap-3 rounded-xl bg-emerald-50/80 p-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-emerald-600">
                          <Check size={16} />
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-slate-800">
                            Projects on track
                          </p>
                          <p className="mt-1 text-[9px] leading-4 text-slate-500">
{projectSummary.onTrack} project(s) have an assigned Reporting Manager and are currently in progress.                          </p>
                        </div>
                      </div>

                      <div className="flex gap-3 rounded-xl bg-orange-50/80 p-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-orange-600">
                          <Clock3 size={16} />
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-slate-800">
                            Delayed projects
                          </p>
                          <p className="mt-1 text-[9px] leading-4 text-slate-500">
                            {projectSummary.delayed} project(s) have passed their end date and are not completed.
                          </p>
                        </div>
                      </div>

                      <div className="flex gap-3 rounded-xl bg-violet-50/80 p-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-violet-600">
                          <Users size={16} />
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-slate-800">
                            Reporting Managers
                          </p>
                          <p className="mt-1 text-[9px] leading-4 text-slate-500">
                            {reportingManagers.length} Reporting Manager(s) are available in this dashboard.
                          </p>
                        </div>
                      </div>

                      <div className="flex gap-3 rounded-xl bg-blue-50/80 p-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-blue-600">
                          <TrendingUp size={16} />
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-slate-800">
                            Average project progress
                          </p>
                          <p className="mt-1 text-[9px] leading-4 text-slate-500">
                            Current average project progress is {projectSummary.averageProgress}%.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                {/* REPORTING MANAGERS */}
                <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <SectionHeading
                      icon={Users}
                      title="Reporting Managers"
                      subtitle="Current manager allocation"
                    />
                    <button
                      type="button"
                      onClick={() => changePage("Reporting Managers")}
                      className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800"
                    >
                      View All <ArrowRight size={12} className="ml-1 inline" />
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-3 lg:divide-x">
                    {reportingManagers.slice(0, 3).map((manager) => (
                      <div
                        key={manager.id}
                        className="flex items-center gap-3 py-3 sm:px-4 first:sm:pl-0 last:sm:pr-0"
                      >
                        <Avatar initials={manager.initials} color={manager.color} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-slate-800">
                            {manager.name}
                          </p>
                          <p className="mt-1 text-[9px] text-slate-400">
                            {manager.projects} projects · {manager.employees} employees
                          </p>
                          {manager.workload !== null && (
                            <div className="mt-2 flex items-center gap-2">
                              <div className="flex-1">
                                <ProgressBar value={manager.workload} />
                              </div>
                              <span className="text-[9px] font-semibold text-slate-500">
                                {manager.workload}%
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}

                    {reportingManagers.length === 0 && (
                      <p className="col-span-full py-6 text-center text-xs text-slate-400">
                        No Reporting Managers found.
                      </p>
                    )}
                  </div>
                </section>
              </>
            ) : (
              /* OTHER WORKSPACE SECTIONS */
              <section className="space-y-4">
                <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600">
                      Teens HRM / Project Workspace
                    </p>
                    <h1 className="mt-2 text-2xl font-bold text-slate-900">
                      {title}
                    </h1>
                    <p className="mt-1 text-xs text-slate-500">
                      Manage and monitor {activeMenu.toLowerCase()}.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => changePage("Dashboard")}
                    className="flex items-center gap-2 self-start rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <ChevronRight size={15} className="rotate-180" />
                    Dashboard
                  </button>
                </div>

                {activeMenu === "Projects" ||
                activeMenu === "Project Assignments" ? (
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900">
                          {activeMenu}
                        </h2>
                        <p className="mt-1 text-xs text-slate-500">
                          {projects.length} project records
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={openCreateProject}
                        className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        <Plus size={15} /> Create Project
                      </button>
                    </div>

                    <div className="border-b border-slate-100 p-4">
                      <div className="relative max-w-sm">
                        <Search
                          size={15}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                        />
                        <input
                          value={search}
                          onChange={(event) => setSearch(event.target.value)}
                          placeholder="Search projects..."
                          className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none focus:border-indigo-400"
                        />
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[650px] text-left">
                        <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                          <tr>
                            <th className="px-5 py-4">Project</th>
                            <th className="px-4 py-4">Manager</th>
                            <th className="px-4 py-4">Employees</th>
                            <th className="px-4 py-4">Progress</th>
                            <th className="px-5 py-4">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredProjects.map((project) => (
                            <tr key={project.id} className="border-t border-slate-100">
                              <td className="px-5 py-4">
                                <p className="text-xs font-semibold text-slate-800">
                                  {project.name}
                                </p>
                                <p className="mt-1 text-[10px] text-slate-400">
                                  {project.code || "Project"}
                                </p>
                              </td>
                              <td className="px-4 py-4 text-xs text-slate-600">
                                {project.manager}
                              </td>
                              <td className="px-4 py-4 text-xs text-slate-600">
                                {project.employees}
                              </td>
                              <td className="px-4 py-4">
                                <div className="w-24">
                                  <p className="mb-1 text-[10px] font-semibold">
                                    {project.progress}%
                                  </p>
                                  <ProgressBar value={project.progress} />
                                </div>
                              </td>
                              <td className="px-5 py-4">
                                <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${statusClass[project.status]}`}>
                                  {project.status}
                                </span>
                              </td>
                            </tr>
                          ))}

                          {!loading && filteredProjects.length === 0 && (
                            <tr>
                              <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-400">
                                No projects found.
                              </td>
                            </tr>
                          )}

                          {loading && (
                            <tr>
                              <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-400">
                                Loading projects...
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : activeMenu === "Reporting Managers" ? (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {reportingManagers.map((manager) => (
                      <div
                        key={manager.id}
                        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                      >
                        <div className="flex items-center gap-3">
                          <Avatar initials={manager.initials} color={manager.color} />
                          <div>
                            <p className="text-sm font-bold text-slate-800">
                              {manager.name}
                            </p>
                            <p className="mt-1 text-[10px] text-slate-400">
                              Reporting Manager
                            </p>
                          </div>
                        </div>

                        <div className="mt-5 grid grid-cols-2 gap-3">
                          <div className="rounded-xl bg-blue-50 p-3">
                            <p className="text-xl font-bold text-blue-700">
                              {manager.projects}
                            </p>
                            <p className="text-[10px] text-slate-500">Projects</p>
                          </div>
                          <div className="rounded-xl bg-emerald-50 p-3">
                            <p className="text-xl font-bold text-emerald-700">
                              {manager.employees}
                            </p>
                            <p className="text-[10px] text-slate-500">Employees</p>
                          </div>
                        </div>

                        <div className="mt-4">
                          <div className="mb-2 flex justify-between text-xs">
                            <span className="text-slate-500">Workload</span>
                            <span className="font-semibold">
                              {manager.workload === null
                                ? "Not available"
                                : `${manager.workload}%`}
                            </span>
                          </div>
                          {manager.workload !== null && (
                            <ProgressBar value={manager.workload} />
                          )}
                        </div>
                      </div>
                    ))}

                    {reportingManagers.length === 0 && (
                      <div className="col-span-full rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-400">
                        No Reporting Managers found.
                      </div>
                    )}
                  </div>
                ) : activeMenu === "Project Employees" ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                    <div className="flex items-center gap-3">
                      <Users className="text-indigo-600" size={22} />
                      <div>
                        <h2 className="text-sm font-bold">
                          Project Employee Overview
                        </h2>
                        <p className="mt-1 text-xs text-slate-500">
                          Employee allocation across projects
                        </p>
                      </div>
                    </div>

                    <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-xl bg-blue-50 p-4">
                        <p className="text-2xl font-bold text-blue-700">
                          {statistics.totalProjectEmployees}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Allocated Employees
                        </p>
                      </div>
                      <div className="rounded-xl bg-emerald-50 p-4">
                        <p className="text-2xl font-bold text-emerald-700">—</p>
                        <p className="mt-1 text-xs text-slate-500">
                          Available Employees
                        </p>
                        <p className="mt-1 text-[10px] text-slate-400">
                          Employee availability API required
                        </p>
                      </div>
                      <div className="rounded-xl bg-orange-50 p-4">
                        <p className="text-2xl font-bold text-orange-600">
                          {statistics.unassignedProjects}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Projects Without Managers
                        </p>
                      </div>
                    </div>
                  </div>
                ) : activeMenu === "Performance" || activeMenu === "Project Reports" ? (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                      <SectionHeading
                        icon={TrendingUp}
                        title="Project Performance"
                        subtitle="Summary based on current project records"
                      />
                      <div className="mt-5 grid grid-cols-2 gap-3">
                        <div className="rounded-xl bg-blue-50 p-4">
                          <p className="text-2xl font-bold text-blue-700">
                            {projectSummary.total}
                          </p>
                          <p className="mt-1 text-[10px] text-slate-500">
                            Total Projects
                          </p>
                        </div>
                        <div className="rounded-xl bg-emerald-50 p-4">
                          <p className="text-2xl font-bold text-emerald-700">
                            {projectSummary.averageProgress}%
                          </p>
                          <p className="mt-1 text-[10px] text-slate-500">
                            Average Progress
                          </p>
                        </div>
                        <div className="rounded-xl bg-orange-50 p-4">
                          <p className="text-2xl font-bold text-orange-600">
                            {projectSummary.delayed}
                          </p>
                          <p className="mt-1 text-[10px] text-slate-500">
                            Delayed
                          </p>
                        </div>
                        <div className="rounded-xl bg-violet-50 p-4">
                          <p className="text-2xl font-bold text-violet-700">
                            {projectSummary.completed}
                          </p>
                          <p className="mt-1 text-[10px] text-slate-500">
                            Completed
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                      <SectionHeading
                        icon={Users}
                        title="Manager Distribution"
                        subtitle="Project allocation by Reporting Manager"
                      />
                      <div className="mt-5 space-y-4">
                        {teamDistribution.managers.map((manager) => (
                          <div key={manager.id}>
                            <div className="mb-2 flex justify-between text-xs">
                              <span className="font-medium text-slate-700">
                                {manager.name}
                              </span>
                              <span className="text-slate-500">
                                {manager.projects} projects
                              </span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${manager.percentage}%`,
                                  backgroundColor: manager.color,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                        {teamDistribution.managers.length === 0 && (
                          <p className="py-8 text-center text-xs text-slate-400">
                            No manager project distribution available.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-200 bg-white px-5 py-16 text-center shadow-sm">
                    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                      <FileBarChart size={25} />
                    </div>
                    <h2 className="mt-4 text-base font-bold text-slate-900">
                      {activeMenu}
                    </h2>
                    <p className="mx-auto mt-2 max-w-md text-xs leading-6 text-slate-500">
                      This workspace section is ready for its detailed workflow and database integration.
                    </p>
                    <button
                      type="button"
                      onClick={() => changePage("Dashboard")}
                      className="mt-5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      Back to Dashboard
                    </button>
                  </div>
                )}
              </section>
            )}

            <footer className="flex flex-col justify-between gap-2 border-t border-slate-200 py-4 text-[10px] text-slate-400 sm:flex-row">
              <p>© 2026 Teens Software Solutions LLP. All rights reserved.</p>
              <p>Project Manager Workspace</p>
            </footer>
          </div>
        </div>
      </main>

      {/* CREATE PROJECT MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <div className="my-auto max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-4 sm:px-6">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Create New Project
                </h2>
                <p className="mt-1 text-[11px] text-slate-500">
                  Enter project information and assign Reporting Managers.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setNewProject(emptyProject);
                }}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
                aria-label="Close"
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={createProject} className="space-y-4 p-5 sm:p-6">
              <div>
                <label className="mb-2 block text-xs font-semibold text-slate-700">
                  Project Name <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  maxLength={150}
                  value={newProject.name}
                  onChange={(event) =>
                    setNewProject((current) => ({
                      ...current,
                      name: event.target.value,
                    }))
                  }
                  placeholder="Enter project name"
                  className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                />
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold text-slate-700">
                  Project Description
                </label>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={newProject.description}
                  onChange={(event) =>
                    setNewProject((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                  placeholder="Describe the project..."
                  className="w-full resize-y rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-xs font-semibold text-slate-700">
                    Client Country <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={newProject.clientCountry}
                    onChange={(event) => handleCountryChange(event.target.value)}
                    className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-500"
                  >
                    <option value="">Select client country</option>
                    <option value="India">India</option>
                    <option value="United States">United States</option>
                    <option value="United Kingdom">United Kingdom</option>
                    <option value="Canada">Canada</option>
                    <option value="Australia">Australia</option>
                    <option value="Singapore">Singapore</option>
                    <option value="UAE">UAE</option>
                  </select>
                </div>

                <div>
                  <label className="mb-2 block text-xs font-semibold text-slate-700">
                    Timezone <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={newProject.timezone}
                    onChange={(event) =>
                      setNewProject((current) => ({
                        ...current,
                        timezone: event.target.value,
                      }))
                    }
                    disabled={!newProject.clientCountry}
                    className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    <option value="">Select timezone</option>
                    {timezoneOptions.map((timezone) => (
                      <option key={timezone} value={timezone}>
                        {timezone}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[10px] text-slate-400">
                    Automatically selected based on client country. You can change it if needed.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-xs font-semibold text-slate-700">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={newProject.startDate}
                    onChange={(event) =>
                      setNewProject((current) => ({
                        ...current,
                        startDate: event.target.value,
                      }))
                    }
                    className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-xs font-semibold text-slate-700">
                    End Date
                  </label>
                  <input
                    type="date"
                    min={newProject.startDate || undefined}
                    value={newProject.endDate}
                    onChange={(event) =>
                      setNewProject((current) => ({
                        ...current,
                        endDate: event.target.value,
                      }))
                    }
                    className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-xs font-semibold text-slate-700">
                    Priority
                  </label>
                  <select
                    value={newProject.priority}
                    onChange={(event) =>
                      setNewProject((current) => ({
                        ...current,
                        priority: event.target.value as NewProject["priority"],
                      }))
                    }
                    className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-500"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>

                <div>
                  <label className="mb-2 block text-xs font-semibold text-slate-700">
                    Project Status
                  </label>
                  <select
                    value={newProject.status}
                    onChange={(event) =>
                      setNewProject((current) => ({
                        ...current,
                        status: event.target.value as NewProject["status"],
                      }))
                    }
                    className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-indigo-500"
                  >
                    <option value="active">Active</option>
                    <option value="completed">Completed</option>
                    <option value="on_hold">On Hold</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Assign Reporting Managers
                  </label>
                  <span className="text-[10px] text-slate-400">
                    Multiple selection allowed
                  </span>
                </div>

                <div className="max-h-48 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3">
                  {reportingManagers.length > 0 ? (
                    reportingManagers.map((manager) => (
                      <label
                        key={manager.id}
                        className="flex cursor-pointer items-center gap-3 rounded-lg p-2 transition hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={newProject.managerIds.includes(manager.id)}
                          onChange={() => toggleManager(manager.id)}
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <Avatar
                          initials={manager.initials}
                          color={manager.color}
                          size="small"
                        />
                        <span className="flex-1 text-xs font-medium text-slate-700">
                          {manager.name}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {manager.projects} projects
                        </span>
                      </label>
                    ))
                  ) : (
                    <p className="py-4 text-center text-xs text-slate-400">
                      No Reporting Managers are available.
                    </p>
                  )}
                </div>

                <p className="mt-2 text-[10px] text-slate-400">
                  Selected: {newProject.managerIds.length} Reporting Manager(s)
                </p>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => {
                    setShowCreateModal(false);
                    setNewProject(emptyProject);
                  }}
                  className="rounded-xl border border-slate-200 px-5 py-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {creating ? (
                    <>
                      <RefreshCw size={15} className="animate-spin" />
                      Creating...
                    </>
                  ) : (
                    <>
                      <Plus size={15} />
                      Create Project
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
