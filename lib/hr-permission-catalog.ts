export const HR_SPECIALIZATIONS = [
  "recruitment",
  "onboarding",
  "attendance",
  "leave",
  "payroll",
  "employee_management",
] as const;

export type HrSpecialization = (typeof HR_SPECIALIZATIONS)[number];

export const HR_ACTIONS = [
  "view",
  "create",
  "edit",
  "delete",
  "submit",
  "review",
  "approve",
  "reject",
  "export",
  "configure",
  "execute",
] as const;

export type HrAction = (typeof HR_ACTIONS)[number];

export const APPROVAL_OR_SENSITIVE_ACTIONS = new Set<HrAction>([
  "approve",
  "reject",
  "delete",
  "export",
  "configure",
  "execute",
]);

export interface HrModuleDefinition {
  module: string;
  specialization: HrSpecialization;
  label: string;
  description: string;
  actions: readonly HrAction[];
}

export const HR_SPECIALIZATION_LABELS: Record<
  HrSpecialization,
  { label: string; description: string }
> = {
  recruitment: {
    label: "Recruitment HR",
    description:
      "Job requisitions, candidate pipeline, interviews, and offer generation",
  },
  onboarding: {
    label: "Onboarding HR",
    description:
      "Offer acceptance, onboarding links, document verification, and joining conversion",
  },
  attendance: {
    label: "Attendance HR",
    description:
      "Daily attendance monitoring, regularizations, shift setup, and payroll handover",
  },
  leave: {
    label: "Leave Management HR",
    description:
      "Leave applications, balances, policies, restorations, and approvals",
  },
  payroll: {
    label: "Payroll HR",
    description:
      "Salary structures, employee assignments, payroll runs, payslips, and statutory registers",
  },
  employee_management: {
    label: "Employee Management HR",
    description:
      "Employee directory, profiles, documents, lifecycle, and employee reports",
  },
};

