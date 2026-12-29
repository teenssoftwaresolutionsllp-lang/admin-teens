export interface StatutoryPreviewInput {
  payrollMonth: number;
  payrollYear: number;
  monthlyCtc: number;
  basic: number;
  state?: string | null;
  workLocation?: string | null;
  tdsAlreadyDeducted?: number;
}

export interface StatutoryPreviewResult {
  employeePf: number;
  employerPf: number;
  employerEps: number;
  professionalTax: number;
  tds: number;
}

export function isStatutoryPreviewOnly(): boolean {
  return true;
}

const TAX_SLABS = [
  { upperLimitRupees: 400_000, rateBps: 0 },
  { upperLimitRupees: 800_000, rateBps: 500 },
  { upperLimitRupees: 1_200_000, rateBps: 1_000 },
  { upperLimitRupees: 1_600_000, rateBps: 1_500 },
  { upperLimitRupees: 2_000_000, rateBps: 2_000 },
  { upperLimitRupees: 2_400_000, rateBps: 2_500 },
  { upperLimitRupees: null, rateBps: 3_000 },
] as const;

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function getPreviewPfWageCeiling(input: StatutoryPreviewInput): number {
  const effectiveDate = "2026-09-17";
  const monthStart =
    `${input.payrollYear}-${String(input.payrollMonth).padStart(2, "0")}-01`;
  const daysInMonth = new Date(input.payrollYear, input.payrollMonth, 0).getDate();
  const monthEnd =
    `${input.payrollYear}-${String(input.payrollMonth).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;

  if (monthEnd < effectiveDate) return 15_000;
  if (monthStart >= effectiveDate) return 25_000;

  const daysBeforeChange = 16;
  const daysAfterChange = daysInMonth - daysBeforeChange;
  return round2(
    (15_000 * daysBeforeChange + 25_000 * daysAfterChange) / daysInMonth
  );
}

function isTelanganaEmployee(
  state?: string | null,
  workLocation?: string | null
): boolean {
  const normalizedState = state?.trim().toLowerCase();
  const normalizedLocation = workLocation?.trim().toLowerCase();
  const isTelangana =
    normalizedState?.includes("telangana") ||
    normalizedState === "ts" ||
    normalizedState === "tg" ||
    normalizedState === "in-ts" ||
    normalizedLocation?.includes("hyderabad") ||
    normalizedLocation?.includes("secunderabad");

  if (isTelangana) return true;
  if (
    !normalizedLocation ||
    [
      "on-site",
      "on site",
      "onsite",
      "hybrid",
      "remote",
      "india",
      "unknown",
      "n/a",
      "na",
      "not specified",
    ].includes(normalizedLocation)
  ) {
    return true;
  }
  if (
    normalizedState &&
    !["india", "in", "unknown", "n/a", "na", "not specified"].includes(
      normalizedState
    )
  ) {
    return false;
  }

  return true;
}

function calculateTaxBeforeReliefs(annualSalaryRupees: number): number {
  let taxRupees = 0;
  let lowerLimitRupees = 0;

  for (const slab of TAX_SLABS) {
    const upperLimit = slab.upperLimitRupees ?? annualSalaryRupees;
    const taxableInSlab = Math.max(
      0,
      Math.min(annualSalaryRupees, upperLimit) - lowerLimitRupees
    );
    taxRupees += taxableInSlab * (slab.rateBps / 10_000);
    if (annualSalaryRupees <= upperLimit) break;
    lowerLimitRupees = upperLimit;
  }

  return taxRupees;
}

function monthsRemainingInTaxYear(payrollMonth: number): number {
  return payrollMonth >= 4 ? 16 - payrollMonth : 4 - payrollMonth;
}

export function calculateStatutoryPreview(
  input: StatutoryPreviewInput
): StatutoryPreviewResult {
  if (
    !Number.isInteger(input.payrollMonth) ||
    input.payrollMonth < 1 ||
    input.payrollMonth > 12
  ) {
    throw new Error("Payroll month must be between 1 and 12.");
  }
  if (!Number.isInteger(input.payrollYear) || input.payrollYear < 2000) {
    throw new Error("Payroll year must be a valid calendar year.");
  }
  if (
    !Number.isFinite(input.monthlyCtc) ||
    input.monthlyCtc < 0 ||
    !Number.isFinite(input.basic) ||
    input.basic < 0
  ) {
    throw new Error("Payroll preview salary inputs must be non-negative amounts.");
  }

  const wageCeiling = getPreviewPfWageCeiling(input);
  const pfWages = Math.min(input.basic, wageCeiling);
  const employeePf = round2(pfWages * 0.12);
  const employerPf = round2(pfWages * 0.12);
  const employerEps = round2(pfWages * 0.0833);
  const professionalTax = isTelanganaEmployee(input.state, input.workLocation)
    ? input.monthlyCtc <= 15_000
      ? 0
      : input.monthlyCtc <= 20_000
        ? 150
        : 200
    : 0;

  const monthlyTaxableSalary = Math.max(0, input.monthlyCtc - employerPf);
  const projectedAnnualTax = calculateTaxBeforeReliefs(monthlyTaxableSalary * 12);
  const remainingTax = Math.max(
    0,
    projectedAnnualTax - Math.max(0, input.tdsAlreadyDeducted ?? 0)
  );
  const monthsRemaining = monthsRemainingInTaxYear(input.payrollMonth);

  return {
    employeePf,
    employerPf,
    employerEps,
    professionalTax,
    tds:
      monthsRemaining > 0
        ? round2(remainingTax / monthsRemaining)
        : 0,
  };
}
