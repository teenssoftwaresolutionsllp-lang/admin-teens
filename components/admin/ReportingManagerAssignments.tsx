"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useAppRouter } from "@/components/NavigationLoadingProvider";
import toast from "react-hot-toast";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
  Download,
  History as HistoryIcon,
  ArrowRightLeft,
  ChevronLeft,
} from "lucide-react";

export interface AssignmentEmployee {
  id: string;
  user_id: string | null;
  employee_id: string;
  first_name: string;
  last_name: string;
  email: string;
  designation: string | null;
  status: string;
  department_id: string | null;
  project_id: string | null;
  reporting_manager_id: string | null;
  reporting_manager: string | null;
  is_reporting_manager: boolean | null;
  profile_photo_url: string | null;
}

export interface AssignmentOption {
  id: string;
  name: string;
}

export interface TransferRequest {
  id: string;
  employee_id: string;
  from_manager_id: string | null;
  to_manager_id: string;
  requested_by: string | null;
  reason: string | null;
  status: string;
  review_note: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface HistoryEntry {
  id: string;
  employee_id: string;
  previous_manager_id: string | null;
  new_manager_id: string | null;
  action: string;
  changed_by: string | null;
  note: string | null;
  created_at: string;
}

interface ReportingManagerAssignmentsProps {
  initialEmployees: AssignmentEmployee[];
  departments: AssignmentOption[];
  projects: AssignmentOption[];
  initialHistory?: HistoryEntry[];
  initialTransferRequests?: TransferRequest[];
  employeesBasePath?: string;
}

type ActiveTab =
  | "assignments"
  | "managers"
  | "others"
  | "requests"
  | "history";

type ConfirmState = {
  title: string;
  message: string;
  confirmLabel: string;
  tone?: "danger" | "primary";
  onConfirm: () => Promise<void> | void;
};
type AssignmentFilter = "all" | "unassigned" | "assigned";
type StatusScope = "active_only" | "all";

const ALLOWED_IMAGE_HOSTS = new Set([
  "res.cloudinary.com",
  "sqrxsdcqesfqzsoshwfb.supabase.co",
]);

function canRenderNextImage(url?: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && ALLOWED_IMAGE_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

function getFullName(emp: Pick<AssignmentEmployee, "first_name" | "last_name">) {
  return `${emp.first_name ?? ""} ${emp.last_name ?? ""}`.trim() || "Unnamed";
}

function getInitials(emp: Pick<AssignmentEmployee, "first_name" | "last_name">) {
  return (
    `${emp.first_name?.[0] ?? ""}${emp.last_name?.[0] ?? ""}`.toUpperCase() ||
    "U"
  );
}

function normalizeStatus(status?: string | null) {
  return String(status ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function isOperationalEmployee(status?: string | null) {
  const normalized = normalizeStatus(status);
  return normalized === "active" || normalized === "on_notice";
}

function formatStatusLabel(status?: string | null) {
  const normalized = normalizeStatus(status);
  if (!normalized) return "Unknown";
  return normalized
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function statusBadgeClass(status?: string | null) {
  const normalized = normalizeStatus(status);
  if (normalized === "active") {
    return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  }
  if (normalized === "on_notice") {
    return "bg-amber-50 text-amber-700 ring-amber-200";
  }
  return "bg-slate-100 text-slate-600 ring-slate-200";
}

const PAGE_SIZE = 25;

function paginate<T>(items: T[], page: number) {
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), totalPages);
  return {
    items: items.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
    page: current,
    totalPages,
    total: items.length,
  };
}

// Mirrors the server check: would assigning these employees under managerId
// create a loop (e.g. A -> B -> A)?
function wouldCreateCycle(
  managerId: string,
  employeeIds: string[],
  employeeById: Map<string, AssignmentEmployee>
) {
  const targets = new Set(employeeIds);
  const seen = new Set<string>();
  let current: string | null | undefined = managerId;

  while (current && !seen.has(current)) {
    if (targets.has(current)) return true;
    seen.add(current);
    current = employeeById.get(current)?.reporting_manager_id;
  }
  return false;
}

function downloadCsv(
  filename: string,
  rows: (string | number | null | undefined)[][]
) {
  const escapeCell = (value: string | number | null | undefined) => {
    let text = String(value ?? "");
    // Prevent spreadsheet formula injection
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };

  const csv = rows.map((row) => row.map(escapeCell).join(",")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function Pagination({
  page,
  totalPages,
  total,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (page: number) => void;
}) {
  if (total <= PAGE_SIZE) return null;

  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-white px-4 py-3 text-xs text-slate-500">
      <span>
        Showing {from}–{to} of {total}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Previous
        </button>
        <span className="font-medium text-slate-600">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

function ConfirmDialog({
  state,
  busy,
  onCancel,
  onConfirm,
}: {
  state: ConfirmState;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h3 id="confirm-title" className="text-lg font-bold text-slate-900">
          {state.title}
        </h3>
        <p className="mt-2 text-sm text-slate-600">{state.message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${
              state.tone === "danger"
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-indigo-600 hover:bg-indigo-700"
            }`}
          >
            {busy ? "Working..." : state.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function EmployeeAvatar({
  employee,
  size = "md",
}: {
  employee: AssignmentEmployee;
  size?: "sm" | "md";
}) {
  const [imgError, setImgError] = useState(false);
  const sizeClass = size === "sm" ? "h-8 w-8 text-[11px]" : "h-10 w-10 text-xs";

  if (canRenderNextImage(employee.profile_photo_url) && !imgError) {
    return (
      <div
        className={`relative shrink-0 overflow-hidden rounded-full border border-slate-200 bg-slate-100 ${sizeClass}`}
      >
        <Image
          src={employee.profile_photo_url!}
          alt={getFullName(employee)}
          fill
          sizes="40px"
          onError={() => setImgError(true)}
          className="object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full bg-indigo-600 font-bold text-white ring-2 ring-indigo-100 ${sizeClass}`}
    >
      {getInitials(employee)}
    </div>
  );
}

export default function ReportingManagerAssignments({
  initialEmployees,
  departments: initialDepartments,
  projects: initialProjects,
  initialHistory,
  initialTransferRequests,
  employeesBasePath = "/dashboard/employees",
}: ReportingManagerAssignmentsProps) {
  const router = useAppRouter();

  const [employees, setEmployees] =
    useState<AssignmentEmployee[]>(initialEmployees);
  const [departments, setDepartments] =
    useState<AssignmentOption[]>(initialDepartments);
  const [projects, setProjects] = useState<AssignmentOption[]>(initialProjects);

  const [activeTab, setActiveTab] = useState<ActiveTab>("assignments");

  // Assignment table filters
  const [searchQuery, setSearchQuery] = useState("");
  const [assignmentFilter, setAssignmentFilter] =
    useState<AssignmentFilter>("all");
  const [managerFilter, setManagerFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [statusScope, setStatusScope] = useState<StatusScope>("active_only");

  // Selection & draft states
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [bulkManagerId, setBulkManagerId] = useState("");
  const [draftManagerByEmployee, setDraftManagerByEmployee] = useState<
    Record<string, string>
  >({});

  // Loading states
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isBulkSubmitting, setIsBulkSubmitting] = useState(false);
  const [busyEmployeeId, setBusyEmployeeId] = useState<string | null>(null);
  const [busyPermissionId, setBusyPermissionId] = useState<string | null>(null);

  // Reporting Managers tab state
  const [managerSearch, setManagerSearch] = useState("");
  const [expandedManagerIds, setExpandedManagerIds] = useState<string[]>([]);

  // Other Employees tab state (notice completed / resigned / inactive / exited)
  const [otherSearch, setOtherSearch] = useState("");
  const [otherStatusFilter, setOtherStatusFilter] = useState("all");
  const [otherManagerFilter, setOtherManagerFilter] = useState("all");

  // History, transfer requests, dialogs, pagination
  const [history, setHistory] = useState<HistoryEntry[]>(initialHistory ?? []);
  const [transferRequests, setTransferRequests] = useState<TransferRequest[]>(
    initialTransferRequests ?? []
  );
  const [historySearch, setHistorySearch] = useState("");
  const [requestFilter, setRequestFilter] = useState<"pending" | "all">(
    "pending"
  );
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);

  // Pagination: each page number is tied to the filters it was chosen under,
  // so it falls back to page 1 automatically whenever a filter changes.
  const assignKey = JSON.stringify([
    searchQuery,
    assignmentFilter,
    managerFilter,
    departmentFilter,
    projectFilter,
    statusScope,
  ]);
  const otherKey = JSON.stringify([
    otherSearch,
    otherStatusFilter,
    otherManagerFilter,
  ]);
  const [assignPageState, setAssignPageState] = useState({ key: "", page: 1 });
  const [otherPageState, setOtherPageState] = useState({ key: "", page: 1 });
  const [historyPageState, setHistoryPageState] = useState({
    key: "",
    page: 1,
  });
  const assignPage =
    assignPageState.key === assignKey ? assignPageState.page : 1;
  const otherPage = otherPageState.key === otherKey ? otherPageState.page : 1;
  const historyPage =
    historyPageState.key === historySearch ? historyPageState.page : 1;
  const setAssignPage = (page: number) =>
    setAssignPageState({ key: assignKey, page });
  const setOtherPage = (page: number) =>
    setOtherPageState({ key: otherKey, page });
  const setHistoryPage = (page: number) =>
    setHistoryPageState({ key: historySearch, page });
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [reassignSource, setReassignSource] =
    useState<AssignmentEmployee | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState("");
  const [isReassigning, setIsReassigning] = useState(false);

  // Load history + transfer requests on mount and whenever the tab changes
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const response = await fetch(
          "/api/reporting-managers/assignments?extras=1",
          { method: "GET", cache: "no-store" }
        );
        const data = await response.json();
        if (!cancelled && response.ok && data.success) {
          setHistory(data.history ?? []);
          setTransferRequests(data.transferRequests ?? []);
        }
      } catch {
        // Non-critical: history and requests simply stay as they were.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  const departmentMap = useMemo(() => {
    const map = new Map<string, string>();
    departments.forEach((d) => map.set(d.id, d.name));
    return map;
  }, [departments]);

  const projectMap = useMemo(() => {
    const map = new Map<string, string>();
    projects.forEach((p) => map.set(p.id, p.name));
    return map;
  }, [projects]);

  const employeeById = useMemo(() => {
    const map = new Map<string, AssignmentEmployee>();
    employees.forEach((emp) => map.set(emp.id, emp));
    return map;
  }, [employees]);

  // Provisioned reporting managers: is_reporting_manager === true and a login account (user_id).
  const reportingManagers = useMemo(() => {
    return employees
      .filter((emp) => emp.is_reporting_manager === true && Boolean(emp.user_id))
      .sort((a, b) => {
        const aOp = isOperationalEmployee(a.status) ? 0 : 1;
        const bOp = isOperationalEmployee(b.status) ? 0 : 1;
        if (aOp !== bOp) return aOp - bOp;
        return getFullName(a).localeCompare(getFullName(b));
      });
  }, [employees]);

  // Only Active / On Notice managers can receive new assignments.
  const assignableManagers = useMemo(
    () => reportingManagers.filter((m) => isOperationalEmployee(m.status)),
    [reportingManagers]
  );

  // Direct reports grouped by manager ID, split into
  // team (Active / On Notice) and other employees (inactive / exited / etc.)
  const { activeReportsByManager, otherReportsByManager } = useMemo(() => {
    const active = new Map<string, AssignmentEmployee[]>();
    const other = new Map<string, AssignmentEmployee[]>();

    employees.forEach((emp) => {
      if (!emp.reporting_manager_id) return;
      const target = isOperationalEmployee(emp.status) ? active : other;
      const list = target.get(emp.reporting_manager_id) ?? [];
      list.push(emp);
      target.set(emp.reporting_manager_id, list);
    });

    return { activeReportsByManager: active, otherReportsByManager: other };
  }, [employees]);

  // KPI metrics (focused on operational workforce)
  const kpis = useMemo(() => {
    const operational = employees.filter((emp) =>
      isOperationalEmployee(emp.status)
    );
    const assigned = operational.filter((emp) => Boolean(emp.reporting_manager_id));
    const unassigned = operational.filter((emp) => !emp.reporting_manager_id);

    return {
      totalOperational: operational.length,
      assignedCount: assigned.length,
      unassignedCount: unassigned.length,
      activeManagersCount: assignableManagers.length,
    };
  }, [employees, assignableManagers]);

  // Filtered employees for Assignment table
  const filteredEmployees = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return employees.filter((emp) => {
      if (statusScope === "active_only" && !isOperationalEmployee(emp.status)) {
        return false;
      }

      if (assignmentFilter === "assigned" && !emp.reporting_manager_id) {
        return false;
      }
      if (assignmentFilter === "unassigned" && emp.reporting_manager_id) {
        return false;
      }

      if (
        managerFilter !== "all" &&
        emp.reporting_manager_id !== managerFilter
      ) {
        return false;
      }

      if (
        departmentFilter !== "all" &&
        emp.department_id !== departmentFilter
      ) {
        return false;
      }

      if (projectFilter === "bench" && emp.project_id !== null) {
        return false;
      }
      if (
        projectFilter !== "all" &&
        projectFilter !== "bench" &&
        emp.project_id !== projectFilter
      ) {
        return false;
      }

      if (query) {
        const fullName = getFullName(emp).toLowerCase();
        const empCode = (emp.employee_id ?? "").toLowerCase();
        const email = (emp.email ?? "").toLowerCase();
        const designation = (emp.designation ?? "").toLowerCase();
        const deptName = emp.department_id
          ? (departmentMap.get(emp.department_id) ?? "").toLowerCase()
          : "";

        if (
          !fullName.includes(query) &&
          !empCode.includes(query) &&
          !email.includes(query) &&
          !designation.includes(query) &&
          !deptName.includes(query)
        ) {
          return false;
        }
      }

      return true;
    });
  }, [
    employees,
    statusScope,
    assignmentFilter,
    managerFilter,
    departmentFilter,
    projectFilter,
    searchQuery,
    departmentMap,
  ]);

  const eligibleVisibleEmployees = filteredEmployees.filter((emp) =>
    isOperationalEmployee(emp.status)
  );

  const allVisibleSelected =
    eligibleVisibleEmployees.length > 0 &&
    eligibleVisibleEmployees.every((emp) =>
      selectedEmployeeIds.includes(emp.id)
    );
  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    assignmentFilter !== "all" ||
    managerFilter !== "all" ||
    departmentFilter !== "all" ||
    projectFilter !== "all" ||
    statusScope !== "active_only";

  const resetFilters = () => {
    setSearchQuery("");
    setAssignmentFilter("all");
    setManagerFilter("all");
    setDepartmentFilter("all");
    setProjectFilter("all");
    setStatusScope("active_only");
  };

  async function refreshData(showToast = false) {
    setIsRefreshing(true);
    try {
      const response = await fetch("/api/reporting-managers/assignments", {
        method: "GET",
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to refresh assignment data.");
      }

      setEmployees(data.employees ?? []);
      setDepartments(data.departments ?? []);
      setProjects(data.projects ?? []);
      setHistory(data.history ?? []);
      setTransferRequests(data.transferRequests ?? []);
      if (showToast) {
        toast.success("Assignment data refreshed.");
      }
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to refresh data."
      );
    } finally {
      setIsRefreshing(false);
    }
  }

  function toggleSelectAllVisible() {
    const eligibleVisibleIds = filteredEmployees
      .filter((emp) => isOperationalEmployee(emp.status))
      .map((emp) => emp.id);

    const allEligibleSelected =
      eligibleVisibleIds.length > 0 &&
      eligibleVisibleIds.every((id) => selectedEmployeeIds.includes(id));

    if (allEligibleSelected) {
      const visibleSet = new Set(eligibleVisibleIds);
      setSelectedEmployeeIds((prev) =>
        prev.filter((id) => !visibleSet.has(id))
      );
    } else {
      setSelectedEmployeeIds((prev) =>
        Array.from(new Set([...prev, ...eligibleVisibleIds]))
      );
    }
  }

  function toggleSelectEmployee(id: string) {
    const employee = employeeById.get(id);

    if (!employee || !isOperationalEmployee(employee.status)) {
      return;
    }

    setSelectedEmployeeIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleAssignSingle(employee: AssignmentEmployee) {
    if (!isOperationalEmployee(employee.status)) {
      toast.error("Only Active and On Notice employees can be assigned.");
      return;
    }
    const selectedManagerId =
      draftManagerByEmployee[employee.id] ??
      employee.reporting_manager_id ??
      "";

    if (!selectedManagerId) {
      toast.error("Please select a Reporting Manager first.");
      return;
    }

    if (selectedManagerId === employee.id) {
      toast.error("An employee cannot be their own Reporting Manager.");
      return;
    }

    const selectedManager = employeeById.get(selectedManagerId);
    if (!selectedManager || !isOperationalEmployee(selectedManager.status)) {
      toast.error("Only Active or On Notice managers can receive assignments.");
      return;
    }

    if (wouldCreateCycle(selectedManagerId, [employee.id], employeeById)) {
      toast.error(
        "This would create a circular reporting chain (the manager already reports to this employee)."
      );
      return;
    }

    setBusyEmployeeId(employee.id);
    try {
      const response = await fetch("/api/reporting-managers/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId: employee.id,
          managerEmployeeId: selectedManagerId,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to assign Reporting Manager.");
      }

      setEmployees((prev) =>
        prev.map((item) =>
          item.id === employee.id
            ? { ...item, reporting_manager_id: selectedManagerId }
            : item
        )
      );

      setDraftManagerByEmployee((prev) => {
        const next = { ...prev };
        delete next[employee.id];
        return next;
      });

      toast.success(
        `${getFullName(employee)} assigned to ${getFullName(selectedManager)}.`
      );
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to assign Reporting Manager."
      );
    } finally {
      setBusyEmployeeId(null);
    }
  }

  async function handleUnassignSingle(employee: AssignmentEmployee) {
    if (!isOperationalEmployee(employee.status)) {
      toast.error("Only Active and On Notice employees can be unassigned.");
      return;
    }
    if (!employee.reporting_manager_id) return;

    setBusyEmployeeId(employee.id);
    try {
      const response = await fetch("/api/reporting-managers/assignments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeId: employee.id }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to unassign Reporting Manager.");
      }

      setEmployees((prev) =>
        prev.map((item) =>
          item.id === employee.id
            ? { ...item, reporting_manager_id: null }
            : item
        )
      );

      setDraftManagerByEmployee((prev) => {
        const next = { ...prev };
        delete next[employee.id];
        return next;
      });

      toast.success(`Reporting Manager removed for ${getFullName(employee)}.`);
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to unassign Reporting Manager."
      );
    } finally {
      setBusyEmployeeId(null);
    }
  }

  async function handleBulkAssign() {
    const selectedEmployees = selectedEmployeeIds
      .map((id) => employeeById.get(id))
      .filter((emp): emp is AssignmentEmployee => Boolean(emp));

    if (
      selectedEmployees.length !== selectedEmployeeIds.length ||
      selectedEmployees.some((emp) => !isOperationalEmployee(emp.status))
    ) {
      toast.error("Only Active and On Notice employees can be assigned.");
      return;
    }
    if (selectedEmployeeIds.length === 0) {
      toast.error("Select at least one employee.");
      return;
    }

    if (!bulkManagerId) {
      toast.error("Select a Reporting Manager to assign.");
      return;
    }

    const bulkManager = employeeById.get(bulkManagerId);
    if (!bulkManager || !isOperationalEmployee(bulkManager.status)) {
      toast.error("Only Active or On Notice managers can receive assignments.");
      return;
    }

    if (wouldCreateCycle(bulkManagerId, selectedEmployeeIds, employeeById)) {
      toast.error(
        "This would create a circular reporting chain. The selected manager reports to one of the selected employees."
      );
      return;
    }

    if (selectedEmployeeIds.includes(bulkManagerId)) {
      toast.error(
        "The selected Reporting Manager is also checked in the employee list. Uncheck them before assigning."
      );
      return;
    }

    setIsBulkSubmitting(true);
    try {
      const response = await fetch("/api/reporting-managers/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeIds: selectedEmployeeIds,
          managerEmployeeId: bulkManagerId,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Bulk assignment failed.");
      }

      const selectedSet = new Set(selectedEmployeeIds);
      setEmployees((prev) =>
        prev.map((emp) =>
          selectedSet.has(emp.id)
            ? { ...emp, reporting_manager_id: bulkManagerId }
            : emp
        )
      );
      setDraftManagerByEmployee((prev) => {
        const next = { ...prev };
        selectedEmployeeIds.forEach((id) => delete next[id]);
        return next;
      });
      setSelectedEmployeeIds([]);
      setBulkManagerId("");

      toast.success(
        data.message || "Selected employees assigned successfully."
      );
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Bulk assignment failed."
      );
    } finally {
      setIsBulkSubmitting(false);
    }
  }

  async function handleBulkUnassign() {
    const selectedEmployees = selectedEmployeeIds
      .map((id) => employeeById.get(id))
      .filter((emp): emp is AssignmentEmployee => Boolean(emp));

    if (
      selectedEmployees.length !== selectedEmployeeIds.length ||
      selectedEmployees.some((emp) => !isOperationalEmployee(emp.status))
    ) {
      toast.error("Only Active and On Notice employees can be unassigned.");
      return;
    }
    if (selectedEmployeeIds.length === 0) {
      toast.error("Select at least one employee.");
      return;
    }

    setIsBulkSubmitting(true);
    try {
      const response = await fetch("/api/reporting-managers/assignments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeIds: selectedEmployeeIds }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Bulk unassign failed.");
      }

      const selectedSet = new Set(selectedEmployeeIds);
      setEmployees((prev) =>
        prev.map((emp) =>
          selectedSet.has(emp.id)
            ? { ...emp, reporting_manager_id: null }
            : emp
        )
      );
      setSelectedEmployeeIds([]);

      toast.success(
        data.message || "Selected employees unassigned successfully."
      );
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Bulk unassign failed."
      );
    } finally {
      setIsBulkSubmitting(false);
    }
  }

  async function handleToggleManagerPermission(employee: AssignmentEmployee) {
    const nextValue = !(employee.is_reporting_manager === true);

    if (nextValue && !employee.user_id) {
      toast.error(
        "This employee does not have an active portal user account yet."
      );
      return;
    }

    setBusyPermissionId(employee.id);
    try {
      const response = await fetch("/api/reporting-managers/permission", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId: employee.id,
          isReportingManager: nextValue,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          data.error || "Failed to update Reporting Manager permission."
        );
      }

      setEmployees((prev) =>
        prev.map((item) =>
          item.id === employee.id
            ? { ...item, is_reporting_manager: nextValue }
            : item
        )
      );

      toast.success(
        data.message ||
          (nextValue
            ? `${getFullName(employee)} provisioned as Reporting Manager.`
            : `Reporting Manager access revoked for ${getFullName(employee)}.`)
      );
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to update manager permission."
      );
    } finally {
      setBusyPermissionId(null);
    }
  }

  function askConfirm(state: ConfirmState) {
    setConfirmState(state);
  }

  async function runConfirm() {
    if (!confirmState) return;
    setIsConfirming(true);
    try {
      await confirmState.onConfirm();
    } finally {
      setIsConfirming(false);
      setConfirmState(null);
    }
  }

  function requestUnassignSingle(employee: AssignmentEmployee) {
    const manager = employee.reporting_manager_id
      ? employeeById.get(employee.reporting_manager_id)
      : undefined;
    askConfirm({
      title: "Unassign reporting manager?",
      message: `${getFullName(employee)} will no longer report to ${
        manager ? getFullName(manager) : "their manager"
      }. Both of them will be notified.`,
      confirmLabel: "Unassign",
      tone: "danger",
      onConfirm: () => handleUnassignSingle(employee),
    });
  }

  function requestBulkUnassign() {
    askConfirm({
      title: "Unassign selected employees?",
      message: `${selectedEmployeeIds.length} ${
        selectedEmployeeIds.length === 1 ? "employee" : "employees"
      } will be removed from their reporting managers.`,
      confirmLabel: "Unassign",
      tone: "danger",
      onConfirm: () => handleBulkUnassign(),
    });
  }

  function requestBulkAssign() {
    const manager = employeeById.get(bulkManagerId);
    askConfirm({
      title: "Assign selected employees?",
      message: `${selectedEmployeeIds.length} ${
        selectedEmployeeIds.length === 1 ? "employee" : "employees"
      } will be assigned to ${
        manager ? getFullName(manager) : "the selected manager"
      }. Anyone who already has a manager will be moved.`,
      confirmLabel: "Assign",
      onConfirm: () => handleBulkAssign(),
    });
  }

  function openReassignTeam(manager: AssignmentEmployee) {
    setReassignSource(manager);
    setReassignTargetId("");
  }

  async function handleReassignTeam() {
    if (!reassignSource) return;

    const team = activeReportsByManager.get(reassignSource.id) ?? [];
    if (team.length === 0) {
      toast.error("This manager has no active team members to move.");
      return;
    }

    const target = employeeById.get(reassignTargetId);
    if (!target || !isOperationalEmployee(target.status)) {
      toast.error("Select an Active or On Notice Reporting Manager.");
      return;
    }

    const teamIds = team.map((member) => member.id);
    if (teamIds.includes(target.id)) {
      toast.error("The new manager cannot be one of the employees being moved.");
      return;
    }
    if (wouldCreateCycle(target.id, teamIds, employeeById)) {
      toast.error("This would create a circular reporting chain.");
      return;
    }

    setIsReassigning(true);
    try {
      const response = await fetch("/api/reporting-managers/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeIds: teamIds,
          managerEmployeeId: target.id,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to reassign the team.");
      }

      const movedSet = new Set(teamIds);
      setEmployees((prev) =>
        prev.map((emp) =>
          movedSet.has(emp.id) ? { ...emp, reporting_manager_id: target.id } : emp
        )
      );
      toast.success(
        `${team.length} ${team.length === 1 ? "employee" : "employees"} moved from ${getFullName(
          reassignSource
        )} to ${getFullName(target)}.`
      );
      setReassignSource(null);
      setReassignTargetId("");
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to reassign the team."
      );
    } finally {
      setIsReassigning(false);
    }
  }

  async function handleDecideRequest(
    transfer: TransferRequest,
    decision: "approve" | "reject"
  ) {
    setBusyRequestId(transfer.id);
    try {
      const response = await fetch("/api/reporting-managers/transfer-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: transfer.id, decision }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to update the request.");
      }
      toast.success(data.message || "Request updated.");
      await refreshData(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update the request."
      );
    } finally {
      setBusyRequestId(null);
    }
  }

  function requestDecision(
    transfer: TransferRequest,
    decision: "approve" | "reject"
  ) {
    const employee = employeeById.get(transfer.employee_id);
    const target = employeeById.get(transfer.to_manager_id);
    const approve = decision === "approve";
    askConfirm({
      title: approve ? "Approve transfer?" : "Reject transfer request?",
      message: approve
        ? `${employee ? getFullName(employee) : "The employee"} will move to ${
            target ? getFullName(target) : "the requesting manager"
          }. The previous manager and the employee will be notified.`
        : "The requesting manager will be notified that the request was rejected.",
      confirmLabel: approve ? "Approve" : "Reject",
      tone: approve ? "primary" : "danger",
      onConfirm: () => handleDecideRequest(transfer, decision),
    });
  }

  function exportAssignmentsCsv() {
    downloadCsv("reporting-manager-assignments.csv", [
      [
        "Employee ID",
        "Name",
        "Email",
        "Designation",
        "Status",
        "Department",
        "Project",
        "Reporting Manager",
        "Manager Employee ID",
      ],
      ...filteredEmployees.map((emp) => {
        const mgr = emp.reporting_manager_id
          ? employeeById.get(emp.reporting_manager_id)
          : undefined;
        return [
          emp.employee_id,
          getFullName(emp),
          emp.email,
          emp.designation,
          formatStatusLabel(emp.status),
          emp.department_id ? departmentMap.get(emp.department_id) : "",
          emp.project_id ? projectMap.get(emp.project_id) : "Bench",
          mgr ? getFullName(mgr) : "Unassigned",
          mgr?.employee_id ?? "",
        ];
      }),
    ]);
  }

  function exportOthersCsv() {
    downloadCsv("other-employees.csv", [
      [
        "Employee ID",
        "Name",
        "Email",
        "Designation",
        "Status",
        "Department",
        "Project",
        "Reporting Manager",
      ],
      ...filteredOthers.map((emp) => {
        const mgr = emp.reporting_manager_id
          ? employeeById.get(emp.reporting_manager_id)
          : undefined;
        return [
          emp.employee_id,
          getFullName(emp),
          emp.email,
          emp.designation,
          formatStatusLabel(emp.status),
          emp.department_id ? departmentMap.get(emp.department_id) : "",
          emp.project_id ? projectMap.get(emp.project_id) : "Bench",
          mgr ? getFullName(mgr) : "",
        ];
      }),
    ]);
  }

  function exportHistoryCsv() {
    downloadCsv("reporting-manager-history.csv", [
      ["Date", "Employee ID", "Employee", "Action", "From", "To", "Changed By"],
      ...filteredHistory.map((entry) => {
        const emp = employeeById.get(entry.employee_id);
        const from = entry.previous_manager_id
          ? employeeById.get(entry.previous_manager_id)
          : undefined;
        const to = entry.new_manager_id
          ? employeeById.get(entry.new_manager_id)
          : undefined;
        return [
          new Date(entry.created_at).toLocaleString(),
          emp?.employee_id ?? "",
          emp ? getFullName(emp) : "Unknown",
          formatStatusLabel(entry.action),
          from ? getFullName(from) : "",
          to ? getFullName(to) : "",
          getActorName(entry.changed_by),
        ];
      }),
    ]);
  }

  const toggleExpandManager = (managerId: string) => {
    setExpandedManagerIds((prev) =>
      prev.includes(managerId)
        ? prev.filter((id) => id !== managerId)
        : [...prev, managerId]
    );
  };

  // Everyone who is NOT Active / On Notice (notice completed, resigned, inactive, exited...)
  const otherEmployees = useMemo(
    () => employees.filter((emp) => !isOperationalEmployee(emp.status)),
    [employees]
  );

  // Status options are built from the real data so any status value is supported
  const otherStatusOptions = useMemo(() => {
    const set = new Set<string>();
    otherEmployees.forEach((emp) => set.add(normalizeStatus(emp.status) || "unknown"));
    return Array.from(set).sort();
  }, [otherEmployees]);

  const filteredOthers = (() => {
    const q = otherSearch.trim().toLowerCase();

    return otherEmployees.filter((emp) => {
      const status = normalizeStatus(emp.status) || "unknown";
      if (otherStatusFilter !== "all" && status !== otherStatusFilter) {
        return false;
      }

      if (otherManagerFilter === "none" && emp.reporting_manager_id) {
        return false;
      }
      if (
        otherManagerFilter !== "all" &&
        otherManagerFilter !== "none" &&
        emp.reporting_manager_id !== otherManagerFilter
      ) {
        return false;
      }

      if (q) {
        const deptName = emp.department_id
          ? (departmentMap.get(emp.department_id) ?? "").toLowerCase()
          : "";
        return (
          getFullName(emp).toLowerCase().includes(q) ||
          (emp.employee_id ?? "").toLowerCase().includes(q) ||
          (emp.email ?? "").toLowerCase().includes(q) ||
          (emp.designation ?? "").toLowerCase().includes(q) ||
          deptName.includes(q)
        );
      }

      return true;
    });
  })();

  const hasOtherFilters =
    otherSearch.trim() !== "" ||
    otherStatusFilter !== "all" ||
    otherManagerFilter !== "all";

  const resetOtherFilters = () => {
    setOtherSearch("");
    setOtherStatusFilter("all");
    setOtherManagerFilter("all");
  };

  // Map auth user id -> employee name (for "changed by" / "requested by")
  const userNameById = useMemo(() => {
    const map = new Map<string, string>();
    employees.forEach((emp) => {
      if (emp.user_id) map.set(emp.user_id, getFullName(emp));
    });
    return map;
  }, [employees]);

  function getActorName(userId: string | null | undefined) {
    if (!userId) return "System";
    return userNameById.get(userId) ?? "HR / CEO";
  }

  const pendingRequests = useMemo(
    () => transferRequests.filter((item) => item.status === "pending"),
    [transferRequests]
  );

  const visibleRequests =
    requestFilter === "pending" ? pendingRequests : transferRequests;

  const filteredHistory = (() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return history;

    return history.filter((entry) => {
      const emp = employeeById.get(entry.employee_id);
      const from = entry.previous_manager_id
        ? employeeById.get(entry.previous_manager_id)
        : undefined;
      const to = entry.new_manager_id
        ? employeeById.get(entry.new_manager_id)
        : undefined;

      return [
        emp ? getFullName(emp) : "",
        emp?.employee_id ?? "",
        from ? getFullName(from) : "",
        to ? getFullName(to) : "",
        entry.action,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  })();

  const pagedAssign = paginate(filteredEmployees, assignPage);
  const pagedOthers = paginate(filteredOthers, otherPage);
  const pagedHistory = paginate(filteredHistory, historyPage);

  // Filtered employees for the Manager Provisioning directory
  const filteredForPermission = useMemo(() => {
    const q = managerSearch.trim().toLowerCase();
    return employees
      .filter((emp) => isOperationalEmployee(emp.status))
      .filter((emp) => {
        if (!q) return true;
        return (
          getFullName(emp).toLowerCase().includes(q) ||
          (emp.employee_id ?? "").toLowerCase().includes(q) ||
          (emp.designation ?? "").toLowerCase().includes(q) ||
          (emp.email ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aMgr = a.is_reporting_manager ? 0 : 1;
        const bMgr = b.is_reporting_manager ? 0 : 1;
        if (aMgr !== bMgr) return aMgr - bMgr;
        return getFullName(a).localeCompare(getFullName(b));
      });
  }, [employees, managerSearch]);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Link
              href={employeesBasePath}
              className="transition hover:text-indigo-600"
            >
              Employees
            </Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="text-slate-700">Reporting Managers</span>
          </div>

          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Assign Reporting Manager
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Assign employees to reporting managers individually or in bulk, and
            manage reporting manager permissions.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void refreshData(true)}
            disabled={isRefreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
            />
            Refresh
          </button>

          <Link
            href={employeesBasePath}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
          >
            <Users className="h-4 w-4" />
            Employee Directory
          </Link>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setActiveTab("assignments");
            setAssignmentFilter("assigned");
          }}
          className="rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-emerald-300 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Assigned
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold text-emerald-700">
            {kpis.assignedCount}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Active &amp; on-notice with a manager
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("assignments");
            setAssignmentFilter("unassigned");
          }}
          className="rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-amber-300 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Unassigned
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-100 bg-amber-50 text-amber-600">
              <AlertCircle className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold text-amber-700">
            {kpis.unassignedCount}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Click to view unassigned staff
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("managers")}
          className="rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-violet-300 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Reporting Managers
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-100 bg-violet-50 text-violet-600">
              <ShieldCheck className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold text-violet-700">
            {kpis.activeManagersCount}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Active provisioned managers
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            resetOtherFilters();
            setActiveTab("others");
          }}
          className="rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-slate-400 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Other Employees
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-600">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold text-slate-700">
            {otherEmployees.length}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Notice completed, resigned &amp; exited
          </p>
        </button>
      </div>

      {/* Warning banner if no assignable reporting managers exist */}
      {assignableManagers.length === 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="text-sm font-semibold text-amber-900">
                No active Reporting Managers provisioned yet
              </p>
              <p className="text-xs text-amber-700">
                Provision at least one Active or On Notice employee with a
                portal account as a Reporting Manager before assigning team
                members.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab("managers")}
            className="shrink-0 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Provision Managers
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("assignments")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
            activeTab === "assignments"
              ? "bg-indigo-600 text-white shadow-sm"
              : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
          }`}
        >
          <UserPlus className="h-4 w-4" />
          Assign Employees
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("managers")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
            activeTab === "managers"
              ? "bg-indigo-600 text-white shadow-sm"
              : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          Reporting Managers ({reportingManagers.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("others")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
            activeTab === "others"
              ? "bg-indigo-600 text-white shadow-sm"
              : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
          }`}
        >
          <Users className="h-4 w-4" />
          Other Employees ({otherEmployees.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("requests")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
            activeTab === "requests"
              ? "bg-indigo-600 text-white shadow-sm"
              : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
          }`}
        >
          <ArrowRightLeft className="h-4 w-4" />
          Transfer Requests
          {pendingRequests.length > 0 && (
            <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">
              {pendingRequests.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("history")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
            activeTab === "history"
              ? "bg-indigo-600 text-white shadow-sm"
              : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
          }`}
        >
          <HistoryIcon className="h-4 w-4" />
          History
        </button>
      </div>

      {/* TAB 1: ASSIGN EMPLOYEES */}
      {activeTab === "assignments" && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
              {/* Search */}
              <div className="relative lg:col-span-2">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by name, ID, email, designation..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-9 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {/* Assignment Status */}
              <select
                value={assignmentFilter}
                onChange={(e) =>
                  setAssignmentFilter(e.target.value as AssignmentFilter)
                }
                aria-label="Filter by assignment status"
                className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm font-medium text-slate-700 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100"
              >
                <option value="all">All Assignments</option>
                <option value="unassigned">Unassigned Only</option>
                <option value="assigned">Assigned Only</option>
              </select>

              {/* Reporting Manager Filter (includes inactive managers for history lookup) */}
              <select
                value={managerFilter}
                onChange={(e) => setManagerFilter(e.target.value)}
                aria-label="Filter by reporting manager"
                className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm font-medium text-slate-700 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100"
              >
                <option value="all">All Reporting Managers</option>
                {reportingManagers.map((manager) => (
                  <option key={manager.id} value={manager.id}>
                    {getFullName(manager)} ({manager.employee_id})
                    {!isOperationalEmployee(manager.status)
                      ? ` – ${formatStatusLabel(manager.status)}`
                      : ""}
                  </option>
                ))}
              </select>

              {/* Department Filter */}
              <select
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
                aria-label="Filter by department"
                className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm font-medium text-slate-700 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100"
              >
                <option value="all">All Departments</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </select>

              {/* Project Filter */}
              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                aria-label="Filter by project"
                className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm font-medium text-slate-700 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100"
              >
                <option value="all">All Projects</option>
                <option value="bench">Bench / No Project</option>
                {projects.map((proj) => (
                  <option key={proj.id} value={proj.id}>
                    {proj.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span>
                  Showing{" "}
                  <strong className="font-semibold text-slate-800">
                    {filteredEmployees.length}
                  </strong>{" "}
                  employees
                </span>

                <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-600">
                  <input
                    type="checkbox"
                    checked={statusScope === "all"}
                    onChange={(e) =>
                      setStatusScope(e.target.checked ? "all" : "active_only")
                    }
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Include inactive / exited employees
                </label>

                <button
                  type="button"
                  onClick={exportAssignmentsCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-indigo-600"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset filters
                </button>
              )}
            </div>
          </div>

          {/* Bulk Action Toolbar */}
          {selectedEmployeeIds.length > 0 && (
            <div className="flex flex-col gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/90 p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-7 items-center rounded-full bg-indigo-600 px-3 text-xs font-bold text-white">
                  {selectedEmployeeIds.length} selected
                </span>
                <p className="text-sm font-medium text-indigo-950">
                  Bulk assign or unassign a Reporting Manager
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedEmployeeIds([])}
                  className="text-xs font-semibold text-indigo-700 underline hover:text-indigo-900"
                >
                  Clear
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={bulkManagerId}
                  onChange={(e) => setBulkManagerId(e.target.value)}
                  disabled={isBulkSubmitting}
                  className="min-w-[240px] rounded-xl border border-indigo-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
                >
                  <option value="">Select Reporting Manager...</option>
                  {assignableManagers.map((manager) => (
                    <option key={manager.id} value={manager.id}>
                      {getFullName(manager)} ({manager.employee_id})
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={requestBulkAssign}
                  disabled={isBulkSubmitting || !bulkManagerId}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <UserCheck className="h-4 w-4" />
                  {isBulkSubmitting ? "Saving..." : "Assign Selected"}
                </button>

                <button
                  type="button"
                  onClick={requestBulkUnassign}
                  disabled={isBulkSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-sm font-semibold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <UserMinus className="h-4 w-4" />
                  Unassign Selected
                </button>
              </div>
            </div>
          )}

          {/* Employees Assignment Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="w-12 px-4 py-3.5 text-left">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        aria-label="Select all visible employees"
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                    </th>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Employee
                    </th>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Department &amp; Project
                    </th>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Current Reporting Manager
                    </th>
                    <th className="min-w-[320px] px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Assign / Change Manager
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredEmployees.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-6 py-12 text-center text-sm text-slate-500"
                      >
                        No employees match your current filters.
                      </td>
                    </tr>
                  ) : (
                    pagedAssign.items.map((emp) => {
                      const isSelected = selectedEmployeeIds.includes(emp.id);
                      const isBusy = busyEmployeeId === emp.id;
                      const currentManager = emp.reporting_manager_id
                        ? employeeById.get(emp.reporting_manager_id)
                        : undefined;
                      const draftValue =
                        draftManagerByEmployee[emp.id] ??
                        emp.reporting_manager_id ??
                        "";
                      const hasPendingChange =
                        Boolean(draftValue) &&
                        draftValue !== (emp.reporting_manager_id ?? "");
                      const deptName = emp.department_id
                        ? departmentMap.get(emp.department_id)
                        : null;
                      const projName = emp.project_id
                        ? projectMap.get(emp.project_id)
                        : null;

                      return (
                        <tr
                          key={emp.id}
                          className={`transition hover:bg-slate-50/70 ${
                            isSelected ? "bg-indigo-50/40" : ""
                          }`}
                        >
                          <td className="px-4 py-3.5">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              disabled={!isOperationalEmployee(emp.status)}
                              onChange={() => toggleSelectEmployee(emp.id)}
                              aria-label={`Select ${getFullName(emp)}`}
                              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                          </td>

                          {/* Employee Info */}
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-3">
                              <EmployeeAvatar employee={emp} />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Link
                                    href={`${employeesBasePath}/${emp.id}`}
                                    className="truncate text-sm font-semibold text-slate-900 hover:text-indigo-600 hover:underline"
                                  >
                                    {getFullName(emp)}
                                  </Link>

                                  {emp.is_reporting_manager && (
                                    <span className="inline-flex items-center rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700 ring-1 ring-inset ring-violet-200">
                                      Manager
                                    </span>
                                  )}

                                  {normalizeStatus(emp.status) !== "active" && (
                                    <span
                                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusBadgeClass(
                                        emp.status
                                      )}`}
                                    >
                                      {formatStatusLabel(emp.status)}
                                    </span>
                                  )}
                                </div>

                                <p className="text-xs text-slate-500">
                                  {emp.employee_id}
                                  {emp.designation ? ` · ${emp.designation}` : ""}
                                </p>
                              </div>
                            </div>
                          </td>

                          {/* Department & Project */}
                          <td className="px-4 py-3.5">
                            <p className="text-sm font-medium text-slate-800">
                              {deptName || "No Department"}
                            </p>
                            <p className="text-xs text-slate-500">
                              {projName || "Bench / Unassigned"}
                            </p>
                          </td>

                          {/* Current Reporting Manager */}
                          <td className="px-4 py-3.5">
                            {currentManager ? (
                              <div>
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                                  <UserCheck className="h-3.5 w-3.5" />
                                  {getFullName(currentManager)}
                                </span>
                                <p className="mt-1 text-[11px] text-slate-400">
                                  {currentManager.employee_id}
                                  {currentManager.designation
                                    ? ` · ${currentManager.designation}`
                                    : ""}
                                </p>
                                {!isOperationalEmployee(currentManager.status) && (
                                  <p className="mt-0.5 text-[11px] font-medium text-rose-600">
                                    Manager is{" "}
                                    {formatStatusLabel(currentManager.status)} –
                                    reassign
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div>
                                <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-200">
                                  Unassigned
                                </span>
                                {emp.reporting_manager && (
                                  <p className="mt-1 text-[11px] text-slate-400">
                                    Legacy text: {emp.reporting_manager}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Inline Assignment Controls */}
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2">
                              <select
                                value={draftValue}
                                disabled={
                                  isBusy ||
                                  !isOperationalEmployee(emp.status) ||
                                  assignableManagers.length === 0
                                }
                                onChange={(e) =>
                                  setDraftManagerByEmployee((prev) => ({
                                    ...prev,
                                    [emp.id]: e.target.value,
                                  }))
                                }
                                aria-label={`Select reporting manager for ${getFullName(emp)}`}
                                className="w-full min-w-[200px] rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100 disabled:opacity-50"
                              >
                                <option value="">
                                  Select Reporting Manager
                                </option>
                                {assignableManagers
                                  .filter((m) => m.id !== emp.id)
                                  .map((manager) => (
                                    <option key={manager.id} value={manager.id}>
                                      {getFullName(manager)} ({manager.employee_id})
                                    </option>
                                  ))}
                              </select>

                              <button
                                type="button"
                                onClick={() => void handleAssignSingle(emp)}
                                disabled={
                                  isBusy ||
                                  !isOperationalEmployee(emp.status) ||
                                  !hasPendingChange
                                }
                                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                              >
                                <Check className="h-3.5 w-3.5" />
                                {isBusy
                                  ? "Saving..."
                                  : emp.reporting_manager_id
                                    ? "Update"
                                    : "Assign"}
                              </button>

                              {emp.reporting_manager_id && (
                                <button
                                  type="button"
                                  onClick={() => requestUnassignSingle(emp)}
                                  disabled={isBusy || !isOperationalEmployee(emp.status)}
                                  title="Unassign Reporting Manager"
                                  aria-label={`Unassign reporting manager from ${getFullName(emp)}`}
                                  className="inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                                >
                                  <UserMinus className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              page={pagedAssign.page}
              totalPages={pagedAssign.totalPages}
              total={pagedAssign.total}
              onPageChange={setAssignPage}
            />
          </div>
        </div>
      )}

      {/* TAB 4: TRANSFER REQUESTS */}
      {activeTab === "requests" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Transfer Requests
              </h2>
              <p className="text-xs text-slate-500">
                Managers ask to take an employee who already reports to someone
                else. Approving moves the employee immediately.
              </p>
            </div>

            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setRequestFilter("pending")}
                className={`rounded-lg px-3 py-1.5 transition ${
                  requestFilter === "pending"
                    ? "bg-white text-indigo-700 shadow-sm"
                    : "text-slate-500"
                }`}
              >
                Pending ({pendingRequests.length})
              </button>
              <button
                type="button"
                onClick={() => setRequestFilter("all")}
                className={`rounded-lg px-3 py-1.5 transition ${
                  requestFilter === "all"
                    ? "bg-white text-indigo-700 shadow-sm"
                    : "text-slate-500"
                }`}
              >
                All ({transferRequests.length})
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Employee
                    </th>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      From → To
                    </th>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Requested
                    </th>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Status
                    </th>
                    <th className="px-4 py-3.5 text-right text-xs font-bold uppercase tracking-wider text-slate-600">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {visibleRequests.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-6 py-12 text-center text-sm text-slate-500"
                      >
                        {requestFilter === "pending"
                          ? "No pending transfer requests."
                          : "No transfer requests yet."}
                      </td>
                    </tr>
                  ) : (
                    visibleRequests.map((transfer) => {
                      const emp = employeeById.get(transfer.employee_id);
                      const from = transfer.from_manager_id
                        ? employeeById.get(transfer.from_manager_id)
                        : undefined;
                      const to = employeeById.get(transfer.to_manager_id);
                      const isPending = transfer.status === "pending";
                      const isBusy = busyRequestId === transfer.id;

                      return (
                        <tr key={transfer.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3.5">
                            <p className="text-sm font-semibold text-slate-900">
                              {emp ? getFullName(emp) : "Unknown employee"}
                            </p>
                            <p className="text-xs text-slate-500">
                              {emp?.employee_id}
                              {emp?.designation ? ` · ${emp.designation}` : ""}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-sm text-slate-700">
                            <span>{from ? getFullName(from) : "No manager"}</span>
                            <span className="mx-2 text-slate-400">→</span>
                            <span className="font-semibold">
                              {to ? getFullName(to) : "Unknown manager"}
                            </span>
                            {transfer.reason && (
                              <p className="mt-0.5 text-[11px] text-slate-400">
                                Reason: {transfer.reason}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-500">
                            <p>{new Date(transfer.created_at).toLocaleString()}</p>
                            <p>by {getActorName(transfer.requested_by)}</p>
                          </td>
                          <td className="px-4 py-3.5">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${
                                transfer.status === "approved"
                                  ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                                  : transfer.status === "rejected"
                                    ? "bg-rose-50 text-rose-700 ring-rose-200"
                                    : "bg-amber-50 text-amber-700 ring-amber-200"
                              }`}
                            >
                              {formatStatusLabel(transfer.status)}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            {isPending ? (
                              <div className="inline-flex gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => requestDecision(transfer, "approve")}
                                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => requestDecision(transfer, "reject")}
                                  className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                                >
                                  Reject
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">
                                {transfer.reviewed_at
                                  ? new Date(transfer.reviewed_at).toLocaleDateString()
                                  : ""}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: HISTORY */}
      {activeTab === "history" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="relative min-w-[260px] flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search by employee, manager or action..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-3 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100"
              />
            </div>
            <button
              type="button"
              onClick={exportHistoryCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-indigo-600"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      When
                    </th>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Employee
                    </th>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Action
                    </th>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      From → To
                    </th>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Changed by
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {pagedHistory.items.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-6 py-12 text-center text-sm text-slate-500"
                      >
                        No assignment history yet. Changes made from now on will
                        appear here.
                      </td>
                    </tr>
                  ) : (
                    pagedHistory.items.map((entry) => {
                      const emp = employeeById.get(entry.employee_id);
                      const from = entry.previous_manager_id
                        ? employeeById.get(entry.previous_manager_id)
                        : undefined;
                      const to = entry.new_manager_id
                        ? employeeById.get(entry.new_manager_id)
                        : undefined;

                      return (
                        <tr key={entry.id} className="hover:bg-slate-50/70">
                          <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-500">
                            {new Date(entry.created_at).toLocaleString()}
                          </td>
                          <td className="px-4 py-3.5">
                            <p className="text-sm font-semibold text-slate-900">
                              {emp ? getFullName(emp) : "Unknown employee"}
                            </p>
                            <p className="text-xs text-slate-500">
                              {emp?.employee_id}
                            </p>
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="inline-flex rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                              {formatStatusLabel(entry.action)}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-sm text-slate-700">
                            <span>{from ? getFullName(from) : "None"}</span>
                            <span className="mx-2 text-slate-400">→</span>
                            <span className="font-semibold">
                              {to ? getFullName(to) : "None"}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-500">
                            {getActorName(entry.changed_by)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              page={pagedHistory.page}
              totalPages={pagedHistory.totalPages}
              total={pagedHistory.total}
              onPageChange={setHistoryPage}
            />
          </div>
        </div>
      )}

      {/* TAB 3: OTHER EMPLOYEES (notice completed / resigned / inactive / exited) */}
      {activeTab === "others" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
              <div className="relative lg:col-span-2">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={otherSearch}
                  onChange={(e) => setOtherSearch(e.target.value)}
                  placeholder="Search by name, ID, email, designation..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-9 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                />
                {otherSearch && (
                  <button
                    type="button"
                    onClick={() => setOtherSearch("")}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <select
                value={otherStatusFilter}
                onChange={(e) => setOtherStatusFilter(e.target.value)}
                aria-label="Filter by status"
                className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm font-medium text-slate-700 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100"
              >
                <option value="all">All Statuses</option>
                {otherStatusOptions.map((status) => (
                  <option key={status} value={status}>
                    {formatStatusLabel(status)}
                  </option>
                ))}
              </select>

              <select
                value={otherManagerFilter}
                onChange={(e) => setOtherManagerFilter(e.target.value)}
                aria-label="Filter by reporting manager"
                className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm font-medium text-slate-700 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100"
              >
                <option value="all">All Reporting Managers</option>
                <option value="none">No Reporting Manager</option>
                {reportingManagers.map((manager) => (
                  <option key={manager.id} value={manager.id}>
                    {getFullName(manager)} ({manager.employee_id})
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
              <span>
                Showing{" "}
                <strong className="font-semibold text-slate-800">
                  {filteredOthers.length}
                </strong>{" "}
                of {otherEmployees.length} employees. These records are
                read-only and are not counted in any manager&apos;s team.
              </span>

              <button
                type="button"
                onClick={exportOthersCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-indigo-600"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>

              {hasOtherFilters && (
                <button
                  type="button"
                  onClick={resetOtherFilters}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset filters
                </button>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Employee
                    </th>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Department &amp; Project
                    </th>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Status
                    </th>
                    <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-600">
                      Reporting Manager
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredOthers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-6 py-12 text-center text-sm text-slate-500"
                      >
                        No notice completed or resigned employees match your
                        filters.
                      </td>
                    </tr>
                  ) : (
                    pagedOthers.items.map((emp) => {
                      const manager = emp.reporting_manager_id
                        ? employeeById.get(emp.reporting_manager_id)
                        : undefined;
                      const deptName = emp.department_id
                        ? departmentMap.get(emp.department_id)
                        : null;
                      const projName = emp.project_id
                        ? projectMap.get(emp.project_id)
                        : null;

                      return (
                        <tr key={emp.id} className="transition hover:bg-slate-50/70">
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-3">
                              <EmployeeAvatar employee={emp} />
                              <div className="min-w-0">
                                <Link
                                  href={`${employeesBasePath}/${emp.id}`}
                                  className="truncate text-sm font-semibold text-slate-700 hover:text-indigo-600 hover:underline"
                                >
                                  {getFullName(emp)}
                                </Link>
                                <p className="text-xs text-slate-500">
                                  {emp.employee_id}
                                  {emp.designation ? ` · ${emp.designation}` : ""}
                                </p>
                              </div>
                            </div>
                          </td>

                          <td className="px-4 py-3.5">
                            <p className="text-sm font-medium text-slate-800">
                              {deptName || "No Department"}
                            </p>
                            <p className="text-xs text-slate-500">
                              {projName || "Bench / Unassigned"}
                            </p>
                          </td>

                          <td className="px-4 py-3.5">
                            <span
                              className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${statusBadgeClass(
                                emp.status
                              )}`}
                            >
                              {formatStatusLabel(emp.status)}
                            </span>
                          </td>

                          <td className="px-4 py-3.5">
                            {manager ? (
                              <div>
                                <p className="text-sm font-medium text-slate-800">
                                  {getFullName(manager)}
                                </p>
                                <p className="text-[11px] text-slate-400">
                                  {manager.employee_id}
                                  {manager.designation
                                    ? ` · ${manager.designation}`
                                    : ""}
                                </p>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">
                                No reporting manager
                                {emp.reporting_manager
                                  ? ` (legacy: ${emp.reporting_manager})`
                                  : ""}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              page={pagedOthers.page}
              totalPages={pagedOthers.totalPages}
              total={pagedOthers.total}
              onPageChange={setOtherPage}
            />
          </div>
        </div>
      )}

      {/* TAB 2: REPORTING MANAGERS OVERVIEW & PROVISIONING */}
      {activeTab === "managers" && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Reporting Managers & Teams */}
          <div className="space-y-4 xl:col-span-7">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Reporting Managers &amp; Teams
                  </h2>
                  <p className="text-xs text-slate-500">
                    Teams show Active and On Notice employees only. Inactive or
                    exited employees are listed under Other Employees.
                  </p>
                </div>
                <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700">
                  {reportingManagers.length} Managers
                </span>
              </div>

              {reportingManagers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
                  No reporting managers have been provisioned yet. Use the
                  panel on the right to grant Reporting Manager access.
                </div>
              ) : (
                <div className="space-y-3">
                  {reportingManagers.map((manager) => {
                    const reports =
                      activeReportsByManager.get(manager.id) ?? [];
                    const otherReports =
                      otherReportsByManager.get(manager.id) ?? [];
                    const isExpanded = expandedManagerIds.includes(manager.id);

                    return (
                      <div
                        key={manager.id}
                        className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/40"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4">
                          <button
                            type="button"
                            onClick={() => toggleExpandManager(manager.id)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                            )}
                            <EmployeeAvatar employee={manager} size="sm" />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate text-sm font-semibold text-slate-900">
                                  {getFullName(manager)}
                                </p>
                                {!isOperationalEmployee(manager.status) && (
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusBadgeClass(
                                      manager.status
                                    )}`}
                                  >
                                    {formatStatusLabel(manager.status)}
                                  </span>
                                )}
                              </div>
                              <p className="truncate text-xs text-slate-500">
                                {manager.employee_id}
                                {manager.designation
                                  ? ` · ${manager.designation}`
                                  : ""}
                              </p>
                            </div>
                          </button>

                          <div className="flex items-center gap-2">
                            <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                              {reports.length}{" "}
                              {reports.length === 1 ? "Report" : "Reports"}
                            </span>

                            {reports.length > 0 && (
                              <button
                                type="button"
                                onClick={() => openReassignTeam(manager)}
                                title="Move this manager's whole active team to another manager"
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                                  isOperationalEmployee(manager.status)
                                    ? "border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-indigo-600"
                                    : "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                                }`}
                              >
                                <ArrowRightLeft className="h-3 w-3" />
                                Reassign team
                              </button>
                            )}

                            {otherReports.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOtherSearch("");
                                  setOtherStatusFilter("all");
                                  setOtherManagerFilter(manager.id);
                                  setActiveTab("others");
                                }}
                                title="View notice completed / resigned employees of this manager"
                                className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-200 hover:text-indigo-700"
                              >
                                {otherReports.length} Other
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setManagerFilter(manager.id);
                                setAssignmentFilter("all");
                                setActiveTab("assignments");
                              }}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-indigo-600"
                            >
                              Manage
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="space-y-4 border-t border-slate-200 bg-slate-50/70 px-4 py-3">
                            {/* Active team */}
                            <div>
                              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                Team (Active &amp; On Notice) · {reports.length}
                              </p>

                              {reports.length === 0 ? (
                                <p className="text-xs text-slate-500">
                                  No active direct reports assigned to this
                                  manager yet.
                                </p>
                              ) : (
                                <div className="divide-y divide-slate-200/70">
                                  {reports.map((report) => (
                                    <div
                                      key={report.id}
                                      className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
                                    >
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <Link
                                            href={`${employeesBasePath}/${report.id}`}
                                            className="truncate text-xs font-semibold text-slate-800 hover:text-indigo-600 hover:underline"
                                          >
                                            {getFullName(report)}
                                          </Link>
                                          {normalizeStatus(report.status) !==
                                            "active" && (
                                            <span
                                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusBadgeClass(
                                                report.status
                                              )}`}
                                            >
                                              {formatStatusLabel(report.status)}
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-[11px] text-slate-500">
                                          {report.employee_id}
                                          {report.designation
                                            ? ` · ${report.designation}`
                                            : ""}
                                        </p>
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() =>
                                          requestUnassignSingle(report)
                                        }
                                        disabled={busyEmployeeId === report.id}
                                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                                      >
                                        <UserMinus className="h-3 w-3" />
                                        Unassign
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Other employees (inactive / exited / etc.) */}
                            {otherReports.length > 0 && (
                              <div className="rounded-lg border border-dashed border-slate-300 bg-white/60 p-3">
                                <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                  Other Employees (Inactive / Exited) ·{" "}
                                  {otherReports.length}
                                </p>
                                <div className="divide-y divide-slate-200/70">
                                  {otherReports.map((report) => (
                                    <div
                                      key={report.id}
                                      className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
                                    >
                                      <div className="min-w-0">
                                        <Link
                                          href={`${employeesBasePath}/${report.id}`}
                                          className="truncate text-xs font-semibold text-slate-600 hover:text-indigo-600 hover:underline"
                                        >
                                          {getFullName(report)}
                                        </Link>
                                        <p className="text-[11px] text-slate-400">
                                          {report.employee_id}
                                          {report.designation
                                            ? ` · ${report.designation}`
                                            : ""}
                                        </p>
                                      </div>
                                      <span
                                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusBadgeClass(
                                          report.status
                                        )}`}
                                      >
                                        {formatStatusLabel(report.status)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Provision / Revoke Reporting Manager Access */}
          <div className="xl:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4">
                <h2 className="text-lg font-bold text-slate-900">
                  Provision Manager Access
                </h2>
                <p className="text-xs text-slate-500">
                  Grant or revoke Reporting Manager access so an employee appears
                  in the manager selection list.
                </p>
              </div>

              <div className="relative mb-4">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={managerSearch}
                  onChange={(e) => setManagerSearch(e.target.value)}
                  placeholder="Search employees to grant or revoke..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                />
              </div>

              <div className="max-h-[540px] divide-y divide-slate-100 overflow-y-auto pr-1">
                {filteredForPermission.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-500">
                    No matching active employees found.
                  </p>
                ) : (
                  filteredForPermission.map((emp) => {
                    const isMgr = emp.is_reporting_manager === true;
                    const reportsCount =
                      activeReportsByManager.get(emp.id)?.length ?? 0;
                    const isBusy = busyPermissionId === emp.id;
                    const hasAccount = Boolean(emp.user_id);

                    return (
                      <div
                        key={emp.id}
                        className="flex items-center justify-between gap-3 py-3"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <EmployeeAvatar employee={emp} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {getFullName(emp)}
                            </p>
                            <p className="truncate text-xs text-slate-500">
                              {emp.employee_id}
                              {emp.designation ? ` · ${emp.designation}` : ""}
                            </p>
                            {!hasAccount && (
                              <span className="mt-0.5 inline-block text-[11px] font-medium text-amber-600">
                                No login account
                              </span>
                            )}
                            {isMgr && reportsCount > 0 && (
                              <span className="mt-0.5 inline-block text-[11px] font-medium text-indigo-600">
                                {reportsCount} active direct{" "}
                                {reportsCount === 1 ? "report" : "reports"}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleToggleManagerPermission(emp)}
                          disabled={
                            isBusy ||
                            (!isMgr && !hasAccount) ||
                            (isMgr && reportsCount > 0)
                          }
                          title={
                            !isMgr && !hasAccount
                              ? "Employee must have an active portal account"
                              : isMgr && reportsCount > 0
                                ? "Unassign active direct reports before revoking"
                                : undefined
                          }
                          className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                            isMgr
                              ? "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                              : "bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                          }`}
                        >
                          {isBusy
                            ? "Updating..."
                            : isMgr
                              ? "Revoke"
                              : "Make Manager"}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation dialog */}
      {confirmState && (
        <ConfirmDialog
          state={confirmState}
          busy={isConfirming}
          onCancel={() => setConfirmState(null)}
          onConfirm={() => void runConfirm()}
        />
      )}

      {/* Reassign whole team dialog */}
      {reassignSource && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reassign-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 id="reassign-title" className="text-lg font-bold text-slate-900">
              Reassign team
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Move all{" "}
              <strong>
                {(activeReportsByManager.get(reassignSource.id) ?? []).length}
              </strong>{" "}
              active team members of{" "}
              <strong>{getFullName(reassignSource)}</strong> to another Reporting
              Manager. Inactive and exited employees are not moved.
            </p>

            <select
              value={reassignTargetId}
              onChange={(e) => setReassignTargetId(e.target.value)}
              disabled={isReassigning}
              aria-label="New reporting manager"
              className="mt-4 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100"
            >
              <option value="">Select new Reporting Manager...</option>
              {assignableManagers
                .filter((m) => {
                  if (m.id === reassignSource.id) return false;
                  const teamIds = (
                    activeReportsByManager.get(reassignSource.id) ?? []
                  ).map((member) => member.id);
                  return !teamIds.includes(m.id);
                })
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {getFullName(m)} ({m.employee_id})
                  </option>
                ))}
            </select>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReassignSource(null)}
                disabled={isReassigning}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleReassignTeam()}
                disabled={isReassigning || !reassignTargetId}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {isReassigning ? "Moving..." : "Move team"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}