export const HR_PERMISSION_CATALOG: readonly HrModuleDefinition[] = [
  // A. Recruitment HR
  {
    module: "recruitment.requisitions",
    specialization: "recruitment",
    label: "Job Requisitions & Openings",
    description: "Manage job openings and requisition requests",
    actions: ["view", "create", "edit", "approve", "reject"],
  },
  {
    module: "recruitment.candidates",
    specialization: "recruitment",
    label: "Candidate & Application Management",
    description: "Track applicants, resumes, and shortlisting",
    actions: ["view", "create", "edit", "delete", "export"],
  },
  {
    module: "recruitment.interviews",
    specialization: "recruitment",
    label: "Interview Scheduling & Feedback",
    description: "Schedule interviews and record panel feedback",
    actions: ["view", "create", "edit", "review"],
  },
  {
    module: "recruitment.offers",
    specialization: "recruitment",
    label: "Recruitment Offer Generation",
    description: "Prepare, approve, and send recruitment offers",
    actions: ["view", "create", "approve", "execute"],
  },
  {
    module: "recruitment.reports",
    specialization: "recruitment",
    label: "Recruitment Reports",
    description: "View and export hiring funnel reports",
    actions: ["view", "export"],
  },

  // B. Onboarding HR
  {
    module: "onboarding.candidates",
    specialization: "onboarding",
    label: "Selected Candidates & Add Employee",
    description: "View selected candidates and move them to Add Employee",
    actions: ["view", "create", "edit", "submit"],
  },
  {
    module: "onboarding.offers",
    specialization: "onboarding",
    label: "Offer Letters & Acceptance",
    description: "View/create offer letters; Execute = Send Offer Email to candidate",
    actions: ["view", "create", "execute"],
  },
  {
    module: "onboarding.links",
    specialization: "onboarding",
    label: "Onboarding Links",
    description: "Execute = Send or resend candidate onboarding links",
    actions: ["view", "execute"],
  },
  {
    module: "onboarding.documents",
    specialization: "onboarding",
    label: "Document Verification",
    description: "Review, approve, or reject submitted onboarding documents",
    actions: ["view", "review", "approve", "reject"],
  },
  {
    module: "onboarding.joining",
    specialization: "onboarding",
    label: "Joining Formalities & Conversion",
    description: "Execute = Send joining letter & convert candidates on joining date",
    actions: ["view", "edit", "execute"],
  },

  // C. Attendance HR
  {
    module: "attendance.logs",
    specialization: "attendance",
    label: "Daily Attendance & Corrections",
    description: "Monitor punches, discrepancies, and attendance corrections",
    actions: ["view", "edit"],
  },
  {
    module: "attendance.regularization",
    specialization: "attendance",
    label: "Attendance Regularization",
    description: "Review, approve, or reject regularization requests",
    actions: ["view", "review", "approve", "reject"],
  },
  {
    module: "attendance.shifts",
    specialization: "attendance",
    label: "Shift & Attendance Configuration",
    description: "Configure shifts, grace periods, and attendance rules",
    actions: ["view", "configure"],
  },
  {
    module: "attendance.reports",
    specialization: "attendance",
    label: "Monthly Attendance Reports",
    description: "View and export monthly attendance summaries",
    actions: ["view", "export"],
  },
  {
    module: "attendance.handover",
    specialization: "attendance",
    label: "Payroll Attendance Handover",
    description: "Verify attendance readiness and submit payroll handover",
    actions: ["view", "submit"],
  },

  // D. Leave Management HR
  {
    module: "leave.requests",
    specialization: "leave",
    label: "Leave Applications & Records",
    description: "View leave requests and approve/reject when authorized",
    actions: ["view", "create", "approve", "reject"],
  },
  {
    module: "leave.balances",
    specialization: "leave",
    label: "Leave Balances & Restorations",
    description: "Monitor leave balances and apply corrections/restorations",
    actions: ["view", "edit"],
  },
  {
    module: "leave.policies",
    specialization: "leave",
    label: "Leave Policy & Configuration",
    description: "Configure leave types and accrual rules",
    actions: ["view", "configure"],
  },
  {
    module: "leave.reports",
    specialization: "leave",
    label: "Leave Reports",
    description: "View and export leave utilization reports",
    actions: ["view", "export"],
  },

  // E. Payroll HR
  {
    module: "payroll.components",
    specialization: "payroll",
    label: "Salary Structure & Components",
    description: "View and configure salary heads and templates",
    actions: ["view", "create", "edit", "configure"],
  },
  {
    module: "payroll.assignments",
    specialization: "payroll",
    label: "Employee Salary Assignments",
    description: "View and update individual employee salary structures",
    actions: ["view", "edit"],
  },
  {
    module: "payroll.runs",
    specialization: "payroll",
    label: "Payroll Processing & Verification",
    description: "Review and execute monthly payroll runs",
    actions: ["view", "review", "execute"],
  },
  {
    module: "payroll.payslips",
    specialization: "payroll",
    label: "Payslip Generation",
    description: "View, generate, and export employee payslips",
    actions: ["view", "execute", "export"],
  },
  {
    module: "payroll.statutory",
    specialization: "payroll",
    label: "Statutory Deductions (PF/ESI/PT/TDS)",
    description: "View and configure statutory compliance settings",
    actions: ["view", "configure"],
  },
  {
    module: "payroll.reports",
    specialization: "payroll",
    label: "Payroll Reports & Master Registers",
    description: "View and export payroll registers and compliance reports",
    actions: ["view", "export"],
  },

  // F. Employee Management HR
  {
    module: "employees.directory",
    specialization: "employee_management",
    label: "Employee Directory",
    description: "View and export employee directory records",
    actions: ["view", "export"],
  },
  {
    module: "employees.profiles",
    specialization: "employee_management",
    label: "Employee Profile Management",
    description: "View, create, and edit employee profiles and designations",
    actions: ["view", "create", "edit"],
  },
  {
    module: "employees.documents",
    specialization: "employee_management",
    label: "Employee Documents",
    description: "View, upload, and delete employee documents",
    actions: ["view", "create", "delete"],
  },
  {
    module: "employees.lifecycle",
    specialization: "employee_management",
    label: "Employee Lifecycle & Status",
    description: "Manage probation, notice period, and employment status",
    actions: ["view", "edit"],
  },
  {
    module: "employees.reports",
    specialization: "employee_management",
    label: "Employee Reports",
    description: "View and export headcount and lifecycle reports",
    actions: ["view", "export"],
  },
] as const;

export const VALID_MODULES = new Set(
  HR_PERMISSION_CATALOG.map((item) => item.module)
);

export function permissionKey(module: string, action: HrAction): string {
  return `${module}:${action}`;
}

export function isValidModuleAction(module: string, action: string): boolean {
  const def = HR_PERMISSION_CATALOG.find((item) => item.module === module);
  if (!def) return false;
  return (def.actions as readonly string[]).includes(action);
}

const MODULE_ACTION_LABELS: Record<string, string> = {
  "onboarding.offers:execute": "Execute (Send Offer Email)",
  "onboarding.links:execute": "Execute (Send Link)",
  "onboarding.joining:execute": "Execute (Joining Letter / Convert)",
  "onboarding.candidates:submit": "Submit (Move to Add Employee)",
  "payroll.runs:execute": "Execute (Run Payroll)",
  "payroll.payslips:execute": "Execute (Generate Payslips)",
  "recruitment.offers:execute": "Execute (Send Offer)",
};

export function formatModuleActionLabel(
  module: string,
  action: HrAction
): string {
  return MODULE_ACTION_LABELS[`${module}:${action}`] ?? action;
}
