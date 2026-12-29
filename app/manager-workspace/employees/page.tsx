
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  RefreshCw,
  Search,
  Users,
  UserCheck,
  UserRound,
} from "lucide-react";

import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import { createClient as createSupabaseBrowserClient } from "@/lib/supabase-browser";
import type { Profile } from "@/lib/types";

type EmployeeFilter = "all" | "assigned" | "unassigned";

type ProjectEmployee = {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  designation: string;
  reportingManager: string;
  projects: string[];
  hasProject: boolean;
  status: string;
};

type EmployeeApiRecord = Record<string, unknown>;

type DashboardResponse = {
  success: boolean;
  employees?: EmployeeApiRecord[];
  projectEmployees?: EmployeeApiRecord[];
  projects?: EmployeeApiRecord[];
  message?: string;
};

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

function normalizeStatus(status: string) {
  return status.trim().toLowerCase().replaceAll("_", " ");
}

function isActiveEmployee(employee: ProjectEmployee) {
  const status = normalizeStatus(employee.status);

  return status === "active" || status === "working";
}

function getStatusClass(status: string) {
  const value = normalizeStatus(status);

  if (value === "active" || value === "working") {
    return "bg-emerald-50 text-emerald-700";
  }

  if (value.includes("notice")) {
    return "bg-amber-50 text-amber-700";
  }

  if (value.includes("resign") || value.includes("terminat")) {
    return "bg-rose-50 text-rose-700";
  }

  if (value.includes("inactive")) {
    return "bg-slate-100 text-slate-600";
  }

  return "bg-blue-50 text-blue-700";
}

function getInitials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "NA"
  );
}

function getString(
  record: EmployeeApiRecord,
  ...keys: string[]
): string {
  for (const key of keys) {
    const value = record[key];

    if (value !== null && value !== undefined && value !== "") {
      return String(value);
    }
  }

  return "";
}

// --------------------------------------------------
// MAP EMPLOYEE
// --------------------------------------------------

function mapEmployee(record: EmployeeApiRecord): ProjectEmployee {
  const firstName = getString(record, "first_name", "firstName");
  const lastName = getString(record, "last_name", "lastName");

  const name =
    getString(record, "name", "full_name", "fullName") ||
    `${firstName} ${lastName}`.trim() ||
    "Unnamed Employee";

  const rawProjects =
    record.projects ??
    record.assigned_projects ??
    record.assignedProjects;

  let projects: string[] = [];

  if (Array.isArray(rawProjects)) {
    projects = rawProjects
      .map((item) => {
        if (typeof item === "string") return item;

        if (item && typeof item === "object") {
          const project = item as EmployeeApiRecord;

          return (
            getString(project, "name", "project_name", "projectName") ||
            "Unnamed Project"
          );
        }

        return "";
      })
      .filter(Boolean);
  }

  const singleProject = getString(
    record,
    "project_name",
    "projectName"
  );

  if (singleProject && projects.length === 0) {
    projects = [singleProject];
  }

  // project_id is important because some API responses
  // return the project ID without returning project names.
  const projectId = getString(
    record,
    "project_id",
    "projectId"
  );

  const projectIds = record.project_ids;

  const hasProject =
    Boolean(projectId) ||
    projects.length > 0 ||
    (Array.isArray(projectIds) && projectIds.length > 0);

  if (hasProject && projects.length === 0) {
    projects = ["Project Assigned"];
  }

  return {
    id: getString(record, "id", "employee_id"),
    employeeId: getString(
      record,
      "employee_id",
      "employeeId",
      "emp_id"
    ),
    name,
    email: getString(record, "email", "work_email"),
    designation:
      getString(
        record,
        "designation",
        "job_title",
        "position"
      ) || "Not Assigned",
    reportingManager:
      getString(
        record,
        "reporting_manager",
        "reportingManager",
        "manager_name",
        "managerName"
      ) || "Not Assigned",
    projects,
    hasProject,
    status:
      getString(record, "status", "employment_status") ||
      "Unknown",
  };
}

// --------------------------------------------------
// MAIN PAGE
// --------------------------------------------------

