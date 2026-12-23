import assert from "node:assert/strict";
import test from "node:test";
import {
  calculatePfContributions,
  calculateProfessionalTax,
  selectEffectiveStatutoryRule,
  StatutoryRuleError,
  type PfConfiguration,
  type PtTaxSlab,
  type StatutoryRuleVersion,
} from "./statutory";

const activeRule: StatutoryRuleVersion = {
  id: "rule-1",
  ruleFamily: "professional_tax",
  jurisdictionCode: "IN-TS",
  versionNumber: 1,
  effectiveFrom: "2026-04-01",
  effectiveTo: null,
  status: "active",
  officialSourceUrl: "https://example.gov.in/rule",
  sourceVerifiedAt: "2026-04-01T00:00:00.000Z",
  sourceVerifiedBy: "reviewer",
  approvedAt: "2026-04-01T00:00:00.000Z",
  approvedBy: "approver",
};

const telanganaSlabs: PtTaxSlab[] = [
  {
    ruleVersionId: activeRule.id,
    minMonthlySalaryPaise: 0,
    maxMonthlySalaryPaise: 1_500_001,
    taxAmountPaise: 0,
    salaryDefinition: "monthly_gross",
    frequency: "monthly",
    deductionMonth: null,
    excludedEmployeeCategories: [],
  },
  {
    ruleVersionId: activeRule.id,
    minMonthlySalaryPaise: 1_500_001,
    maxMonthlySalaryPaise: 2_000_001,
    taxAmountPaise: 15_000,
    salaryDefinition: "monthly_gross",
    frequency: "monthly",
    deductionMonth: null,
    excludedEmployeeCategories: [],
  },
  {
    ruleVersionId: activeRule.id,
    minMonthlySalaryPaise: 2_000_001,
    maxMonthlySalaryPaise: null,
    taxAmountPaise: 20_000,
    salaryDefinition: "monthly_gross",
    frequency: "monthly",
    deductionMonth: null,
    excludedEmployeeCategories: [],
  },
];

function professionalTaxAtRupees(monthlyRupees: number): number {
  return calculateProfessionalTax(
    {
      calculationDate: "2026-12-01",
      stateCode: "IN-TS",
      payrollMonth: 12,
      monthlySalaryByDefinition: { monthly_gross: monthlyRupees * 100 },
    },
    activeRule,
    telanganaSlabs
  );
}

test("selects exactly one active rule for an effective date", () => {
  const selected = selectEffectiveStatutoryRule(
    [activeRule],
    "professional_tax",
    "IN-TS",
    "2026-12-01"
  );
  assert.equal(selected.id, activeRule.id);
});

test("refuses to use draft or unverified statutory rules", () => {
  const draft = { ...activeRule, status: "draft" as const };
  assert.throws(
    () =>
      calculateProfessionalTax(
        {
          calculationDate: "2026-12-01",
          stateCode: "IN-TS",
          payrollMonth: 12,
          monthlySalaryByDefinition: { monthly_gross: 2_500_000 },
        },
        draft,
        telanganaSlabs
      ),
    StatutoryRuleError
  );

  const unverified = { ...activeRule, officialSourceUrl: null };
  assert.throws(
    () =>
      calculateProfessionalTax(
        {
          calculationDate: "2026-12-01",
          stateCode: "IN-TS",
          payrollMonth: 12,
          monthlySalaryByDefinition: { monthly_gross: 2_500_000 },
        },
        unverified,
        telanganaSlabs
      ),
    /verified official-source/
  );

  const insecureSource = { ...activeRule, officialSourceUrl: "http://example.gov.in/rule" };
  assert.throws(
    () =>
      calculateProfessionalTax(
        {
          calculationDate: "2026-12-01",
          stateCode: "IN-TS",
          payrollMonth: 12,
          monthlySalaryByDefinition: { monthly_gross: 2_500_000 },
        },
        insecureSource,
        telanganaSlabs
      ),
    /verified official-source/
  );

  const nonGovernmentSource = {
    ...activeRule,
    officialSourceUrl: "https://example.com/rule",
  };
  assert.throws(
    () =>
      calculateProfessionalTax(
        {
          calculationDate: "2026-12-01",
          stateCode: "IN-TS",
          payrollMonth: 12,
          monthlySalaryByDefinition: { monthly_gross: 2_500_000 },
        },
        nonGovernmentSource,
        telanganaSlabs
      ),
    /verified official-source/
  );
});

