
"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  BriefcaseBusiness,
  FolderKanban,
  RefreshCw,
  Search,
  UserRoundCheck,
  Users,
  ClipboardList,
  UserPlus,
  X,
  Check,
  CalendarClock,
  Eye,
} from "lucide-react";

import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import { createClient as createSupabaseBrowserClient } from "@/lib/supabase-browser";
import type { Profile } from "@/lib/types";
import jobTitlesData from "@/data/employee_job_titles.json";
import skillsData from "@/data/skills.json";

// --------------------------------------------------
// TYPES
// --------------------------------------------------

type AssignmentType = "manager" | "project" | "employee";

type Assignment = {
  id: string;
  title: string;
  manager: string;
  date: string;
  type: AssignmentType;
};

type Project = {
  id: string;
  code?: string;
  name: string;
  description?: string;
  manager: string;
  managerIds: string[];
  startDate: string;
  dueDate: string;
  employees?: number;
  priority?: string;
  status?: string;
};

type ReportingManager = {
  id: string;
  name: string;
  initials: string;
  projects: number;
  employees: number;
};

type DashboardResponse = {
  success: boolean;
  assignments?: Assignment[];
  projects?: Project[];
  reportingManagers?: ReportingManager[];
  message?: string;
};

type ResourceRequestForm = {
  projectType: "new" | "existing";
  projectId: string;
  projectName: string;
  requiredRole: string;
  technology: string;
  experienceRange: string;
  timeframe: string;
  resourceCount: string;
  additionalRequirements: string;
};

const IT_JOB_DEPARTMENTS = new Set([
  "Software Engineering",
  "Quality Assurance and Testing",
  "DevOps, Cloud and Infrastructure",
  "Data and Artificial Intelligence",
  "Cybersecurity",
  "UI, UX and Design",
]);

const itJobDepartments = jobTitlesData.departments.filter((department) =>
  IT_JOB_DEPARTMENTS.has(department.name)
);

const experienceRangeOptions = [
  { value: "0-1", label: "0-1 years" },
  { value: "2-5", label: "2-5 years" },
  { value: "6-8", label: "6-8 years" },
  { value: "9-12", label: "9-12 years" },
  { value: "13+", label: "13+ years" },
];

const timeframeOptions = [
  { value: "immediately", label: "Immediately" },
  { value: "1-day", label: "Within 1 day" },
  { value: "3-days", label: "Within 3 days" },
  { value: "7-days", label: "Within 7 days" },
  { value: "10-days", label: "Within 10 days" },
  { value: "15-days", label: "Within 15 days" },
];

const initialResourceRequestForm: ResourceRequestForm = {
  projectType: "new",
  projectId: "",
  projectName: "",
  requiredRole: "",
  technology: "",
  experienceRange: "",
  timeframe: "",
  resourceCount: "1",
  additionalRequirements: "",
};

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

function getAssignmentIcon(type: AssignmentType) {
  switch (type) {
    case "manager":
      return Users;
    case "project":
      return FolderKanban;
    default:
      return UserRoundCheck;
  }
}

function getAssignmentStyle(type: AssignmentType) {
  switch (type) {
    case "manager":
      return "bg-blue-50 text-blue-600";
    case "project":
      return "bg-violet-50 text-violet-600";
    default:
      return "bg-orange-50 text-orange-600";
  }
}

function getAssignmentLabel(type: AssignmentType) {
  switch (type) {
    case "manager":
      return "Project Assigned";
    case "project":
      return "Project Assignment";
    default:
      return "Employee Pending";
  }
}

function getStatusStyle(status?: string) {
  switch (status?.toLowerCase()) {
    case "in progress":
      return "bg-emerald-50 text-emerald-700";
    case "completed":
      return "bg-blue-50 text-blue-700";
    case "on hold":
      return "bg-amber-50 text-amber-700";
    case "cancelled":
      return "bg-rose-50 text-rose-700";
    default:
      return "bg-slate-100 text-slate-600";
  }
}

// --------------------------------------------------
// PAGE
// --------------------------------------------------

