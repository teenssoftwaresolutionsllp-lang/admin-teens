export type StatutoryRuleFamily = "epf" | "professional_tax";

export type StatutoryRuleStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "active"
  | "rejected"
  | "archived";

export interface StatutoryRuleVersion {
  id: string;
  ruleFamily: StatutoryRuleFamily;
  jurisdictionCode: string;
  versionNumber: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: StatutoryRuleStatus;
  officialSourceUrl: string | null;
  sourceVerifiedAt: string | null;
  sourceVerifiedBy: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
}

export class StatutoryRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StatutoryRuleError";
  }
}

function assertDate(value: string, name: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new StatutoryRuleError(`${name} must be an ISO date.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new StatutoryRuleError(`${name} is not a valid date.`);
  }
}

function assertNonNegativePaise(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new StatutoryRuleError(`${name} must be a non-negative integer number of paise.`);
  }
}

function assertRateBps(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 10_000) {
    throw new StatutoryRuleError(`${name} must be between 0 and 10000 basis points.`);
  }
}

export function assertApprovedActiveRule(
  rule: StatutoryRuleVersion,
  family: StatutoryRuleFamily,
  jurisdictionCode: string,
  calculationDate: string
): void {
  assertDate(calculationDate, "Calculation date");
  assertDate(rule.effectiveFrom, "Rule effective_from");
  if (rule.effectiveTo) assertDate(rule.effectiveTo, "Rule effective_to");

  if (rule.ruleFamily !== family || rule.jurisdictionCode !== jurisdictionCode) {
    throw new StatutoryRuleError("The statutory rule does not match the requested jurisdiction.");
  }
  if (rule.status !== "active") {
    throw new StatutoryRuleError("The statutory rule is not active.");
  }
  if (
    !rule.officialSourceUrl ||
    !/^https:\/\/(?:[a-z0-9-]+\.)*(?:gov\.in|nic\.in)(?:\/|$)/i.test(
      rule.officialSourceUrl
    ) ||
    !rule.sourceVerifiedAt ||
    !rule.sourceVerifiedBy ||
    !rule.approvedAt ||
    !rule.approvedBy
  ) {
    throw new StatutoryRuleError(
      "The statutory rule requires verified official-source evidence and approval before use."
    );
  }
  if (
    calculationDate < rule.effectiveFrom ||
    (rule.effectiveTo !== null && calculationDate > rule.effectiveTo)
  ) {
    throw new StatutoryRuleError("No approved statutory rule is effective on the calculation date.");
  }
}

export function selectEffectiveStatutoryRule<T extends StatutoryRuleVersion>(
  rules: T[],
  family: StatutoryRuleFamily,
  jurisdictionCode: string,
  calculationDate: string
): T {
  assertDate(calculationDate, "Calculation date");
  const matchingRules = rules.filter(
    (rule) =>
      rule.ruleFamily === family &&
      rule.jurisdictionCode === jurisdictionCode &&
      rule.status === "active" &&
      rule.effectiveFrom <= calculationDate &&
      (rule.effectiveTo === null || calculationDate <= rule.effectiveTo)
  );

  if (matchingRules.length !== 1) {
    throw new StatutoryRuleError(
      matchingRules.length === 0
        ? `No active ${family} rule is configured for ${jurisdictionCode} on ${calculationDate}.`
        : `Multiple active ${family} rules overlap for ${jurisdictionCode} on ${calculationDate}.`
    );
  }

  const rule = matchingRules[0];
  assertApprovedActiveRule(rule, family, jurisdictionCode, calculationDate);
  return rule;
}

export type PfMembershipStatus =
  | "existing_member"
  | "previous_member"
  | "new_employee"
  | "exempt";

export type ContributionRounding = "nearest_paise" | "nearest_rupee";

export interface PfRateSet {
  employeeRateBps: number;
  employerRateBps: number;
  epsRateBps: number;
}

export interface PfConfiguration extends PfRateSet {
  entryWageCeilingPaise: number;
  contributionWageCeilingPaise: number;
  epsWageCeilingPaise: number;
  contributeOnFullWages: boolean;
  epsOnFullWages: boolean;
  roundingMode: ContributionRounding;
}

export interface PfCalculationInput {
  calculationDate: string;
  membershipStatus: PfMembershipStatus;
  wagesAtJoiningPaise?: number;
  pfWagesPaise: number;
  epsEligible: boolean;
  voluntaryRateBps?: number;
  establishmentCode?: string | null;
}

export interface PfContributionResult {
  isApplicable: boolean;
  contributionWagesPaise: number;
  epsWagesPaise: number;
  employeeStatutoryPaise: number;
  employeeVoluntaryPaise: number;
  employeeTotalPaise: number;
  employerTotalPaise: number;
  employerEpsPaise: number;
  employerEpfPaise: number;
}

function roundContribution(
  wagesPaise: number,
  rateBps: number,
  roundingMode: ContributionRounding
): number {
  assertNonNegativePaise(wagesPaise, "Contribution wages");
  assertRateBps(rateBps, "Contribution rate");

  const wholeWageUnits = Math.floor(wagesPaise / 10_000);
  const remainderPaise = wagesPaise % 10_000;
  const partialNumerator = remainderPaise * rateBps;
  let amountPaise =
    wholeWageUnits * rateBps + Math.floor(partialNumerator / 10_000);
  if (partialNumerator % 10_000 >= 5_000) amountPaise += 1;

  if (roundingMode === "nearest_rupee") {
    amountPaise = Math.floor((amountPaise + 50) / 100) * 100;
  }
  if (!Number.isSafeInteger(amountPaise)) {
    throw new StatutoryRuleError("Calculated contribution exceeds the safe monetary range.");
  }
  return amountPaise;
}

function emptyPfResult(isApplicable: boolean): PfContributionResult {
  return {
    isApplicable,
    contributionWagesPaise: 0,
    epsWagesPaise: 0,
    employeeStatutoryPaise: 0,
    employeeVoluntaryPaise: 0,
    employeeTotalPaise: 0,
    employerTotalPaise: 0,
    employerEpsPaise: 0,
    employerEpfPaise: 0,
  };
}

export function calculatePfContributions(
  input: PfCalculationInput,
  rule: StatutoryRuleVersion,
  configuration: PfConfiguration,
  establishmentRates: Record<string, PfRateSet> = {}
): PfContributionResult {
  assertApprovedActiveRule(rule, "epf", "IN", input.calculationDate);
  assertNonNegativePaise(input.pfWagesPaise, "PF wages");
  assertNonNegativePaise(configuration.entryWageCeilingPaise, "PF entry wage ceiling");
  assertNonNegativePaise(
    configuration.contributionWageCeilingPaise,
    "PF contribution wage ceiling"
  );
  assertNonNegativePaise(configuration.epsWageCeilingPaise, "EPS wage ceiling");

  const applicable =
    input.membershipStatus === "existing_member" ||
    input.membershipStatus === "previous_member" ||
    (input.membershipStatus === "new_employee" &&
      input.wagesAtJoiningPaise !== undefined &&
      input.wagesAtJoiningPaise <= configuration.entryWageCeilingPaise);

  if (input.membershipStatus === "new_employee") {
    if (input.wagesAtJoiningPaise === undefined) {
      throw new StatutoryRuleError("Wages at joining are required to determine PF eligibility.");
    }
    assertNonNegativePaise(input.wagesAtJoiningPaise, "Wages at joining");
  }
  if (!applicable || input.membershipStatus === "exempt") {
    return emptyPfResult(false);
  }

  const voluntaryRateBps = input.voluntaryRateBps ?? 0;
  assertRateBps(voluntaryRateBps, "Voluntary PF rate");
  const rates = input.establishmentCode
    ? establishmentRates[input.establishmentCode]
    : configuration;
  if (!rates) {
    throw new StatutoryRuleError(
      `No PF contribution rates are configured for establishment ${input.establishmentCode}.`
    );
  }
  assertRateBps(rates.employeeRateBps, "Employee PF rate");
  assertRateBps(rates.employerRateBps, "Employer PF rate");
  assertRateBps(rates.epsRateBps, "EPS rate");
  if (
    configuration.roundingMode !== "nearest_paise" &&
    configuration.roundingMode !== "nearest_rupee"
  ) {
    throw new StatutoryRuleError("Unsupported statutory contribution rounding mode.");
  }

  const contributionWagesPaise = configuration.contributeOnFullWages
    ? input.pfWagesPaise
    : Math.min(input.pfWagesPaise, configuration.contributionWageCeilingPaise);
  const epsWagesPaise = input.epsEligible
    ? configuration.epsOnFullWages
      ? input.pfWagesPaise
      : Math.min(input.pfWagesPaise, configuration.epsWageCeilingPaise)
    : 0;
  const employeeStatutoryPaise = roundContribution(
    contributionWagesPaise,
    rates.employeeRateBps,
    configuration.roundingMode
  );
  const employeeVoluntaryPaise = roundContribution(
    contributionWagesPaise,
    voluntaryRateBps,
    configuration.roundingMode
  );
  const employerTotalPaise = roundContribution(
    contributionWagesPaise,
    rates.employerRateBps,
    configuration.roundingMode
  );
  const employerEpsPaise = roundContribution(
    epsWagesPaise,
    rates.epsRateBps,
    configuration.roundingMode
  );
  if (employerEpsPaise > employerTotalPaise) {
    throw new StatutoryRuleError("EPS contribution cannot exceed the employer contribution.");
  }

  const employeeTotalPaise = employeeStatutoryPaise + employeeVoluntaryPaise;
  if (!Number.isSafeInteger(employeeTotalPaise)) {
    throw new StatutoryRuleError("Calculated employee contribution exceeds the safe monetary range.");
  }

  return {
    isApplicable: true,
    contributionWagesPaise,
    epsWagesPaise,
    employeeStatutoryPaise,
    employeeVoluntaryPaise,
    employeeTotalPaise,
    employerTotalPaise,
    employerEpsPaise,
    employerEpfPaise: employerTotalPaise - employerEpsPaise,
  };
}

export type PtSalaryDefinition =
  | "monthly_gross"
  | "monthly_basic"
  | "monthly_ctc"
  | "pf_wages"
  | "custom";

export interface PtTaxSlab {
  ruleVersionId: string;
  minMonthlySalaryPaise: number;
  maxMonthlySalaryPaise: number | null;
  taxAmountPaise: number;
  salaryDefinition: PtSalaryDefinition;
  frequency: "monthly" | "annual";
  deductionMonth: number | null;
  excludedEmployeeCategories: string[];
}

export interface PtCalculationInput {
  calculationDate: string;
  stateCode: string;
  payrollMonth: number;
  employeeCategory?: string | null;
  monthlySalaryByDefinition: Partial<Record<PtSalaryDefinition, number>>;
}

export function calculateProfessionalTax(
  input: PtCalculationInput,
  rule: StatutoryRuleVersion,
  slabs: PtTaxSlab[]
): number {
  assertApprovedActiveRule(rule, "professional_tax", input.stateCode, input.calculationDate);
  if (!Number.isInteger(input.payrollMonth) || input.payrollMonth < 1 || input.payrollMonth > 12) {
    throw new StatutoryRuleError("Payroll month must be between 1 and 12.");
  }

  const matchingSlabs = slabs
    .filter((slab) => slab.ruleVersionId === rule.id)
    .filter((slab) => {
      const salary = input.monthlySalaryByDefinition[slab.salaryDefinition];
      if (salary === undefined) return false;
      assertNonNegativePaise(salary, `${slab.salaryDefinition} PT salary`);
      return (
        salary >= slab.minMonthlySalaryPaise &&
        (slab.maxMonthlySalaryPaise === null || salary < slab.maxMonthlySalaryPaise)
      );
    });

  if (matchingSlabs.length > 1) {
    throw new StatutoryRuleError("Professional tax salary slabs overlap.");
  }
  if (matchingSlabs.length === 0) {
    throw new StatutoryRuleError(
      `No professional tax salary slab matches ${input.stateCode} for this employee and payroll period.`
    );
  }

  const slab = matchingSlabs[0];
  if (
    input.employeeCategory &&
    slab.excludedEmployeeCategories.includes(input.employeeCategory)
  ) {
    return 0;
  }
  assertNonNegativePaise(slab.taxAmountPaise, "Professional tax amount");
  if (
    slab.frequency === "annual" &&
    (!Number.isInteger(slab.deductionMonth) ||
      slab.deductionMonth! < 1 ||
      slab.deductionMonth! > 12)
  ) {
    throw new StatutoryRuleError("Annual professional tax slabs require a valid deduction month.");
  }
  if (slab.frequency === "annual" && slab.deductionMonth !== input.payrollMonth) {
    return 0;
  }
  return slab.taxAmountPaise;
}
