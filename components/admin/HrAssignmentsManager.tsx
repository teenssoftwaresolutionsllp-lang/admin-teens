"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { showAppPrompt } from "@/lib/app-dialog";
import {
  APPROVAL_OR_SENSITIVE_ACTIONS,
  HR_PERMISSION_CATALOG,
  HR_SPECIALIZATION_LABELS,
  formatModuleActionLabel,
  type HrAction,
  type HrSpecialization,
} from "@/lib/hr-permission-catalog";
import {
  ShieldCheck,
  Building2,
  Globe,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  PauseCircle,
  XCircle,
  Edit3,
  History,
  Search,
} from "lucide-react";

interface EmployeeOption {
  id: string;
  employee_id: string | null;
  first_name: string | null;
  last_name: string | null;
  email?: string | null;
  designation: string | null;
  department?: string | null;
}

interface DepartmentOption {
  id: string;
  name: string;
}

interface AssignmentRow {
  id: string;
  employee_id: string;
  hr_role: HrSpecialization;
  scope_type: "department" | "company_wide";
  status: "pending" | "active" | "suspended" | "revoked" | "expired";
  effective_from: string;
  expires_at: string | null;
  revoke_reason: string | null;
  notes: string | null;
  created_at: string;
  employee?: {
    id: string;
    employee_id: string | null;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    designation: string | null;
  } | null;
  departments?: Array<{
    department_id: string;
    department?: { id: string; name: string } | null;
  }>;
  permissions?: Array<{
    id: string;
    module: string;
    action: HrAction;
  }>;
}

interface AuditLogRow {
  id: string;
  event_type: string;
  module: string | null;
  action: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

interface Props {
  employees: EmployeeOption[];
}

export default function HrAssignmentsManager({ employees }: Props) {
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [employeeId, setEmployeeId] = useState("");
  const [hrRole, setHrRole] = useState<HrSpecialization>("recruitment");
  const [scopeType, setScopeType] = useState<"department" | "company_wide">("department");
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>([]);
  const [selectedPermissions, setSelectedPermissions] = useState<Set<string>>(new Set());
  const [effectiveFrom, setEffectiveFrom] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [expiresAt, setExpiresAt] = useState("");
  const [notes, setNotes] = useState("");
  const [showAudit, setShowAudit] = useState(false);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);

  const fetchAssignments = useCallback(async () => {
    const res = await fetch("/api/hr-assignments", { credentials: "include" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to load HR assignments.");
    return data;
  }, []);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const data = await fetchAssignments();
      setAssignments(data.assignments ?? []);
      setDepartments(data.departments ?? []);
      setAuditLogs(data.auditLogs ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load HR assignments.");
    } finally {
      setLoading(false);
    }
  }, [fetchAssignments]);