test("applies Telangana salary boundaries using paise and configured slabs", () => {
  assert.equal(professionalTaxAtRupees(15_000), 0);
  assert.equal(professionalTaxAtRupees(15_001), 15_000);
  assert.equal(professionalTaxAtRupees(20_000), 15_000);
  assert.equal(professionalTaxAtRupees(20_001), 20_000);
});

test("collects annual professional tax only in the configured month", () => {
  const annualSlab = {
    ...telanganaSlabs[2],
    frequency: "annual" as const,
    deductionMonth: 3,
  };
  const input = {
    calculationDate: "2026-12-01",
    stateCode: "IN-TS",
    payrollMonth: 12,
    monthlySalaryByDefinition: { monthly_gross: 2_500_000 },
  };
  assert.equal(calculateProfessionalTax(input, activeRule, [annualSlab]), 0);
  assert.equal(
    calculateProfessionalTax({ ...input, payrollMonth: 3 }, activeRule, [annualSlab]),
    20_000
  );
});

test("rejects overlapping rules and salary slabs", () => {
  assert.throws(
    () =>
      selectEffectiveStatutoryRule(
        [activeRule, { ...activeRule, id: "rule-2", versionNumber: 2 }],
        "professional_tax",
        "IN-TS",
        "2026-12-01"
      ),
    /Multiple active/
  );
  const overlappingSlabs = [
    ...telanganaSlabs,
    {
      ...telanganaSlabs[1],
      minMonthlySalaryPaise: 1_400_000,
      maxMonthlySalaryPaise: 1_600_000,
    },
  ];
  assert.throws(
    () =>
      calculateProfessionalTax(
        {
          calculationDate: "2026-12-01",
          stateCode: "IN-TS",
          payrollMonth: 12,
          monthlySalaryByDefinition: { monthly_gross: 1_500_100 },
        },
        activeRule,
        overlappingSlabs
      ),
    /slabs overlap/
  );
});

test("returns zero when the matching salary slab exempts an employee category", () => {
  const exemptSlabs = telanganaSlabs.map((slab, index) =>
    index === 2
      ? { ...slab, excludedEmployeeCategories: ["apprentice"] }
      : slab
  );
  assert.equal(
    calculateProfessionalTax(
      {
        calculationDate: "2026-12-01",
        stateCode: "IN-TS",
        payrollMonth: 12,
        employeeCategory: "apprentice",
        monthlySalaryByDefinition: { monthly_gross: 2_500_000 },
      },
      activeRule,
      exemptSlabs
    ),
    0
  );
});

const pfRule: StatutoryRuleVersion = {
  ...activeRule,
  id: "pf-rule-1",
  ruleFamily: "epf",
  jurisdictionCode: "IN",
};

const pfConfiguration: PfConfiguration = {
  entryWageCeilingPaise: 1_500_000,
  contributionWageCeilingPaise: 1_500_000,
  epsWageCeilingPaise: 1_500_000,
  employeeRateBps: 1_200,
  employerRateBps: 1_200,
  epsRateBps: 833,
  contributeOnFullWages: false,
  epsOnFullWages: false,
  roundingMode: "nearest_paise",
};

test("caps statutory PF wages and splits employer EPF/EPS without employee deduction", () => {
  const result = calculatePfContributions(
    {
      calculationDate: "2026-12-01",
      membershipStatus: "existing_member",
      pfWagesPaise: 3_000_000,
      epsEligible: true,
      voluntaryRateBps: 500,
    },
    pfRule,
    pfConfiguration
  );

  assert.equal(result.contributionWagesPaise, 1_500_000);
  assert.equal(result.employeeStatutoryPaise, 180_000);
  assert.equal(result.employeeVoluntaryPaise, 75_000);
  assert.equal(result.employeeTotalPaise, 255_000);
  assert.equal(result.employerTotalPaise, 180_000);
  assert.equal(result.employerEpsPaise, 124_950);
  assert.equal(result.employerEpfPaise, 55_050);
});

test("applies the joining wage eligibility threshold to new employees", () => {
  const result = calculatePfContributions(
    {
      calculationDate: "2026-12-01",
      membershipStatus: "new_employee",
      wagesAtJoiningPaise: 1_500_001,
      pfWagesPaise: 1_400_000,
      epsEligible: false,
    },
    pfRule,
    pfConfiguration
  );
  assert.equal(result.isApplicable, false);
  assert.equal(result.employeeTotalPaise, 0);
});
