
"use client";

import { useCallback, useEffect, useRef, useState } from "react";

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
  employee?: {
    employee_id: string | null;
    first_name: string | null;
    last_name: string | null;
    email?: string | null;
  } | null;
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

// Existing employee salary values can be stored as:
// <= 100: annual CTC in lakhs
// 101 to 999999: monthly CTC in rupees
// >= 1000000: annual CTC in rupees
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

export default function PromotionsManager({ role, employees }: Props) {
  const [designations, setDesignations] = useState<Designation[]>([]);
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

  return (!search || name.includes(search) || (employee.employee_id ?? "").toLowerCase().includes(search));
});
  const [designationName, setDesignationName] = useState("");

  const [hrRoles, setHrRoles] = useState<string[]>([]);

  const isHrDesignation =
    designationName.trim().toLowerCase() === "hr";

  const availableHrRoles = [
    { value: "payroll", label: "Payroll HR", description: "Payroll, reports and payslips" },
    { value: "onboarding", label: "Onboarding HR", description: "Employee onboarding and document verification" },
    { value: "recruitment", label: "Recruitment HR", description: "Recruitment and candidate management" },
    { value: "attendance", label: "Attendance HR", description: "Attendance, timesheets and approvals" },
  ];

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

    if (isHrDesignation && hrRoles.length === 0) {
      setError("Please select at least one HR role.");
      return;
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
          new_annual_ctc: salaryHike ? String(Number(annualCtc) * 100000): null,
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
      setHrRoles([]);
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
          ? "Promotion approved successfully."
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
          Manage employee designation changes and promotion approvals.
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
            Submit a promotion for CEO approval. Salary revision is optional.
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
                            setHrRoles([]);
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
                                setHrRoles([]);
                            }
                            setDesignationOpen(false);
                        }
                      }
                    }}
                    placeholder="Search or type a designation"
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
                                setHrRoles([]);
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
                          Use `&quot;{designationName.trim()}` as new designation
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


              {isHrDesignation && (
                <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-4 md:col-span-2">
                  <label className="mb-3 block text-sm font-semibold text-slate-800">
                    HR Roles <span className="text-red-500">*</span>
                  </label>

                  <p className="mb-3 text-xs text-slate-500">
                    Select one or more HR modules this employee will manage.
                  </p>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {availableHrRoles.map((hrRole) => (
                      <label
                        key={hrRole.value}
                        className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 bg-white p-3 hover:border-indigo-300"
                      >
                        <input
                          type="checkbox"
                          checked={hrRoles.includes(hrRole.value)}
                          onChange={(event) => {
                            setHrRoles((current) =>
                              event.target.checked
                                ? [...current, hrRole.value]
                                : current.filter(
                                    (value) => value !== hrRole.value
                                  )
                            );
                          }}
                          className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600"
                        />

                        <span>
                          <span className="block text-sm font-medium text-slate-800">
                            {hrRole.label}
                          </span>
                          <span className="mt-1 block text-xs text-slate-500">
                            {hrRole.description}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>

                  <p className="mt-3 text-xs text-slate-500">
                    Selected roles will be activated after CEO approval.
                  </p>
                </div>
              )}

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
                        New Annual CTC (₹){" "}
                        <span className="text-red-500">*</span>
                    </label>

                    <input
                        required
                        type="number"
                        min="1"
                        step="0.01"
                        value={annualCtc}
                        onChange={(event) => setAnnualCtc(event.target.value)}
                        placeholder="Enter revised annual CTC in rupees"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
                    />

                    <p className="mt-1 text-xs text-slate-500">Enter annual CTC in lakhs (e.g. 7 for 7 LPA)</p>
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
              View submitted requests and their approval status.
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
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Employee</th>
                  <th className="px-5 py-3">Designation Change</th>
                  <th className="px-5 py-3">New Annual CTC</th>
                  <th className="px-5 py-3">Effective Date</th>
                  <th className="px-5 py-3">Status</th>

                  {role === "ceo" && (
                    <th className="px-5 py-3">Actions</th>
                  )}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {promotions.map((promotion) => (
                  <tr key={promotion.id} className="hover:bg-slate-50">
                    <td className="px-5 py-4">
                      <p className="font-medium text-slate-900">
                        {promotion.employee?.first_name}{" "}
                        {promotion.employee?.last_name}
                      </p>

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
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