export default function ProjectEmployeesPage() {
  const router = useRouter();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  const [employees, setEmployees] = useState<ProjectEmployee[]>([]);

  const [employeeFilter, setEmployeeFilter] =
    useState<EmployeeFilter>("all");

  const [search, setSearch] = useState("");
  const [selectedStatus, setSelectedStatus] = useState("all");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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

        const { data: profileData, error: profileError } =
          await supabase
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
  // LOAD EMPLOYEES
  // --------------------------------------------------

  const loadEmployees = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        "/api/project-manager/dashboard",
        {
          method: "GET",
          cache: "no-store",
        }
      );

      const result: DashboardResponse = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Unable to load project employees."
        );
      }

      let records: EmployeeApiRecord[] = [];

      // Preferred response: all employees, including
      // employees without project assignments.
      if (Array.isArray(result.employees)) {
        records = result.employees;
      } else if (Array.isArray(result.projectEmployees)) {
        records = result.projectEmployees;
      } else if (Array.isArray(result.projects)) {
        // Fallback: collect assigned employees from projects.
        records = result.projects.flatMap((project) => {
          const assigned = project.assignedEmployees;

          if (!Array.isArray(assigned)) return [];

          return assigned.map((employee) => ({
            ...(employee as EmployeeApiRecord),
            project_id: project.id,
            project_name: project.name,
          }));
        });
      }

      const mappedEmployees = records
        .map(mapEmployee)
        .filter((employee) => employee.id);

      // Remove duplicate employees if they appear in
      // multiple project records.
      const uniqueEmployees = Array.from(
        new Map(
          mappedEmployees.map((employee) => [
            employee.id,
            employee,
          ])
        ).values()
      );

      setEmployees(uniqueEmployees);
    } catch (err) {
      console.error("Project employees loading error:", err);

      setError(
        err instanceof Error
          ? err.message
          : "Unable to load project employees."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  // --------------------------------------------------
  // INITIAL LOAD
  // --------------------------------------------------

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadEmployees();
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [loadEmployees]);

  // --------------------------------------------------
  // EMPLOYEE COUNTS
  // --------------------------------------------------

  const activeEmployees = useMemo(() => {
    return employees.filter(isActiveEmployee);
  }, [employees]);

  const assignedEmployeeList = useMemo(() => {
    return activeEmployees.filter(
      (employee) => employee.hasProject
    );
  }, [activeEmployees]);

  const unassignedEmployeeList = useMemo(() => {
    return activeEmployees.filter(
      (employee) => !employee.hasProject
    );
  }, [activeEmployees]);

  const assignedEmployees = assignedEmployeeList.length;
  const unassignedEmployees = unassignedEmployeeList.length;

  // --------------------------------------------------
  // CARD FILTER
  // --------------------------------------------------

  const selectedEmployees = useMemo(() => {
    switch (employeeFilter) {
      case "assigned":
        return assignedEmployeeList;

      case "unassigned":
        return unassignedEmployeeList;

      case "all":
      default:
        return activeEmployees;
    }
  }, [
    employeeFilter,
    activeEmployees,
    assignedEmployeeList,
    unassignedEmployeeList,
  ]);

  // --------------------------------------------------
  // SEARCH AND STATUS FILTER
  // --------------------------------------------------

  const filteredEmployees = useMemo(() => {
    const query = search.trim().toLowerCase();

    return selectedEmployees.filter((employee) => {
      const matchesSearch =
        !query ||
        [
          employee.name,
          employee.employeeId,
          employee.email,
          employee.designation,
          employee.reportingManager,
          employee.projects.join(" "),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query);

      const matchesStatus =
        selectedStatus === "all" ||
        normalizeStatus(employee.status) === selectedStatus;

      return matchesSearch && matchesStatus;
    });
  }, [selectedEmployees, search, selectedStatus]);

  // --------------------------------------------------
  // AVAILABLE STATUSES
  // --------------------------------------------------

  const uniqueStatuses = useMemo(() => {
    return Array.from(
      new Set(
        employees.map((employee) =>
          normalizeStatus(employee.status)
        )
      )
    ).sort();
  }, [employees]);

  // --------------------------------------------------
  // TABLE HEADING
  // --------------------------------------------------

  const tableHeading = {
    all: "All Active Employees",
    assigned: "Assigned Employees",
    unassigned: "Unassigned Employees",
  }[employeeFilter];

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

            {/* PAGE HEADER */}
            <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2 text-blue-600">
                  <Users size={20} />

                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Manager Workspace
                  </span>
                </div>

                <h1 className="mt-2 text-2xl font-bold text-slate-900">
                  Project Employees
                </h1>

                <p className="mt-1 text-sm text-slate-500">
                  View employees and monitor their project assignments.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void loadEmployees()}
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

            {/* STATISTICS CARDS */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">

              {/* ACTIVE EMPLOYEES */}
              <button
                type="button"
                aria-pressed={employeeFilter === "all"}
                onClick={() => setEmployeeFilter("all")}
                className={`rounded-xl border bg-white p-5 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md ${
                  employeeFilter === "all"
                    ? "border-blue-500 ring-2 ring-blue-100"
                    : "border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">
                    Active Employees
                  </p>

                  <Users size={22} className="text-blue-600" />
                </div>

                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {activeEmployees.length}
                </h2>

                <p className="mt-1 text-xs text-slate-400">
                  Total active employees
                </p>

                {/* <p className="mt-3 text-[10px] font-semibold text-blue-600">
                  {employeeFilter === "all"
                    ? "Currently selected"
                    : "Click to view all"}
                </p> */}
              </button>

              {/* ASSIGNED EMPLOYEES */}
              <button
                type="button"
                aria-pressed={employeeFilter === "assigned"}
                onClick={() => setEmployeeFilter("assigned")}
                className={`rounded-xl border bg-white p-5 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md ${
                  employeeFilter === "assigned"
                    ? "border-emerald-500 ring-2 ring-emerald-100"
                    : "border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">
                    Assigned Employees
                  </p>

                  <UserCheck
                    size={22}
                    className="text-emerald-600"
                  />
                </div>

                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {assignedEmployees}
                </h2>

                <p className="mt-1 text-xs text-slate-400">
                  Active employees with projects
                </p>

                {/* <p className="mt-3 text-[10px] font-semibold text-emerald-600">
                  {employeeFilter === "assigned"
                    ? "Currently selected"
                    : "Click to view assigned employees"}
                </p> */}
              </button>

              {/* UNASSIGNED EMPLOYEES */}
              <button
                type="button"
                aria-pressed={employeeFilter === "unassigned"}
                onClick={() => setEmployeeFilter("unassigned")}
                className={`rounded-xl border bg-white p-5 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md ${
                  employeeFilter === "unassigned"
                    ? "border-orange-500 ring-2 ring-orange-100"
                    : "border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-500">
                    Unassigned Employees
                  </p>

                  <UserRound
                    size={22}
                    className="text-orange-600"
                  />
                </div>

                <h2 className="mt-3 text-3xl font-bold text-slate-900">
                  {unassignedEmployees}
                </h2>

                <p className="mt-1 text-xs text-slate-400">
                  Active employees without projects
                </p>

                {/* <p className="mt-3 text-[10px] font-semibold text-orange-600">
                  {employeeFilter === "unassigned"
                    ? "Currently selected"
                    : "Click to view unassigned employees"}
                </p> */}
              </button>

            </section>

            {/* EMPLOYEE LIST */}
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">

              {/* SEARCH AND FILTER */}
              <div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:p-5">

                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {tableHeading}
                  </h2>

                  <p className="mt-1 text-xs text-slate-500">
                    Showing {filteredEmployees.length} of{" "}
                    {selectedEmployees.length} employees
                  </p>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">

                  {/* SEARCH */}
                  <div className="relative w-full sm:w-64">
                    <Search
                      size={16}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />

                    <input
                      type="text"
                      value={search}
                      onChange={(event) =>
                        setSearch(event.target.value)
                      }
                      placeholder="Search employees..."
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none focus:border-blue-400 focus:bg-white"
                    />
                  </div>

                  {/* STATUS FILTER */}
                  <select
                    value={selectedStatus}
                    onChange={(event) =>
                      setSelectedStatus(event.target.value)
                    }
                    className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-blue-400"
                  >
                    <option value="all">All Statuses</option>

                    {uniqueStatuses.map((status) => (
                      <option key={status} value={status}>
                        {status.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>

                </div>
              </div>

              {/* EMPLOYEE CONTENT */}
              {loading ? (
                <div className="flex min-h-[220px] items-center justify-center gap-3 text-sm text-slate-500">
                  <RefreshCw size={18} className="animate-spin" />

                  Loading employees...
                </div>
              ) : filteredEmployees.length === 0 ? (
                <div className="flex min-h-[250px] flex-col items-center justify-center px-4 text-center">
                  <Users size={38} className="text-slate-300" />

                  <h3 className="mt-3 text-sm font-semibold text-slate-700">
                    No employees found
                  </h3>

                  <p className="mt-1 text-xs text-slate-400">
                    {search || selectedStatus !== "all"
                      ? "Try changing your search or status filter."
                      : employeeFilter === "assigned"
                        ? "There are no active employees with project assignments."
                        : employeeFilter === "unassigned"
                          ? "There are no active employees without project assignments."
                          : "There are no active employees available."}
                  </p>

                  {(search || selectedStatus !== "all") && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearch("");
                        setSelectedStatus("all");
                      }}
                      className="mt-4 rounded-lg bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      Clear Filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1050px] text-left">

                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50 text-xs text-slate-500">

                        <th className="px-5 py-4 font-semibold">
                          Employee
                        </th>

                        <th className="px-4 py-4 font-semibold">
                          Designation
                        </th>

                        <th className="px-4 py-4 font-semibold">
                          Reporting Manager
                        </th>

                        <th className="px-4 py-4 font-semibold">
                          Assigned Projects
                        </th>

                        <th className="px-4 py-4 font-semibold">
                          Status
                        </th>

                      </tr>
                    </thead>

                    <tbody>
                      {filteredEmployees.map((employee) => (
                        <tr
                          key={employee.id}
                          className="border-b border-slate-100 last:border-0 hover:bg-slate-50"
                        >

                          {/* EMPLOYEE */}
                          <td className="px-5 py-4">
                            <div className="flex items-center gap-3">

                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700">
                                {getInitials(employee.name)}
                              </div>

                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-800">
                                  {employee.name}
                                </p>

                                <p className="mt-1 text-[11px] text-slate-400">
                                  {employee.employeeId || employee.id}
                                </p>

                                <p className="mt-1 text-[11px] text-slate-400">
                                  {employee.email || "No email"}
                                </p>
                              </div>

                            </div>
                          </td>

                          {/* DESIGNATION */}
                          <td className="px-4 py-4 text-xs text-slate-600">
                            {employee.designation}
                          </td>

                          {/* REPORTING MANAGER */}
                          <td className="px-4 py-4">
                            <div className="flex items-center gap-2 text-xs text-slate-600">
                              <UserCheck
                                size={15}
                                className="text-blue-500"
                              />

                              {employee.reportingManager}
                            </div>
                          </td>

                          {/* PROJECTS */}
                          <td className="px-4 py-4">
                            {employee.hasProject ? (
                              <div className="flex max-w-[280px] flex-wrap gap-1.5">
                                {employee.projects.map(
                                  (project, index) => (
                                    <span
                                      key={`${employee.id}-${index}`}
                                      className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-700"
                                    >
                                      {project}
                                    </span>
                                  )
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">
                                No project assigned
                              </span>
                            )}
                          </td>

                          {/* STATUS */}
                          <td className="px-4 py-4">
                            <span
                              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[10px] font-semibold ${getStatusClass(
                                employee.status
                              )}`}
                            >
                              {employee.status.replaceAll("_", " ")}
                            </span>
                          </td>

                        </tr>
                      ))}
                    </tbody>

                  </table>
                </div>
              )}

              {/* FOOTER */}
              <div className="border-t border-slate-100 px-5 py-3">
                <p className="text-[11px] text-slate-500">
                  {filteredEmployees.length} employees displayed
                </p>
              </div>

            </section>

          </div>
        </div>
      </main>
    </div>
  );
}