export default function ProjectAssignmentsPage() {
  const router = useRouter();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [reportingManagers, setReportingManagers] = useState<
    ReportingManager[]
  >([]);

  const [search, setSearch] = useState("");
  const [selectedType, setSelectedType] = useState("all");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Popup states.
  const [showAllAssignments, setShowAllAssignments] = useState(false);
  const [showAssignProject, setShowAssignProject] = useState(false);
  const [showResourceRequest, setShowResourceRequest] = useState(false);

  // Assignment form states.
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [selectedManagerIds, setSelectedManagerIds] = useState<string[]>([]);

  const [resourceRequestForm, setResourceRequestForm] =
    useState<ResourceRequestForm>(initialResourceRequestForm);
  const [resourceRequestSaving, setResourceRequestSaving] = useState(false);
  const [resourceRequestError, setResourceRequestError] = useState("");
  const [resourceRequestWarning, setResourceRequestWarning] = useState("");

  // Keep the latest selected project ID available to loadAssignments.
  const selectedProjectIdRef = useRef("");

  // --------------------------------------------------
  // CLOSE POPUPS WITH ESCAPE KEY
  // --------------------------------------------------

  useEffect(() => {
    if (
      !showAllAssignments &&
      !showAssignProject &&
      !showResourceRequest
    ) {
      return;
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving && !resourceRequestSaving) {
        setShowAllAssignments(false);
        setShowAssignProject(false);
        setShowResourceRequest(false);
      }
    };

    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("keydown", handleEscape);
    };
  }, [
    showAllAssignments,
    showAssignProject,
    showResourceRequest,
    saving,
    resourceRequestSaving,
  ]);

  // --------------------------------------------------
  // LOAD PROFILE
  // --------------------------------------------------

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

  // --------------------------------------------------
  // LOAD PROJECTS, MANAGERS AND ASSIGNMENTS
  // --------------------------------------------------

  const loadAssignments = useCallback(async () => {
    try {
      const response = await fetch("/api/project-manager/dashboard", {
        method: "GET",
        cache: "no-store",
      });

      const responseText = await response.text();

      let result: DashboardResponse;

      try {
        result = JSON.parse(responseText) as DashboardResponse;
      } catch {
        console.error("Invalid API response:", responseText);

        throw new Error(
          "API returned an invalid response. Check the server logs."
        );
      }

      if (!response.ok || !result.success) {
        throw new Error(
          result.message ||
            `Dashboard API failed with status ${response.status}.`
        );
      }

      // Normalize project data received from the API.
      const receivedProjects: Project[] = (result.projects || []).map(
        (project) => ({
          id: String(project.id),
          code: project.code,
          name: String(project.name || "Untitled Project"),
          description: project.description || "",
          manager: String(project.manager || "Not Assigned"),
          managerIds: Array.isArray(project.managerIds)
            ? project.managerIds.map(String)
            : [],
          startDate: String(project.startDate || ""),
          dueDate: String(project.dueDate || ""),
          employees: Number(project.employees || 0),
          priority: project.priority || "medium",
          status: project.status || "Planning",
        })
      );

      // Normalize assignment data received from the API.
      const receivedAssignments: Assignment[] = (
        result.assignments || []
      ).map((assignment) => ({
        id: String(assignment.id),
        title: String(assignment.title || "Untitled Assignment"),
        manager: String(assignment.manager || "Not Assigned"),
        date: String(assignment.date || ""),
        type: assignment.type,
      }));

      // Normalize Reporting Manager data.
      const receivedManagers: ReportingManager[] = (
        result.reportingManagers || []
      ).map((manager) => ({
        id: String(manager.id),
        name: String(manager.name || "Unknown Manager"),
        initials: String(manager.initials || ""),
        projects: Number(manager.projects || 0),
        employees: Number(manager.employees || 0),
      }));

      setAssignments(receivedAssignments);
      setProjects(receivedProjects);
      setReportingManagers(receivedManagers);

      const currentSelectedId = selectedProjectIdRef.current;

      const currentProject = receivedProjects.find(
        (project) => project.id === currentSelectedId
      );

      const nextProject = currentProject || receivedProjects[0] || null;
      const nextProjectId = nextProject?.id || "";

      selectedProjectIdRef.current = nextProjectId;
      setSelectedProjectId(nextProjectId);
      setSelectedManagerIds(nextProject?.managerIds || []);
    } catch (err) {
      console.error("Assignment loading error:", err);

      setError(
        err instanceof Error
          ? err.message
          : "Unable to load project assignments."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial page load.
  useEffect(() => {
    void Promise.resolve().then(loadAssignments);
  }, [loadAssignments]);

  // --------------------------------------------------
  // PROJECT SELECTION
  // --------------------------------------------------

  const handleProjectChange = (projectId: string) => {
    selectedProjectIdRef.current = projectId;

    setSelectedProjectId(projectId);

    const selectedProject = projects.find(
      (project) => project.id === projectId
    );

    setSelectedManagerIds(selectedProject?.managerIds || []);
    setError("");
    setSuccess("");
  };

  // --------------------------------------------------
  // MANAGER CHECKBOX SELECTION
  // --------------------------------------------------

  const toggleManager = (managerId: string) => {
    setSelectedManagerIds((current) =>
      current.includes(managerId)
        ? current.filter((id) => id !== managerId)
        : [...current, managerId]
    );

    setError("");
    setSuccess("");
  };

  const selectedProject = projects.find(
    (project) => project.id === selectedProjectId
  );

  // --------------------------------------------------
  // OPEN ASSIGN PROJECT POPUP
  // --------------------------------------------------

  const openAssignProjectPopup = (projectId?: string) => {
    setError("");
    setSuccess("");

    if (projectId) {
      handleProjectChange(projectId);
    }

    setShowAssignProject(true);
  };

  // --------------------------------------------------
  // SAVE PROJECT ASSIGNMENT
  // --------------------------------------------------

  const handleAssignProject = async () => {
    setError("");
    setSuccess("");

    if (!selectedProjectId) {
      setError("Please select a project.");
      return;
    }

    if (selectedManagerIds.length === 0) {
      setError("Please select at least one Reporting Manager.");
      return;
    }

    setSaving(true);

    try {
      const response = await fetch("/api/project-manager/dashboard", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          project_id: selectedProjectId,
          reporting_manager_ids: selectedManagerIds,
        }),
      });

      const responseText = await response.text();

      let result: {
        success?: boolean;
        message?: string;
      };

      try {
        result = JSON.parse(responseText);
      } catch {
        console.error("Invalid assignment response:", responseText);

        throw new Error(
          "The server returned an invalid response while saving the assignment."
        );
      }

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Unable to save project assignment."
        );
      }

      setSuccess(result.message || "Project assigned successfully.");

      setLoading(true);
      await loadAssignments();

      // Close the popup after successful save and reload.
      setShowAssignProject(false);
    } catch (err) {
      console.error("Project assignment save error:", err);

      setError(
        err instanceof Error
          ? err.message
          : "Unable to save project assignment."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResourceRequest = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    setResourceRequestError("");
    setResourceRequestWarning("");
    setResourceRequestSaving(true);

    try {
      const response = await fetch("/api/project-manager/resource-requests", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(resourceRequestForm),
      });

      const responseText = await response.text();
      let result: {
        success?: boolean;
        message?: string;
        notificationWarning?: string;
      };

      try {
        result = JSON.parse(responseText);
      } catch {
        console.error("Invalid resource request response:", responseText);
        throw new Error(
          "The server returned an invalid response while submitting the request."
        );
      }

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Unable to submit resource request.");
      }

      setSuccess(result.message || "Resource request submitted successfully.");
      setResourceRequestWarning(result.notificationWarning || "");
      setResourceRequestForm(initialResourceRequestForm);
      setShowResourceRequest(false);
    } catch (err) {
      console.error("Resource request submission error:", err);
      setResourceRequestError(
        err instanceof Error
          ? err.message
          : "Unable to submit resource request."
      );
    } finally {
      setResourceRequestSaving(false);
    }
  };

  // --------------------------------------------------
  // SEARCH AND FILTER
  // --------------------------------------------------

  const filteredAssignments = useMemo(() => {
    const query = search.trim().toLowerCase();

    return assignments.filter((assignment) => {
      const matchesSearch =
        !query ||
        [
          assignment.title,
          assignment.manager,
          assignment.type,
          assignment.date,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query);

      const matchesType =
        selectedType === "all" || assignment.type === selectedType;

      return matchesSearch && matchesType;
    });
  }, [assignments, search, selectedType]);

  // --------------------------------------------------
  // SUMMARY
  // --------------------------------------------------

  const managerCount = assignments.filter(
    (item) => item.type === "project"
  ).length;

  const projectCount = projects.filter(
    (project) => project.managerIds.length > 0
  ).length;

  const unassignedCount = projects.filter(
    (project) => project.managerIds.length === 0
  ).length;

  // --------------------------------------------------
  // RENDER
  // --------------------------------------------------

  return (
    <div className="flex h-[100dvh] min-h-0 w-full overflow-hidden bg-[#F4F6FB] text-slate-900">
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

        {/* PAGE CONTENT */}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div className="mx-auto w-full max-w-[1700px] space-y-6 p-4 sm:p-5 lg:p-6">

            {/* PAGE TITLE AND ACTION BUTTONS */}
            <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2 text-blue-600">
                  <ClipboardList size={20} />
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Manager Workspace
                  </span>
                </div>

                <h1 className="mt-2 text-2xl font-bold text-slate-900">
                  Project Assignments
                </h1>

                <p className="mt-1 text-sm text-slate-500">
                  View project allocations and assign projects to Reporting
                  Managers.
                </p>
              </div>

              {/* PAGE ACTION BUTTONS */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setSuccess("");
                    setResourceRequestError("");
                    setResourceRequestWarning("");
                    setResourceRequestForm(initialResourceRequestForm);
                    setShowResourceRequest(true);
                  }}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700"
                >
                  <BriefcaseBusiness size={15} />
                  Resource Request
                </button>

                <button
                  type="button"
                  onClick={() => openAssignProjectPopup()}
                  disabled={loading || projects.length === 0}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <UserPlus size={15} />
                  Assign Project
                </button>

                <button
                  type="button"
                  onClick={() => setShowAllAssignments(true)}
                  disabled={loading}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Eye size={15} />
                  View All Assignments
                  <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px]">
                    {assignments.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setLoading(true);
                    void loadAssignments();
                  }}
                  disabled={loading || saving}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw
                    size={15}
                    className={loading ? "animate-spin" : ""}
                  />
                  Refresh
                </button>
              </div>
            </section>

            {/* ERROR MESSAGE */}
            {error && !showAssignProject && !showResourceRequest && (
              <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                <AlertCircle size={18} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* SUCCESS MESSAGE */}
            {success &&
              !showAssignProject &&
              !showResourceRequest && (
              <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">
                <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
                <span>{success}</span>
              </div>
            )}

            {resourceRequestWarning &&
              !showAssignProject &&
              !showResourceRequest && (
                <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                  <AlertCircle size={18} className="mt-0.5 shrink-0" />
                  <span>{resourceRequestWarning}</span>
                </div>
              )}

            {/* SUMMARY CARDS */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">Total Projects</p>
                  <FolderKanban size={22} className="text-blue-600" />
                </div>
                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {projects.length}
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  All created projects
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">Assigned Projects</p>
                  <CheckCircle2 size={22} className="text-emerald-600" />
                </div>
                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {projectCount}
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Projects with a Reporting Manager
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">
                    Manager Assignments
                  </p>
                  <Users size={22} className="text-violet-600" />
                </div>
                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {managerCount}
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Active project-to-manager links
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">
                    Unassigned Projects
                  </p>
                  <UserRoundCheck size={22} className="text-orange-600" />
                </div>
                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {unassignedCount}
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Awaiting Reporting Manager
                </p>
              </div>
            </section>

            {/* ALL PROJECTS CARDS */}
            <section className="space-y-4">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    All Projects
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    View all projects and their current Reporting Manager
                    allocations.
                  </p>
                </div>

                <span className="w-fit rounded-full bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700">
                  {projects.length} Projects
                </span>
              </div>

              {loading ? (
                <div className="flex min-h-[180px] items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white text-sm text-slate-500">
                  <RefreshCw size={18} className="animate-spin" />
                  Loading projects...
                </div>
              ) : projects.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center">
                  <FolderKanban className="mx-auto h-9 w-9 text-slate-300" />
                  <h3 className="mt-3 text-sm font-semibold text-slate-700">
                    No Projects Found
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Create a project to view it here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {projects.map((project) => {
                    const assignedManagers = reportingManagers.filter(
                      (manager) => project.managerIds.includes(manager.id)
                    );

                    const isAssigned = project.managerIds.length > 0;

                    return (
                      <article
                        key={project.id}
                        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-blue-200 hover:shadow-md"
                      >
                        <div className="p-5">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                                <FolderKanban size={21} />
                              </div>

                              <div className="min-w-0">
                                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                                  {project.code || "Project"}
                                </p>
                                <h3 className="mt-1 break-words text-sm font-bold text-slate-900">
                                  {project.name}
                                </h3>
                              </div>
                            </div>

                            <span
                              className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                                isAssigned
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-amber-50 text-amber-700"
                              }`}
                            >
                              {isAssigned ? "Assigned" : "Unassigned"}
                            </span>
                          </div>

                          {project.description && (
                            <p className="mt-3 line-clamp-2 text-xs leading-5 text-slate-500">
                              {project.description}
                            </p>
                          )}

                          <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                            {/* REPORTING MANAGERS */}
                            <div>
                              <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                                Reporting Managers
                              </p>

                              {assignedManagers.length > 0 ? (
                                <div className="flex flex-wrap gap-2">
                                  {assignedManagers.map((manager) => (
                                    <div
                                      key={manager.id}
                                      className="inline-flex max-w-full items-center gap-2 rounded-lg bg-blue-50 px-2.5 py-1.5"
                                    >
                                      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[9px] font-bold text-blue-700">
                                        {manager.initials ||
                                          manager.name
                                            .slice(0, 2)
                                            .toUpperCase()}
                                      </div>
                                      <span className="truncate text-[11px] font-semibold text-blue-800">
                                        {manager.name}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-xs text-amber-600">
                                  No Reporting Manager assigned
                                </p>
                              )}
                            </div>

                            {/* PROJECT DATES */}
                            <div className="grid grid-cols-2 gap-3">
                              <div className="rounded-lg bg-slate-50 p-2.5">
                                <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                                  <CalendarDays size={12} />
                                  Start Date
                                </div>
                                <p className="mt-1 text-xs font-semibold text-slate-700">
                                  {project.startDate || "Not Set"}
                                </p>
                              </div>

                              <div className="rounded-lg bg-slate-50 p-2.5">
                                <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                                  <CalendarClock size={12} />
                                  Due Date
                                </div>
                                <p className="mt-1 text-xs font-semibold text-slate-700">
                                  {project.dueDate || "Not Set"}
                                </p>
                              </div>
                            </div>

                            {/* PROJECT STATUS AND EMPLOYEES */}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${getStatusStyle(
                                  project.status
                                )}`}
                              >
                                {project.status || "Planning"}
                              </span>

                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                                <Users size={13} />
                                {project.employees || 0} Employees
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* QUICK SELECT */}
                        <div className="border-t border-slate-100 bg-slate-50 px-5 py-3">
                          <button
                            type="button"
                            onClick={() =>
                              openAssignProjectPopup(project.id)
                            }
                            disabled={saving}
                            className="inline-flex items-center gap-2 text-xs font-semibold text-blue-600 hover:text-blue-800 disabled:opacity-50"
                          >
                            <UserPlus size={14} />
                            {isAssigned
                              ? "Update Manager Assignment"
                              : "Assign Reporting Manager"}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* ASSIGNMENT FORM IS NOW IN POPUP */}
            {/* BOTTOM ALL ASSIGNMENTS TABLE REMOVED */}
          </div>
        </div>
      </main>

      {/* --------------------------------------------------
          VIEW ALL ASSIGNMENTS POPUP
      -------------------------------------------------- */}
      {showAllAssignments && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowAllAssignments(false);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="all-assignments-title"
            className="flex max-h-[92dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            {/* POPUP HEADER */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                  <ClipboardList size={21} />
                </div>

                <div className="min-w-0">
                  <h2
                    id="all-assignments-title"
                    className="text-base font-bold text-slate-900 sm:text-lg"
                  >
                    All Assignments
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    View and search all assignment records.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowAllAssignments(false)}
                aria-label="Close assignments popup"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
              >
                <X size={19} />
              </button>
            </div>

            {/* POPUP SUMMARY AND FILTERS */}
            <div className="shrink-0 space-y-4 border-b border-slate-100 p-4 sm:p-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500">
                    Total Assignments
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-900">
                    {assignments.length}
                  </p>
                </div>

                <div className="rounded-xl bg-blue-50 p-3">
                  <p className="text-[11px] text-blue-600">
                    Project Assignments
                  </p>
                  <p className="mt-1 text-xl font-bold text-blue-700">
                    {
                      assignments.filter((item) => item.type === "project")
                        .length
                    }
                  </p>
                </div>

                <div className="rounded-xl bg-violet-50 p-3">
                  <p className="text-[11px] text-violet-600">
                    Manager Assignments
                  </p>
                  <p className="mt-1 text-xl font-bold text-violet-700">
                    {
                      assignments.filter((item) => item.type === "manager")
                        .length
                    }
                  </p>
                </div>

                <div className="rounded-xl bg-orange-50 p-3">
                  <p className="text-[11px] text-orange-600">
                    Employee Pending
                  </p>
                  <p className="mt-1 text-xl font-bold text-orange-700">
                    {
                      assignments.filter((item) => item.type === "employee")
                        .length
                    }
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative min-w-0 flex-1">
                  <Search
                    size={16}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    type="text"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search assignments..."
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none transition focus:border-blue-400 focus:bg-white"
                  />
                </div>

                <select
                  value={selectedType}
                  onChange={(event) => setSelectedType(event.target.value)}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-blue-400 sm:w-48"
                >
                  <option value="all">All Types</option>
                  <option value="project">Project</option>
                  <option value="manager">Manager Pending</option>
                  <option value="employee">Employee Pending</option>
                </select>
              </div>

              <p className="text-[11px] text-slate-500">
                Showing {filteredAssignments.length} of {assignments.length}{" "}
                assignment records.
              </p>
            </div>

            {/* POPUP TABLE CONTENT */}
            <div className="min-h-0 flex-1 overflow-auto">
              {loading ? (
                <div className="flex min-h-[220px] items-center justify-center gap-3 text-sm text-slate-500">
                  <RefreshCw size={18} className="animate-spin" />
                  Loading assignments...
                </div>
              ) : filteredAssignments.length === 0 ? (
                <div className="flex min-h-[250px] flex-col items-center justify-center px-4 text-center">
                  <CheckCircle2 size={38} className="text-slate-300" />

                  <h3 className="mt-3 text-sm font-semibold text-slate-700">
                    No assignments found
                  </h3>

                  <p className="mt-1 text-xs text-slate-400">
                    {search || selectedType !== "all"
                      ? "Try changing your search or filter."
                      : "There are currently no assignments available."}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[700px] text-left">
                    <thead className="sticky top-0 z-10 bg-slate-50">
                      <tr className="border-b border-slate-100 text-xs text-slate-500">
                        <th className="px-5 py-4 font-semibold">
                          Assignment
                        </th>
                        <th className="px-4 py-4 font-semibold">
                          Assignment Type
                        </th>
                        <th className="px-4 py-4 font-semibold">
                          Manager / Assigned To
                        </th>
                        <th className="px-4 py-4 font-semibold">Date</th>
                      </tr>
                    </thead>

                    <tbody>
                      {filteredAssignments.map((assignment) => {
                        const Icon = getAssignmentIcon(assignment.type);

                        return (
                          <tr
                            key={assignment.id}
                            className="border-b border-slate-100 last:border-0 hover:bg-slate-50"
                          >
                            <td className="px-5 py-4">
                              <div className="flex items-center gap-3">
                                <div
                                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${getAssignmentStyle(
                                    assignment.type
                                  )}`}
                                >
                                  <Icon size={19} />
                                </div>

                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-slate-800">
                                    {assignment.title}
                                  </p>
                                  <p className="mt-1 break-all text-[11px] text-slate-400">
                                    ID: {assignment.id}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="px-4 py-4">
                              <span
                                className={`inline-flex rounded-full px-3 py-1.5 text-[10px] font-semibold ${getAssignmentStyle(
                                  assignment.type
                                )}`}
                              >
                                {getAssignmentLabel(assignment.type)}
                              </span>
                            </td>

                            <td className="px-4 py-4 text-xs text-slate-600">
                              {assignment.manager}
                            </td>

                            <td className="px-4 py-4">
                              <span className="flex items-center gap-2 text-xs text-slate-600">
                                <CalendarDays
                                  size={14}
                                  className="shrink-0 text-slate-400"
                                />
                                {assignment.date || "Not Set"}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* POPUP FOOTER */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-6">
              <p className="text-[11px] text-slate-500">
                {filteredAssignments.length} assignments displayed
              </p>

              <button
                type="button"
                onClick={() => setShowAllAssignments(false)}
                className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
              >
                Close
              </button>
            </div>
          </section>
        </div>
      )}

      {/* --------------------------------------------------
          ASSIGN PROJECT POPUP
      -------------------------------------------------- */}
      {showAssignProject && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) {
              setShowAssignProject(false);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="assign-project-title"
            className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            {/* POPUP HEADER */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                  <UserPlus size={21} />
                </div>

                <div className="min-w-0">
                  <h2
                    id="assign-project-title"
                    className="text-base font-bold text-slate-900 sm:text-lg"
                  >
                    Assign Project to Reporting Manager
                  </h2>

                  <p className="mt-1 text-xs text-slate-500">
                    Select a project and assign one or multiple Reporting Managers.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowAssignProject(false)}
                disabled={saving}
                aria-label="Close assign project popup"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
              >
                <X size={19} />
              </button>
            </div>

            {/* POPUP CONTENT */}
            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">

                {/* PROJECT SELECTION */}
                <div className="space-y-3">
                  <label
                    htmlFor="project-select"
                    className="block text-sm font-semibold text-slate-700"
                  >
                    1. Select Project
                  </label>

                  <div className="relative">
                    <FolderKanban
                      size={17}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />

                    <select
                      id="project-select"
                      value={selectedProjectId}
                      onChange={(event) =>
                        handleProjectChange(event.target.value)
                      }
                      disabled={loading || projects.length === 0 || saving}
                      className="h-12 w-full appearance-none rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-10 text-sm text-slate-700 outline-none transition focus:border-blue-400 focus:bg-white disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <option value="">Select a project</option>

                      {projects.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.name}
                        </option>
                      ))}
                    </select>

                    <ChevronDown
                      size={17}
                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                  </div>

                  {selectedProject && (
                    <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-600">
                        Selected Project
                      </p>

                      <p className="mt-1 text-sm font-bold text-slate-800">
                        {selectedProject.name}
                      </p>

                      <div className="mt-3 grid grid-cols-1 gap-2 text-xs text-slate-500 sm:grid-cols-2">
                        <p>
                          <span className="font-medium text-slate-700">
                            Start:
                          </span>{" "}
                          {selectedProject.startDate || "Not Set"}
                        </p>

                        <p>
                          <span className="font-medium text-slate-700">
                            Due:
                          </span>{" "}
                          {selectedProject.dueDate || "Not Set"}
                        </p>
                      </div>
                    </div>
                  )}

                  {!loading && projects.length === 0 && (
                    <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-700">
                      No projects are available. Create a project before assigning Reporting Managers.
                    </p>
                  )}
                </div>

                {/* REPORTING MANAGER SELECTION */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-sm font-semibold text-slate-700">
                      2. Select Reporting Managers
                    </label>

                    <span className="rounded-full bg-blue-50 px-3 py-1 text-[11px] font-semibold text-blue-700">
                      {selectedManagerIds.length} selected
                    </span>
                  </div>

                  <div className="max-h-[300px] space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3">
                    {loading ? (
                      <div className="flex min-h-[120px] items-center justify-center gap-2 text-xs text-slate-500">
                        <RefreshCw size={16} className="animate-spin" />
                        Loading Reporting Managers...
                      </div>
                    ) : reportingManagers.length === 0 ? (
                      <div className="flex min-h-[120px] flex-col items-center justify-center text-center">
                        <Users size={26} className="text-slate-300" />

                        <p className="mt-2 text-xs font-medium text-slate-600">
                          No active Reporting Managers found.
                        </p>
                      </div>
                    ) : (
                      reportingManagers.map((manager) => {
                        const checked = selectedManagerIds.includes(
                          manager.id
                        );

                        return (
                          <label
                            key={manager.id}
                            className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition ${
                              checked
                                ? "border-blue-300 bg-blue-50"
                                : "border-slate-200 bg-white hover:border-blue-200"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleManager(manager.id)}
                              disabled={!selectedProjectId || saving}
                              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:cursor-not-allowed"
                            />

                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700">
                              {manager.initials ||
                                manager.name.slice(0, 2).toUpperCase()}
                            </div>

                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-slate-800">
                                {manager.name}
                              </p>

                              <p className="mt-0.5 text-[11px] text-slate-500">
                                {manager.projects} assigned project(s)
                              </p>
                            </div>

                            {checked && (
                              <Check
                                size={17}
                                className="shrink-0 text-blue-600"
                              />
                            )}
                          </label>
                        );
                      })
                    )}
                  </div>

                  <p className="text-[11px] text-slate-400">
                    You can select one manager or multiple managers.
                  </p>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedManagerIds([]);
                      setError("");
                      setSuccess("");
                    }}
                    disabled={saving || selectedManagerIds.length === 0}
                    className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <X size={14} />
                    Clear Selection
                  </button>
                </div>
              </div>

              {/* POPUP ERROR */}
              {error && (
                <div className="mt-5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  {error}
                </div>
              )}

              {/* POPUP SUCCESS */}
              {success && (
                <div className="mt-5 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700">
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                  {success}
                </div>
              )}
            </div>

            {/* POPUP FOOTER */}
            <div className="flex shrink-0 flex-col justify-between gap-3 border-t border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:px-6">
              <div className="text-xs text-slate-500">
                {selectedProject
                  ? `${selectedProject.name} · ${selectedManagerIds.length} manager(s) selected`
                  : "Choose a project and Reporting Managers."}
              </div>

              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setShowAssignProject(false)}
                  disabled={saving}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={() => void handleAssignProject()}
                  disabled={
                    saving ||
                    loading ||
                    !selectedProjectId ||
                    selectedManagerIds.length === 0
                  }
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? (
                    <RefreshCw size={15} className="animate-spin" />
                  ) : (
                    <UserPlus size={15} />
                  )}

                  {saving ? "Saving Assignment..." : "Save Assignment"}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {showResourceRequest && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget &&
              !resourceRequestSaving
            ) {
              setShowResourceRequest(false);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="resource-request-title"
            className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <BriefcaseBusiness size={21} />
                </div>
                <div className="min-w-0">
                  <h2
                    id="resource-request-title"
                    className="text-base font-bold text-slate-900 sm:text-lg"
                  >
                    Create Resource Request
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Submit project staffing requirements to Bench Managers.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowResourceRequest(false)}
                disabled={resourceRequestSaving}
                aria-label="Close resource request popup"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
              >
                <X size={19} />
              </button>
            </div>

            <form
              onSubmit={handleResourceRequest}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label
                      htmlFor="resource-project-type"
                      className="block text-sm font-semibold text-slate-700"
                    >
                      Project Type
                    </label>
                    <select
                      id="resource-project-type"
                      required
                      value={resourceRequestForm.projectType}
                      onChange={(event) =>
                        setResourceRequestForm((current) => ({
                          ...current,
                          projectType: event.target.value as "new" | "existing",
                          projectId: "",
                          projectName: "",
                        }))
                      }
                      disabled={resourceRequestSaving}
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-400"
                    >
                      <option value="new">New Project</option>
                      <option value="existing">Existing Project</option>
                    </select>
                  </div>

                  <div className="space-y-2">
                    {resourceRequestForm.projectType === "existing" ? (
                      <>
                        <label
                          htmlFor="resource-project-select"
                          className="block text-sm font-semibold text-slate-700"
                        >
                          Existing Project
                        </label>
                        <select
                          id="resource-project-select"
                          required
                          value={resourceRequestForm.projectId}
                          onChange={(event) =>
                            setResourceRequestForm((current) => ({
                              ...current,
                              projectId: event.target.value,
                            }))
                          }
                          disabled={
                            resourceRequestSaving ||
                            loading ||
                            projects.length === 0
                          }
                          className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-400 disabled:cursor-not-allowed disabled:bg-slate-50"
                        >
                          <option value="">Select an existing project</option>
                          {projects.map((project) => (
                            <option key={project.id} value={project.id}>
                              {project.name}
                            </option>
                          ))}
                        </select>
                        {!loading && projects.length === 0 && (
                          <p className="text-xs text-amber-700">
                            No existing projects are available. Choose New
                            Project instead.
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <label
                          htmlFor="resource-project-name"
                          className="block text-sm font-semibold text-slate-700"
                        >
                          New Project Name
                        </label>
                        <input
                          id="resource-project-name"
                          required
                          maxLength={150}
                          value={resourceRequestForm.projectName}
                          onChange={(event) =>
                            setResourceRequestForm((current) => ({
                              ...current,
                              projectName: event.target.value,
                            }))
                          }
                          disabled={resourceRequestSaving}
                          placeholder="Enter the project name"
                          className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:border-indigo-400 disabled:bg-slate-50"
                        />
                      </>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="resource-required-role"
                      className="block text-sm font-semibold text-slate-700"
                    >
                      Required IT Job Role
                    </label>
                    <select
                      id="resource-required-role"
                      required
                      value={resourceRequestForm.requiredRole}
                      onChange={(event) =>
                        setResourceRequestForm((current) => ({
                          ...current,
                          requiredRole: event.target.value,
                        }))
                      }
                      disabled={resourceRequestSaving}
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-400"
                    >
                      <option value="">Select an IT job role</option>
                      {itJobDepartments.map((department) => (
                        <optgroup
                          key={department.name}
                          label={department.name}
                        >
                          {department.titles.map((title) => (
                            <option key={title} value={title}>
                              {title}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="resource-technology"
                      className="block text-sm font-semibold text-slate-700"
                    >
                      Technology / Skill
                    </label>
                    <select
                      id="resource-technology"
                      required
                      value={resourceRequestForm.technology}
                      onChange={(event) =>
                        setResourceRequestForm((current) => ({
                          ...current,
                          technology: event.target.value,
                        }))
                      }
                      disabled={resourceRequestSaving}
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-400"
                    >
                      <option value="">Select a technology or skill</option>
                      {skillsData.categories.map((category) => (
                        <optgroup key={category.name} label={category.name}>
                          {category.skills.map((skill) => (
                            <option key={skill} value={skill}>
                              {skill}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="resource-experience"
                      className="block text-sm font-semibold text-slate-700"
                    >
                      Required Experience
                    </label>
                    <select
                      id="resource-experience"
                      required
                      value={resourceRequestForm.experienceRange}
                      onChange={(event) =>
                        setResourceRequestForm((current) => ({
                          ...current,
                          experienceRange: event.target.value,
                        }))
                      }
                      disabled={resourceRequestSaving}
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-400"
                    >
                      <option value="">Select an experience range</option>
                      {experienceRangeOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="resource-timeframe"
                      className="block text-sm font-semibold text-slate-700"
                    >
                      Required By
                    </label>
                    <select
                      id="resource-timeframe"
                      required
                      value={resourceRequestForm.timeframe}
                      onChange={(event) =>
                        setResourceRequestForm((current) => ({
                          ...current,
                          timeframe: event.target.value,
                        }))
                      }
                      disabled={resourceRequestSaving}
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-400"
                    >
                      <option value="">Select when resources are needed</option>
                      {timeframeOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2 sm:col-span-2">
                    <label
                      htmlFor="resource-count"
                      className="block text-sm font-semibold text-slate-700"
                    >
                      Number of Resources
                    </label>
                    <select
                      id="resource-count"
                      value={resourceRequestForm.resourceCount}
                      onChange={(event) =>
                        setResourceRequestForm((current) => ({
                          ...current,
                          resourceCount: event.target.value,
                        }))
                      }
                      disabled={resourceRequestSaving}
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-400 sm:max-w-[calc(50%-0.5rem)]"
                    >
                      {Array.from({ length: 10 }, (_, index) => index + 1).map(
                        (count) => (
                          <option key={count} value={count}>
                            {count}
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  <div className="space-y-2 sm:col-span-2">
                    <label
                      htmlFor="resource-additional-requirements"
                      className="block text-sm font-semibold text-slate-700"
                    >
                      Additional Requirements
                      <span className="ml-1 font-normal text-slate-400">
                        (optional)
                      </span>
                    </label>
                    <textarea
                      id="resource-additional-requirements"
                      maxLength={2000}
                      rows={3}
                      value={resourceRequestForm.additionalRequirements}
                      onChange={(event) =>
                        setResourceRequestForm((current) => ({
                          ...current,
                          additionalRequirements: event.target.value,
                        }))
                      }
                      disabled={resourceRequestSaving}
                      placeholder="Add any other skills or project details"
                      className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:border-indigo-400 disabled:bg-slate-50"
                    />
                  </div>
                </div>

                {resourceRequestError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700"
                  >
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />
                    {resourceRequestError}
                  </div>
                )}
              </div>

              <div className="flex shrink-0 flex-col-reverse justify-end gap-2 border-t border-slate-200 bg-slate-50 p-4 sm:flex-row sm:px-6">
                <button
                  type="button"
                  onClick={() => setShowResourceRequest(false)}
                  disabled={resourceRequestSaving}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resourceRequestSaving}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {resourceRequestSaving ? (
                    <RefreshCw size={15} className="animate-spin" />
                  ) : (
                    <BriefcaseBusiness size={15} />
                  )}
                  {resourceRequestSaving
                    ? "Submitting Request..."
                    : "Submit Resource Request"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
