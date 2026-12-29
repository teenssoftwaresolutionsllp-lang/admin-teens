"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  APPROVAL_OR_SENSITIVE_ACTIONS,
  HR_PERMISSION_CATALOG,
  HR_SPECIALIZATIONS,
  HR_SPECIALIZATION_LABELS,
  formatModuleActionLabel,
  type HrAction,
  type HrSpecialization,
} from "@/lib/hr-permission-catalog";
import {
  AlertTriangle,
  Building2,
  ChevronDown,
  ChevronUp,
  Globe,
} from "lucide-react";

type Role = "hr" | "ceo";

interface EmployeeOption {
  id: string;
  employee_id: string | null;
  first_name: string | null;
  last_name: string | null;
  designation: string | null;
  salary: number | string | null;
}

interface Designation {
  id: string;
  name: string;
}

interface DepartmentOption {
  id: string;
  name: string;
}

interface PromotionHrAssignment {
  id: string;
  hr_role: HrSpecialization;
  scope_type: "department" | "company_wide";
  status: string;
  expires_at: string | null;
  departments?: Array<{
    department_id: string;
    department?: { id: string; name: string } | null;
  }>;
  permissions?: Array<{
    module: string;
    action: HrAction;
  }>;
}

interface Promotion {
  id: string;
  employee_id: string;
  old_designation: string | null;
  new_designation_name: string;
  hr_roles?: string[];
  old_monthly_ctc: number | null;
  new_annual_ctc: number | null;
  effective_date: string;
  status: "pending" | "approved" | "rejected" | "applied";
  rejection_reason: string | null;
  created_by: string;
  hr_assignments?: PromotionHrAssignment[];
  employee?: {
    employee_id: string | null;
    first_name: string | null;
    last_name: string | null;
    email?: string | null;
  } | null;
}

interface RoleConfigState {
  scope: "department" | "all";
  departmentIds: string[];
  expiresAt: string;
  permissions: Set<string>;
}

interface Props {
  role: Role;
  employees: EmployeeOption[];
}

const formatCurrency = (value: number | null | undefined) =>
  value == null
    ? "—"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 0,
      }).format(value);

const formatAnnualCtc = (salary: number | string | null) => {
  const value = Number(salary);

  if (!Number.isFinite(value) || value <= 0) {
    return "—";
  }

  let annualCtcInRupees: number;

  if (value <= 100) {
    annualCtcInRupees = value * 100000;
  } else if (value >= 1000000) {
    annualCtcInRupees = value;
  } else {
    annualCtcInRupees = value * 12;
  }

  return `${new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(annualCtcInRupees / 100000)} LPA`;
};

const formatDate = (value: string) =>
  new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

function createDefaultRoleConfig(): RoleConfigState {
  return {
    scope: "department",
    departmentIds: [],
    expiresAt: "",
    permissions: new Set<string>(),
  };
}