  useEffect(() => {
    let active = true;
    fetchAssignments()
      .then((data) => {
        if (!active) return;
        setAssignments(data.assignments ?? []);
        setDepartments(data.departments ?? []);
        setAuditLogs(data.auditLogs ?? []);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load HR assignments.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAssignments]);

  const roleModules = useMemo(
    () => HR_PERMISSION_CATALOG.filter((m) => m.specialization === hrRole),
    [hrRole]
  );

  const todayIso = new Date().toISOString().slice(0, 10);

  const getAssignmentStatusBadge = (row: AssignmentRow) => {
    if (row.status === "pending") {
      return {
        label:
          row.effective_from > todayIso
            ? `Pending • Effective ${row.effective_from}`
            : "Pending Approval",
        className: "bg-amber-50 text-amber-700 border border-amber-200",
      };
    }
    if (row.status === "active" && row.effective_from > todayIso) {
      return {
        label: `Scheduled • Effective ${row.effective_from}`,
        className: "bg-sky-50 text-sky-700 border border-sky-200",
      };
    }
    if (row.status === "active") {
      return {
        label: "Active",
        className: "bg-emerald-50 text-emerald-700 border border-emerald-200",
      };
    }
    if (row.status === "suspended") {
      return {
        label: "Suspended",
        className: "bg-amber-50 text-amber-700 border border-amber-200",
      };
    }
    return {
      label: row.status,
      className: "bg-slate-100 text-slate-600 border border-slate-200",
    };
  };

  // List employees who have a non-revoked HR role assignment (including pending & future-dated)
  // OR an active HR designation.
  const hrEmployees = useMemo(() => {
    const byId = new Map<
      string,
      {
        id: string;
        employee_id: string | null;
        first_name: string | null;
        last_name: string | null;
        email: string | null;
        designation: string | null;
        roles: HrSpecialization[];
        hasFutureEffective: boolean;
        hasPending: boolean;
      }
    >();

    for (const row of assignments) {
      if (row.status === "revoked") continue;
      const isFuture = row.effective_from > todayIso;
      const isPending = row.status === "pending";
      const existing = byId.get(row.employee_id);
      if (existing) {
        if (!existing.roles.includes(row.hr_role)) {
          existing.roles.push(row.hr_role);
        }
        if (isFuture) existing.hasFutureEffective = true;
        if (isPending) existing.hasPending = true;
        continue;
      }
      const empFromProp = employees.find((e) => e.id === row.employee_id);
      const emp = row.employee ?? empFromProp;
      byId.set(row.employee_id, {
        id: row.employee_id,
        employee_id: emp?.employee_id ?? empFromProp?.employee_id ?? null,
        first_name: emp?.first_name ?? empFromProp?.first_name ?? null,
        last_name: emp?.last_name ?? empFromProp?.last_name ?? null,
        email:
          (row.employee?.email ?? empFromProp?.email ?? null) || null,
        designation: emp?.designation ?? empFromProp?.designation ?? null,
        roles: [row.hr_role],
        hasFutureEffective: isFuture,
        hasPending: isPending,
      });
    }

    for (const emp of employees) {
      if (byId.has(emp.id)) continue;
      const desig = String(emp.designation ?? "").toLowerCase();
      if (/\bhr\b/.test(desig) || desig.includes("human resource")) {
        byId.set(emp.id, {
          id: emp.id,
          employee_id: emp.employee_id ?? null,
          first_name: emp.first_name ?? null,
          last_name: emp.last_name ?? null,
          email: emp.email ?? null,
          designation: emp.designation ?? null,
          roles: [],
          hasFutureEffective: false,
          hasPending: false,
        });
      }
    }

    return Array.from(byId.values());
  }, [assignments, employees, todayIso]);

  const filteredHrEmployees = useMemo(() => {
    const q = employeeSearch.trim().toLowerCase();
    if (!q) return hrEmployees;
    return hrEmployees.filter((emp) => {
      const fullName = `${emp.first_name ?? ""} ${emp.last_name ?? ""}`
        .trim()
        .toLowerCase();
      const empId = String(emp.employee_id ?? "").toLowerCase();
      const email = String(emp.email ?? "").toLowerCase();
      return fullName.includes(q) || empId.includes(q) || email.includes(q);
    });
  }, [hrEmployees, employeeSearch]);

  const selectedEmployeeAssignments = useMemo(() => {
    if (!employeeId) return [];
    return assignments.filter(
      (a) => a.employee_id === employeeId && a.status !== "revoked"
    );
  }, [assignments, employeeId]);

  const loadAssignmentIntoForm = (row: AssignmentRow) => {
    const empFromProp = employees.find((e) => e.id === row.employee_id);
    const emp = row.employee ?? empFromProp;
    const name = `${emp?.first_name ?? ""} ${emp?.last_name ?? ""}`.trim();
    const empCode = emp?.employee_id ?? empFromProp?.employee_id ?? "";
    const empEmail = row.employee?.email ?? empFromProp?.email ?? "";
    if (name || empCode || empEmail) {
      setEmployeeSearch(
        `${name || "Employee"}${empCode ? ` (${empCode})` : ""}${empEmail ? ` • ${empEmail}` : ""}`
      );
    }
    setEditingId(row.id);
    setEmployeeId(row.employee_id);
    setHrRole(row.hr_role);
    setScopeType(row.scope_type);
    setSelectedDepartments((row.departments ?? []).map((d) => d.department_id));
    setSelectedPermissions(
      new Set((row.permissions ?? []).map((p) => `${p.module}:${p.action}`))
    );
    setEffectiveFrom(row.effective_from);
    setExpiresAt(row.expires_at ?? "");
    setNotes(row.notes ?? "");
    setError("");
    setSuccess("");
  };

  const handleEmployeeChange = (nextEmployeeId: string) => {
    if (!nextEmployeeId) {
      resetForm();
      setEmployeeSearch("");
      return;
    }

    const empObj = hrEmployees.find((e) => e.id === nextEmployeeId);
    if (empObj) {
      const name = `${empObj.first_name ?? ""} ${empObj.last_name ?? ""}`.trim();
      setEmployeeSearch(
        `${name}${empObj.employee_id ? ` (${empObj.employee_id})` : ""}${empObj.email ? ` • ${empObj.email}` : ""}`
      );
    }
    setShowDropdown(false);

    const empAssignments = assignments.filter(
      (a) => a.employee_id === nextEmployeeId && a.status !== "revoked"
    );
    const preferred =
      empAssignments.find((a) => a.status === "active") ?? empAssignments[0];

    if (preferred) {
      loadAssignmentIntoForm(preferred);
    } else {
      setEditingId(null);
      setEmployeeId(nextEmployeeId);
      setScopeType("department");
      setSelectedDepartments([]);
      setSelectedPermissions(new Set());
      setExpiresAt("");
      setNotes("");
      setError("");
      setSuccess("");
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setEmployeeId("");
    setEmployeeSearch("");
    setShowDropdown(false);
    setHrRole("recruitment");
    setScopeType("department");
    setSelectedDepartments([]);
    setSelectedPermissions(new Set());
    setEffectiveFrom(new Date().toISOString().slice(0, 10));
    setExpiresAt("");
    setNotes("");
  };

  const togglePermission = (module: string, action: HrAction) => {
    const key = `${module}:${action}`;
    setSelectedPermissions((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectOperationalOnly = () => {
    const next = new Set<string>();
    for (const mod of roleModules) {
      for (const act of mod.actions) {
        if (!APPROVAL_OR_SENSITIVE_ACTIONS.has(act)) {
          next.add(`${mod.module}:${act}`);
        }
      }
    }
    setSelectedPermissions(next);
  };

  const toggleDepartment = (deptId: string) => {
    setSelectedDepartments((prev) =>
      prev.includes(deptId) ? prev.filter((id) => id !== deptId) : [...prev, deptId]
    );
  };

  const startEdit = (row: AssignmentRow) => {
    loadAssignmentIntoForm(row);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    const permissionsPayload = Array.from(selectedPermissions).map((key) => {
      const [module, action] = key.split(":");
      return { module, action };
    });

    if (permissionsPayload.length === 0) {
      setError("Select at least one granular permission.");
      return;
    }
    if (scopeType === "department" && selectedDepartments.length === 0) {
      setError("Select at least one department for department-specific scope.");
      return;
    }

    setSaving(true);
    try {
      const isSyntheticEdit = Boolean(editingId && editingId.startsWith("promo-"));
      const shouldPatch = Boolean(editingId && !isSyntheticEdit);
      const url = shouldPatch ? `/api/hr-assignments/${editingId}` : "/api/hr-assignments";
      const method = shouldPatch ? "PATCH" : "POST";

      const payload = shouldPatch
        ? {
            action: "update",
            scope_type: scopeType,
            department_ids: scopeType === "department" ? selectedDepartments : [],
            permissions: permissionsPayload,
            expires_at: expiresAt || null,
            notes: notes || null,
          }
        : {
            employee_id: employeeId,
            hr_role: hrRole,
            scope_type: scopeType,
            department_ids: scopeType === "department" ? selectedDepartments : [],
            permissions: permissionsPayload,
            effective_from: effectiveFrom,
            expires_at: expiresAt || null,
            notes: notes || null,
          };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save HR assignment.");

      setSuccess(
        editingId
          ? "HR role assignment updated successfully."
          : "Specialized HR role assigned successfully."
      );
      resetForm();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save HR assignment.");
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (
    id: string,
    action: "suspend" | "activate" | "revoke"
  ) => {
    let reason = "";
    if (action === "revoke") {
      reason =
        (await showAppPrompt("Reason for revoking this HR assignment:", {
          title: "Revoke HR assignment",
          placeholder: "Reason for revocation",
          required: true,
          confirmLabel: "Revoke",
        })) ?? "";
      if (!reason.trim()) return;
    }

    setError("");
    setSuccess("");
    try {
      const res = await fetch(`/api/hr-assignments/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action, reason: reason.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Status update failed.");
      setSuccess(data.message);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Status update failed.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {editingId ? "Edit Specialized HR Assignment" : "Assign Specialized HR Role & Granular Permissions"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Grant modular HR access without altering the employee&apos;s profile role, designation, or department.
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel Edit
            </button>
          )}
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}
        {success && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {success}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-6">
          <div className="space-y-3">
            <div className="relative">
              <label className="block text-sm font-medium text-slate-700">
                HR Employee (search by name, ID, or email)
              </label>
              <div className="relative mt-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={employeeSearch}
                  onFocus={() => setShowDropdown(true)}
                  onBlur={() => setTimeout(() => setShowDropdown(false), 150)}
                  onChange={(e) => {
                    setEmployeeSearch(e.target.value);
                    setShowDropdown(true);
                    if (!e.target.value.trim()) {
                      setEmployeeId("");
                      setEditingId(null);
                    }
                  }}
                  placeholder={
                    loading
                      ? "Loading HR employees..."
                      : "Search by employee name, ID, or email..."
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                {(employeeSearch || employeeId) && (
                  <button
                    type="button"
                    onClick={() => handleEmployeeChange("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400 hover:text-slate-700"
                  >
                    Clear
                  </button>
                )}
              </div>

              {showDropdown && (
                <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                  {loading ? (
                    <p className="px-3 py-2 text-xs text-slate-500">
                      Loading HR employees...
                    </p>
                  ) : filteredHrEmployees.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-slate-500">
                      No matching HR employees found.
                    </p>
                  ) : (
                    filteredHrEmployees.map((emp) => {
                      const fullName = `${emp.first_name ?? ""} ${emp.last_name ?? ""}`.trim();
                      const roleText =
                        emp.roles.length > 0
                          ? emp.roles
                              .map((r) => HR_SPECIALIZATION_LABELS[r]?.label ?? r)
                              .join(", ")
                          : emp.designation || "HR";
                      return (
                        <button
                          key={emp.id}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleEmployeeChange(emp.id)}
                          className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition hover:bg-indigo-50 ${
                            employeeId === emp.id ? "bg-indigo-50" : ""
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-900">
                              {fullName || "Employee"}{" "}
                              <span className="text-xs font-normal text-slate-500">
                                ({emp.employee_id ?? "No ID"})
                              </span>
                            </p>
                            {emp.email && (
                              <p className="truncate text-xs text-slate-500">
                                {emp.email}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                              {roleText}
                            </span>
                            {emp.hasPending && (
                              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                                Pending Approval
                              </span>
                            )}
                            {!emp.hasPending && emp.hasFutureEffective && (
                              <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                                Future Effective
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {selectedEmployeeAssignments.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Assigned Roles:
                </span>
                {selectedEmployeeAssignments.map((row) => {
                  const badge = getAssignmentStatusBadge(row);
                  return (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => loadAssignmentIntoForm(row)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        editingId === row.id
                          ? "border-indigo-600 bg-indigo-600 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <span>
                        {HR_SPECIALIZATION_LABELS[row.hr_role]?.label ?? row.hr_role}
                      </span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                          editingId === row.id
                            ? "bg-white/20 text-white"
                            : badge.className
                        }`}
                      >
                        {badge.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {!employeeId ? (
            <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
              Select an HR employee above to view, edit, or revoke their Access Scope and Granular Module &amp; Action Permissions.
            </div>
          ) : (
            <>
              {/* Scope selector */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <label className="block text-sm font-medium text-slate-800">
              Access Scope
            </label>
            <div className="mt-2 flex flex-wrap gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="radio"
                  name="scopeType"
                  checked={scopeType === "department"}
                  onChange={() => setScopeType("department")}
                />
                <Building2 className="h-4 w-4 text-indigo-600" />
                Department-Specific (Restricted to selected departments)
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="radio"
                  name="scopeType"
                  checked={scopeType === "company_wide"}
                  onChange={() => setScopeType("company_wide")}
                />
                <Globe className="h-4 w-4 text-emerald-600" />
                Company-Wide (All departments for assigned actions)
              </label>
            </div>

            {scopeType === "department" && (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                {departments.map((dept) => (
                  <label
                    key={dept.id}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                      selectedDepartments.includes(dept.id)
                        ? "border-indigo-500 bg-indigo-50 text-indigo-800"
                        : "border-slate-200 bg-white text-slate-700"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedDepartments.includes(dept.id)}
                      onChange={() => toggleDepartment(dept.id)}
                    />
                    {dept.name}
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Granular Permission Matrix */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Granular Module &amp; Action Permissions ({HR_SPECIALIZATION_LABELS[hrRole].label})
                </h3>
                <p className="text-xs text-slate-500">
                  Approval and sensitive actions (amber) are separate from operational access and must be explicitly granted.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={selectOperationalOnly}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Select Operational Only
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPermissions(new Set())}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Clear All
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              {roleModules.map((mod) => (
                <div
                  key={mod.module}
                  className="rounded-lg border border-slate-200 p-4"
                >
                  <p className="text-sm font-semibold text-slate-900">
                    {mod.label}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {mod.description}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {mod.actions.map((action) => {
                      const key = `${mod.module}:${action}`;
                      const checked = selectedPermissions.has(key);
                      const isSensitive = APPROVAL_OR_SENSITIVE_ACTIONS.has(action);

                      return (
                        <label
                          key={key}
                          className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium capitalize transition ${
                            checked
                              ? isSensitive
                                ? "border-amber-500 bg-amber-50 text-amber-800"
                                : "border-indigo-500 bg-indigo-50 text-indigo-800"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePermission(mod.module, action)}
                          />
                          {isSensitive && (
                            <AlertTriangle className="h-3 w-3 text-amber-600" />
                          )}
                          {formatModuleActionLabel(mod.module, action)}
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Assignment Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Temporary Q4 onboarding coverage for Engineering"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3">
            {editingId &&
              (() => {
                const currentRow = assignments.find((a) => a.id === editingId);
                if (!currentRow || currentRow.status === "revoked") return null;
                return (
                  <>
                    {currentRow.status === "active" ? (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(currentRow.id, "suspend")}
                        className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-700 transition hover:bg-amber-100"
                      >
                        Suspend Role
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(currentRow.id, "activate")}
                        className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100"
                      >
                        Activate Role
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleStatusChange(currentRow.id, "revoke")}
                      className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-100"
                    >
                      Revoke Role
                    </button>
                  </>
                );
              })()}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              {saving
                ? "Saving..."
                : editingId
                  ? "Update Assignment"
                  : "Grant HR Assignment"}
            </button>
          </div>
            </>
          )}
        </form>
      </div>

      {/* Active & Historical Assignments */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-900">
            Employee HR Assignments ({assignments.length})
          </h3>
          <button
            type="button"
            onClick={() => setShowAudit((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <History className="h-3.5 w-3.5" />
            {showAudit ? "Hide Audit Log" : `Audit Log (${auditLogs.length})`}
          </button>
        </div>

        {loading ? (
          <p className="mt-4 text-sm text-slate-500">Loading assignments...</p>
        ) : assignments.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">
            No specialized HR assignments created yet.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {assignments.map((row) => {
              const empName = row.employee
                ? `${row.employee.first_name ?? ""} ${row.employee.last_name ?? ""}`.trim()
                : "Employee";
              const deptNames = (row.departments ?? [])
                .map((d) => d.department?.name)
                .filter(Boolean)
                .join(", ");

              return (
                <div
                  key={row.id}
                  className="rounded-lg border border-slate-200 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {empName}
                        </span>
                        <span className="text-xs text-slate-500">
                          ({row.employee?.employee_id ?? "—"})
                        </span>
                        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                          {HR_SPECIALIZATION_LABELS[row.hr_role]?.label ?? row.hr_role}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            row.status === "active"
                              ? "bg-emerald-50 text-emerald-700"
                              : row.status === "suspended"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {row.status === "active" && <CheckCircle2 className="h-3 w-3" />}
                          {row.status === "suspended" && <PauseCircle className="h-3 w-3" />}
                          {row.status === "revoked" && <XCircle className="h-3 w-3" />}
                          {row.status}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          {row.scope_type === "company_wide" ? (
                            <>
                              <Globe className="h-3.5 w-3.5 text-emerald-600" />
                              Company-Wide
                            </>
                          ) : (
                            <>
                              <Building2 className="h-3.5 w-3.5 text-indigo-600" />
                              Departments: {deptNames || "None"}
                            </>
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5 text-slate-400" />
                          From {row.effective_from}
                          {row.expires_at ? ` until ${row.expires_at}` : " (No expiry)"}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(row.permissions ?? []).map((p) => (
                          <span
                            key={p.id}
                            className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                              APPROVAL_OR_SENSITIVE_ACTIONS.has(p.action)
                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {p.module}:{p.action}
                          </span>
                        ))}
                      </div>
                    </div>

                    {row.status !== "revoked" && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => startEdit(row)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Edit3 className="h-3 w-3" />
                          Edit
                        </button>
                        {row.status === "active" ? (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(row.id, "suspend")}
                            className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 hover:bg-amber-100"
                          >
                            Suspend
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(row.id, "activate")}
                            className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                          >
                            Activate
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleStatusChange(row.id, "revoke")}
                          className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                        >
                          Revoke
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {showAudit && (
          <div className="mt-6 border-t border-slate-200 pt-4">
            <h4 className="text-sm font-semibold text-slate-900">
              Recent Permission Audit Events
            </h4>
            <div className="mt-2 max-h-64 overflow-y-auto divide-y divide-slate-100 text-xs">
              {auditLogs.map((log) => (
                <div key={log.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-semibold text-slate-800">{log.event_type}</span>
                    {log.module && (
                      <span className="ml-2 text-slate-600">
                        ({log.module}:{log.action})
                      </span>
                    )}
                  </div>
                  <span className="text-slate-400">
                    {new Date(log.created_at).toLocaleString("en-IN")}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