export default function PromotionsManager({ role, employees }: Props) {
  const [designations, setDesignations] = useState<Designation[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");

  const [employeeId, setEmployeeId] = useState("");
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [employeeOpen, setEmployeeOpen] = useState(false);
  const employeeRef = useRef<HTMLDivElement>(null);

  const filteredEmployees = employees.filter((employee) => {
    const search = employeeSearch.trim().toLowerCase();
    const name = `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.toLowerCase();
    return (
      !search ||
      name.includes(search) ||
      (employee.employee_id ?? "").toLowerCase().includes(search)
    );
  });

  const [designationName, setDesignationName] = useState("");
  const [hrRoles, setHrRoles] = useState<HrSpecialization[]>([]);
  const [roleConfigs, setRoleConfigs] = useState<
    Partial<Record<HrSpecialization, RoleConfigState>>
  >({});
  const [expandedRoles, setExpandedRoles] = useState<Set<HrSpecialization>>(
    new Set()
  );

  const isHrDesignation = designationName.trim().toLowerCase() === "hr";

  const [designationOpen, setDesignationOpen] = useState(false);
  const designationRef = useRef<HTMLDivElement>(null);

  const filteredDesignations = designations.filter((designation) =>
    designation.name
      .toLowerCase()
      .includes(designationName.trim().toLowerCase())
  );

  useEffect(() => {
    if (!designationOpen) return;

    const handleOutsideClick = (event: MouseEvent) => {
      if (
        designationRef.current &&
        !designationRef.current.contains(event.target as Node)
      ) {
        setDesignationOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDesignationOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [designationOpen]);

  useEffect(() => {
    if (!employeeOpen) return;

    const handleOutsideClick = (event: MouseEvent) => {
      if (
        employeeRef.current &&
        !employeeRef.current.contains(event.target as Node)
      ) {
        setEmployeeOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setEmployeeOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [employeeOpen]);

  const [effectiveDate, setEffectiveDate] = useState("");
  const [annualCtc, setAnnualCtc] = useState("");
  const [salaryHike, setSalaryHike] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [promotionResponse, designationResponse] = await Promise.all([
        fetch("/api/promotions", { cache: "no-store" }),
        fetch("/api/designations", { cache: "no-store" }),
      ]);

      const promotionData = await promotionResponse.json();
      const designationData = await designationResponse.json();

      if (!promotionResponse.ok) {
        throw new Error(
          promotionData.error || "Failed to load promotions."
        );
      }

      if (!designationResponse.ok) {
        throw new Error(
          designationData.error || "Failed to load designations."
        );
      }

      setPromotions(promotionData.promotions ?? []);
      setDepartments(promotionData.departments ?? []);
      setDesignations(designationData.designations ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load promotion data."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [loadData]);

  const selectedEmployee = employees.find(
    (employee) => employee.id === employeeId
  );

  const clearHrSelections = () => {
    setHrRoles([]);
    setRoleConfigs({});
    setExpandedRoles(new Set());
  };

  const toggleHrSpecialization = (spec: HrSpecialization, checked: boolean) => {
    if (checked) {
      setHrRoles((prev) => (prev.includes(spec) ? prev : [...prev, spec]));
      setRoleConfigs((prev) => ({
        ...prev,
        [spec]: prev[spec] ?? createDefaultRoleConfig(),
      }));
      setExpandedRoles((prev) => new Set([...prev, spec]));
    } else {
      setHrRoles((prev) => prev.filter((r) => r !== spec));
      setExpandedRoles((prev) => {
        const next = new Set(prev);
        next.delete(spec);
        return next;
      });
    }
  };

  const updateRoleConfig = (
    spec: HrSpecialization,
    updater: (current: RoleConfigState) => RoleConfigState
  ) => {
    setRoleConfigs((prev) => {
      const current = prev[spec] ?? createDefaultRoleConfig();
      return { ...prev, [spec]: updater(current) };
    });
  };

  const selectOperationalForRole = (spec: HrSpecialization) => {
    const opPerms = new Set<string>();
    for (const mod of HR_PERMISSION_CATALOG) {
      if (mod.specialization !== spec) continue;
      for (const action of mod.actions) {
        if (!APPROVAL_OR_SENSITIVE_ACTIONS.has(action)) {
          opPerms.add(`${mod.module}:${action}`);
        }
      }
    }
    updateRoleConfig(spec, (curr) => ({ ...curr, permissions: opPerms }));
  };

  const createPromotion = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (!employeeId || !designationName.trim() || !effectiveDate) {
      setError("Please complete all required fields.");
      return;
    }

    const hrRoleScopesPayload: Record<string, unknown> = {};
    const hrRolePermissionsPayload: Record<
      string,
      Array<{ module: string; action: string }>
    > = {};

    if (isHrDesignation) {
      if (hrRoles.length === 0) {
        setError("Select at least one HR Specialization for an HR designation.");
        return;
      }

      for (const spec of hrRoles) {
        const config = roleConfigs[spec] ?? createDefaultRoleConfig();
        const label = HR_SPECIALIZATION_LABELS[spec].label;

        if (config.scope === "department" && config.departmentIds.length === 0) {
          setError(`Select at least one department for ${label}.`);
          return;
        }

        if (config.expiresAt && config.expiresAt < effectiveDate) {
          setError(
            `Expiry date for ${label} must be on or after the effective date.`
          );
          return;
        }

        if (config.permissions.size === 0) {
          setError(`Select at least one granular permission for ${label}.`);
          return;
        }

        const permsList = Array.from(config.permissions).map((key) => {
          const [module, action] = key.split(":");
          return { module, action };
        });

        hrRoleScopesPayload[spec] = {
          scope: config.scope,
          department_id:
            config.scope === "department" ? config.departmentIds[0] ?? null : null,
          department_ids:
            config.scope === "department" ? config.departmentIds : [],
          expires_at: config.expiresAt || null,
        };
        hrRolePermissionsPayload[spec] = permsList;
      }
    }

    if (salaryHike && (!annualCtc.trim() || Number(annualCtc) <= 0)) {
      setError("Please enter a valid revised annual CTC.");
      return;
    }

    setSaving(true);

    try {
      const response = await fetch("/api/promotions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employee_id: employeeId,
          new_designation_name: designationName.trim(),
          effective_date: effectiveDate,
          hr_roles: isHrDesignation ? hrRoles : [],
          hr_role_scopes: isHrDesignation ? hrRoleScopesPayload : {},
          hr_role_permissions: isHrDesignation ? hrRolePermissionsPayload : {},
          new_annual_ctc: salaryHike ? String(Number(annualCtc) * 100000) : null,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Failed to create promotion.");
      }

      setSuccess("Promotion request submitted for CEO approval.");
      setEmployeeId("");
      setEmployeeSearch("");
      setEmployeeOpen(false);
      setDesignationName("");
      setEffectiveDate("");
      clearHrSelections();
      setAnnualCtc("");
      setSalaryHike(false);

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to submit promotion."
      );
    } finally {
      setSaving(false);
    }
  };

  const decidePromotion = async (
    id: string,
    decision: "approved" | "rejected"
  ) => {
    setError("");
    setSuccess("");

    if (decision === "rejected" && !rejectionReason.trim()) {
      setError("Please provide a reason for rejection.");
      return;
    }

    setSaving(true);

    try {
      const response = await fetch(`/api/promotions/${id}/decision`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          rejection_reason:
            decision === "rejected" ? rejectionReason.trim() : undefined,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to update promotion.");
      }

      setSuccess(
        decision === "approved"
          ? "Promotion approved successfully. Specialized HR permissions will take effect on the effective date."
          : "Promotion rejected."
      );

      setRejectingId(null);
      setRejectionReason("");

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update promotion."
      );
    } finally {
      setSaving(false);
    }
  };

  const statusStyle: Record<Promotion["status"], string> = {
    pending: "bg-amber-100 text-amber-800",
    approved: "bg-blue-100 text-blue-800",
    rejected: "bg-red-100 text-red-800",
    applied: "bg-green-100 text-green-800",
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Promotions</h1>
        <p className="mt-1 text-sm text-slate-500">
          Manage employee designation changes, specialized HR permissions, and CEO promotion approvals.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {success && (
        <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
          {success}
        </div>
      )}

      {role === "hr" && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">
            Create Promotion Request
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            Submit a promotion for CEO approval. When selecting HR as the new designation, configure one or more HR specializations, scopes, and granular permissions below.
          </p>

          <form onSubmit={createPromotion} className="mt-5 space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div ref={employeeRef} className="relative">
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Employee <span className="text-red-500">*</span>
                </label>

                <div className="relative">
                  <input
                    type="text"
                    autoComplete="off"
                    value={
                      employeeOpen
                        ? employeeSearch
                        : selectedEmployee
                          ? `${selectedEmployee.employee_id ?? ""} — ${selectedEmployee.first_name ?? ""} ${selectedEmployee.last_name ?? ""}`.trim()
                          : employeeSearch
                    }
                    onFocus={() => {
                      setEmployeeSearch("");
                      setEmployeeOpen(true);
                    }}
                    onChange={(event) => {
                      setEmployeeSearch(event.target.value);
                      setEmployeeId("");
                      setEmployeeOpen(true);
                    }}
                    placeholder="Search employee name or ID"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 pr-10 text-sm text-slate-800 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  />

                  <button
                    type="button"
                    onClick={() => {
                      setEmployeeSearch("");
                      setEmployeeOpen((open) => !open);
                    }}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-indigo-600"
                    aria-label="Toggle employee options"
                  >
                    <svg
                      className={`h-4 w-4 transition-transform ${
                        employeeOpen ? "rotate-180" : ""
                      }`}
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    >
                      <path d="m5 7 5 5 5-5" />
                    </svg>
                  </button>
                </div>

                {employeeOpen && (
                  <div className="absolute z-30 mt-2 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                    {filteredEmployees.length > 0 ? (
                      filteredEmployees.map((employee) => (
                        <button
                          key={employee.id}
                          type="button"
                          onClick={() => {
                            setEmployeeId(employee.id);
                            setEmployeeSearch("");
                            setEmployeeOpen(false);
                          }}
                          className="flex w-full flex-col rounded-lg px-3 py-2.5 text-left text-sm hover:bg-indigo-50"
                        >
                          <span className="font-medium text-slate-800">
                            {employee.first_name} {employee.last_name}
                          </span>
                          <span className="text-xs text-slate-500">
                            {employee.employee_id} · {employee.designation ?? "—"}
                          </span>
                        </button>
                      ))
                    ) : (
                      <p className="px-3 py-3 text-sm text-slate-500">
                        No employees found.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Current Designation
                </label>

                <input
                  readOnly
                  value={selectedEmployee?.designation ?? ""}
                  placeholder="Select an employee first"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm"
                />
              </div>

              <div ref={designationRef} className="relative">
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  New Designation <span className="text-red-500">*</span>
                </label>

                <div className="relative">
                  <input
                    required
                    type="text"
                    autoComplete="off"
                    value={designationName}
                    onFocus={() => setDesignationOpen(true)}
                    onChange={(event) => {
                      const value = event.target.value;
                      setDesignationName(value);
                      if (value.trim().toLowerCase() !== "hr") {
                        clearHrSelections();
                      }
                      setDesignationOpen(true);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && designationOpen) {
                        const firstMatch = filteredDesignations[0];

                        if (firstMatch) {
                          event.preventDefault();
                          setDesignationName(firstMatch.name);
                          if (firstMatch.name.trim().toLowerCase() !== "hr") {
                            clearHrSelections();
                          }
                          setDesignationOpen(false);
                        }
                      }
                    }}
                    placeholder="Search or type a designation (select HR for specialized HR roles)"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 pr-10 text-sm text-slate-800 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  />

                  <button
                    type="button"
                    onClick={() => setDesignationOpen((open) => !open)}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-indigo-600"
                    aria-label="Toggle designation options"
                  >
                    <svg
                      className={`h-4 w-4 transition-transform ${
                        designationOpen ? "rotate-180" : ""
                      }`}
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    >
                      <path d="m5 7 5 5 5-5" />
                    </svg>
                  </button>
                </div>

                {designationOpen && (
                  <div className="absolute z-30 mt-2 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                    <p className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      {designationName.trim()
                        ? "Matching designations"
                        : "Available designations"}
                    </p>

                    {filteredDesignations.map((designation) => (
                      <button
                        key={designation.id}
                        type="button"
                        onClick={() => {
                          setDesignationName(designation.name);
                          if (designation.name.trim().toLowerCase() !== "hr") {
                            clearHrSelections();
                          }
                          setDesignationOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition ${
                          designationName === designation.name
                            ? "bg-indigo-50 font-semibold text-indigo-700"
                            : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {designation.name}

                        {designationName === designation.name && (
                          <span className="text-indigo-600">✓</span>
                        )}
                      </button>
                    ))}

                    {designationName.trim() &&
                      !designations.some(
                        (designation) =>
                          designation.name.toLowerCase() ===
                          designationName.trim().toLowerCase()
                      ) && (
                        <button
                          type="button"
                          onClick={() => setDesignationOpen(false)}
                          className="mt-1 flex w-full items-center gap-2 rounded-lg border-t border-slate-100 px-3 py-3 text-left text-sm text-indigo-700 hover:bg-indigo-50"
                        >
                          <span className="text-lg">+</span>
                          Use &quot;{designationName.trim()}&quot; as new designation
                        </button>
                      )}

                    {filteredDesignations.length === 0 &&
                      !designationName.trim() && (
                        <p className="px-3 py-3 text-sm text-slate-500">
                          No designations available.
                        </p>
                      )}
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Effective Date <span className="text-red-500">*</span>
                </label>

                <input
                  required
                  type="date"
                  value={effectiveDate}
                  onChange={(event) => setEffectiveDate(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>

              {/* Integrated Multi-Specialization HR Roles, Scope & Granular Permissions */}
              {isHrDesignation && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-5 space-y-5 md:col-span-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Specialized HR Roles &amp; Granular Permissions{" "}
                      <span className="text-red-500">*</span>
                    </h3>
                    <p className="mt-1 text-xs text-slate-600">
                      Select one or more HR specializations, then configure department/company-wide access scope and individual action permissions for each. Activated upon CEO approval.
                    </p>
                  </div>

                  {/* Multiple HR Specializations Grid */}
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {HR_SPECIALIZATIONS.map((spec) => {
                      const info = HR_SPECIALIZATION_LABELS[spec];
                      const selected = hrRoles.includes(spec);
                      const cfg = roleConfigs[spec];

                      return (
                        <label
                          key={spec}
                          className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3.5 transition ${
                            selected
                              ? "border-indigo-500 bg-white ring-1 ring-indigo-500 shadow-xs"
                              : "border-slate-200 bg-white hover:border-indigo-300"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={(event) =>
                              toggleHrSpecialization(spec, event.target.checked)
                            }
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-slate-900">
                                {info.label}
                              </span>
                              {selected && cfg && (
                                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                                  {cfg.permissions.size} perm(s)
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-slate-500">
                              {info.description}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  {/* Per-Specialization Scope & Granular Permissions Config */}
                  {hrRoles.length > 0 && (
                    <div className="space-y-4">
                      {hrRoles.map((spec) => {
                        const info = HR_SPECIALIZATION_LABELS[spec];
                        const cfg =
                          roleConfigs[spec] ?? createDefaultRoleConfig();
                        const isExpanded = expandedRoles.has(spec);
                        const specModules = HR_PERMISSION_CATALOG.filter(
                          (m) => m.specialization === spec
                        );

                        return (
                          <div
                            key={spec}
                            className="rounded-xl border border-slate-200 bg-white shadow-xs"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedRoles((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(spec)) next.delete(spec);
                                  else next.add(spec);
                                  return next;
                                })
                              }
                              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-slate-900">
                                  {info.label}
                                </span>
                                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                                  {cfg.scope === "all"
                                    ? "Company-Wide"
                                    : `${cfg.departmentIds.length} Department(s)`}
                                </span>
                                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                                  {cfg.permissions.size} Permission(s)
                                </span>
                              </div>
                              {isExpanded ? (
                                <ChevronUp className="h-4 w-4 text-slate-500" />
                              ) : (
                                <ChevronDown className="h-4 w-4 text-slate-500" />
                              )}
                            </button>

                            {isExpanded && (
                              <div className="space-y-4 border-t border-slate-100 p-4">
                                {/* Scope + Optional Expiry */}
                                <div className="grid gap-4 lg:grid-cols-3">
                                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 lg:col-span-2">
                                    <p className="text-xs font-semibold text-slate-800">
                                      Access Scope <span className="text-red-500">*</span>
                                    </p>
                                    <div className="mt-2 flex flex-wrap gap-4">
                                      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                                        <input
                                          type="radio"
                                          name={`scope-${spec}`}
                                          checked={cfg.scope === "department"}
                                          onChange={() =>
                                            updateRoleConfig(spec, (curr) => ({
                                              ...curr,
                                              scope: "department",
                                            }))
                                          }
                                        />
                                        <Building2 className="h-3.5 w-3.5 text-indigo-600" />
                                        Department-Specific
                                      </label>
                                      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                                        <input
                                          type="radio"
                                          name={`scope-${spec}`}
                                          checked={cfg.scope === "all"}
                                          onChange={() =>
                                            updateRoleConfig(spec, (curr) => ({
                                              ...curr,
                                              scope: "all",
                                              departmentIds: [],
                                            }))
                                          }
                                        />
                                        <Globe className="h-3.5 w-3.5 text-emerald-600" />
                                        Company-Wide
                                      </label>
                                    </div>

                                    {cfg.scope === "department" && (
                                      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                                        {departments.map((dept) => {
                                          const deptChecked =
                                            cfg.departmentIds.includes(dept.id);
                                          return (
                                            <label
                                              key={dept.id}
                                              className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                                                deptChecked
                                                  ? "border-indigo-500 bg-indigo-50 text-indigo-800"
                                                  : "border-slate-200 bg-white text-slate-700"
                                              }`}
                                            >
                                              <input
                                                type="checkbox"
                                                checked={deptChecked}
                                                onChange={() =>
                                                  updateRoleConfig(spec, (curr) => ({
                                                    ...curr,
                                                    departmentIds: deptChecked
                                                      ? curr.departmentIds.filter(
                                                          (id) => id !== dept.id
                                                        )
                                                      : [
                                                          ...curr.departmentIds,
                                                          dept.id,
                                                        ],
                                                  }))
                                                }
                                              />
                                              <span className="truncate">
                                                {dept.name}
                                              </span>
                                            </label>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>

                                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                                    <label className="block text-xs font-semibold text-slate-800">
                                      Expires On (Optional)
                                    </label>
                                    <p className="mt-0.5 text-[11px] text-slate-500">
                                      Leave blank for permanent assignment.
                                    </p>
                                    <input
                                      type="date"
                                      min={effectiveDate || undefined}
                                      value={cfg.expiresAt}
                                      onChange={(e) =>
                                        updateRoleConfig(spec, (curr) => ({
                                          ...curr,
                                          expiresAt: e.target.value,
                                        }))
                                      }
                                      className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                                    />
                                  </div>
                                </div>

                                {/* Granular Permissions */}
                                <div>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                      <p className="text-xs font-semibold text-slate-900">
                                        Granular Module &amp; Action Permissions
                                      </p>
                                      <p className="text-[11px] text-slate-500">
                                        Approval &amp; sensitive actions (amber) must be explicitly granted.
                                      </p>
                                    </div>
                                    <div className="flex gap-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          selectOperationalForRole(spec)
                                        }
                                        className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                      >
                                        Select Operational Only
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateRoleConfig(spec, (curr) => ({
                                            ...curr,
                                            permissions: new Set(),
                                          }))
                                        }
                                        className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                      >
                                        Clear
                                      </button>
                                    </div>
                                  </div>

                                  <div className="mt-2.5 grid gap-3 md:grid-cols-2">
                                    {specModules.map((mod) => (
                                      <div
                                        key={mod.module}
                                        className="rounded-lg border border-slate-200 p-3"
                                      >
                                        <p className="text-xs font-semibold text-slate-900">
                                          {mod.label}
                                        </p>
                                        <p className="text-[11px] text-slate-500">
                                          {mod.description}
                                        </p>
                                        <div className="mt-2 flex flex-wrap gap-1.5">
                                          {mod.actions.map((action) => {
                                            const permKey = `${mod.module}:${action}`;
                                            const checked =
                                              cfg.permissions.has(permKey);
                                            const isSensitive =
                                              APPROVAL_OR_SENSITIVE_ACTIONS.has(
                                                action
                                              );

                                            return (
                                              <label
                                                key={permKey}
                                                className={`flex cursor-pointer items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium capitalize transition ${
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
                                                  onChange={() =>
                                                    updateRoleConfig(
                                                      spec,
                                                      (curr) => {
                                                        const next = new Set(
                                                          curr.permissions
                                                        );
                                                        if (next.has(permKey))
                                                          next.delete(permKey);
                                                        else next.add(permKey);
                                                        return {
                                                          ...curr,
                                                          permissions: next,
                                                        };
                                                      }
                                                    )
                                                  }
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
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Current Annual CTC + Salary Hike Checkbox */}
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Current Annual CTC
                </label>

                <input
                  readOnly
                  value={
                    selectedEmployee
                      ? formatAnnualCtc(selectedEmployee.salary)
                      : ""
                  }
                  placeholder="Select an employee first"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800"
                />

                <p className="mt-1 text-xs text-slate-500">
                  Existing annual compensation of the selected employee.
                </p>

                <label
                  htmlFor="salaryHike"
                  className="mt-4 flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700"
                >
                  <input
                    id="salaryHike"
                    type="checkbox"
                    checked={salaryHike}
                    disabled={!employeeId}
                    onChange={(event) => {
                      setSalaryHike(event.target.checked);

                      if (!event.target.checked) {
                        setAnnualCtc("");
                      }
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  Include Salary Hike
                </label>
              </div>

              {/* New Annual CTC - Right Column */}
              <div>
                {salaryHike && (
                  <>
                    <label className="mb-1 block text-sm font-medium text-slate-700">
                      New Annual CTC (₹) <span className="text-red-500">*</span>
                    </label>

                    <input
                      required
                      type="number"
                      min="1"
                      step="0.01"
                      value={annualCtc}
                      onChange={(event) => setAnnualCtc(event.target.value)}
                      placeholder="Enter annual CTC in lakhs (e.g. 7 for 7 LPA)"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
                    />

                    <p className="mt-1 text-xs text-slate-500">
                      Enter annual CTC in lakhs (e.g. 7 for 7 LPA)
                    </p>
                  </>
                )}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving ? "Submitting..." : "Submit Promotion Request"}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 p-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Promotion History
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              View submitted requests, assigned HR specializations, and their approval status.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            Refresh
          </button>
        </div>

        {loading ? (
          <p className="p-6 text-center text-sm text-slate-500">
            Loading promotions...
          </p>
        ) : promotions.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            No promotion requests found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[950px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Employee</th>
                  <th className="px-5 py-3">Designation Change</th>
                  <th className="px-5 py-3">HR Specializations &amp; Scope</th>
                  <th className="px-5 py-3">New Annual CTC</th>
                  <th className="px-5 py-3">Effective Date</th>
                  <th className="px-5 py-3">Status</th>

                  {role === "ceo" && <th className="px-5 py-3">Actions</th>}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {promotions.map((promotion) => {
                  const assignments = promotion.hr_assignments ?? [];
                  return (
                    <tr key={promotion.id} className="hover:bg-slate-50">
                      <td className="px-5 py-4">
                        <Link
                          href={`/dashboard/employees/${promotion.employee_id}`}
                          className="font-medium text-slate-900 hover:text-indigo-600 hover:underline"
                        >
                          {promotion.employee?.first_name}{" "}
                          {promotion.employee?.last_name}
                        </Link>

                        <p className="text-xs text-slate-500">
                          {promotion.employee?.employee_id ?? ""}
                        </p>
                      </td>

                      <td className="px-5 py-4">
                        <span className="text-slate-500">
                          {promotion.old_designation || "—"}
                        </span>

                        <span className="mx-2 text-slate-400">→</span>

                        <span className="font-medium text-slate-900">
                          {promotion.new_designation_name}
                        </span>
                      </td>

                      <td className="px-5 py-4">
                        {assignments.length > 0 ? (
                          <div className="space-y-1">
                            {assignments.map((a) => {
                              const label =
                                HR_SPECIALIZATION_LABELS[a.hr_role]?.label ??
                                a.hr_role;
                              const deptNames = (a.departments ?? [])
                                .map((d) => d.department?.name)
                                .filter(Boolean)
                                .join(", ");
                              return (
                                <div
                                  key={a.id}
                                  className="text-xs text-slate-700"
                                >
                                  <span className="font-semibold text-indigo-700">
                                    {label}
                                  </span>{" "}
                                  <span className="text-slate-500">
                                    (
                                    {a.scope_type === "company_wide"
                                      ? "Company-Wide"
                                      : deptNames || "Department"}
                                    {" • "}
                                    {a.permissions?.length ?? 0} perms)
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : promotion.hr_roles &&
                          promotion.hr_roles.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {promotion.hr_roles.map((r) => (
                              <span
                                key={r}
                                className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700"
                              >
                                {r}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>

                      <td className="px-5 py-4">
                        {formatCurrency(promotion.new_annual_ctc)}
                      </td>

                      <td className="px-5 py-4">
                        {formatDate(promotion.effective_date)}
                      </td>

                      <td className="px-5 py-4">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-medium capitalize ${statusStyle[promotion.status]}`}
                        >
                          {promotion.status}
                        </span>

                        {promotion.rejection_reason && (
                          <p className="mt-1 max-w-48 text-xs text-red-600">
                            {promotion.rejection_reason}
                          </p>
                        )}
                      </td>

                      {role === "ceo" && (
                        <td className="px-5 py-4">
                          {promotion.status === "pending" ? (
                            rejectingId === promotion.id ? (
                              <div className="min-w-48 space-y-2">
                                <textarea
                                  value={rejectionReason}
                                  onChange={(event) =>
                                    setRejectionReason(event.target.value)
                                  }
                                  placeholder="Reason for rejection"
                                  rows={2}
                                  className="w-full rounded border border-slate-300 p-2 text-xs"
                                />

                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() =>
                                      void decidePromotion(
                                        promotion.id,
                                        "rejected"
                                      )
                                    }
                                    className="rounded bg-red-600 px-3 py-1.5 text-xs text-white disabled:opacity-50"
                                  >
                                    Confirm
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRejectingId(null);
                                      setRejectionReason("");
                                    }}
                                    className="rounded border border-slate-300 px-3 py-1.5 text-xs"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() =>
                                    void decidePromotion(
                                      promotion.id,
                                      "approved"
                                    )
                                  }
                                  className="rounded bg-green-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                                >
                                  Approve
                                </button>

                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => setRejectingId(promotion.id)}
                                  className="rounded bg-red-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                                >
                                  Reject
                                </button>
                              </div>
                            )
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
