import assert from "node:assert/strict";
import test from "node:test";
import { calculateStatutoryPreview } from "./statutory-preview";

test("previews capped employee and employer PF using the effective ceiling", () => {
  const beforeChange = calculateStatutoryPreview({
    payrollMonth: 8,
    payrollYear: 2026,
    monthlyCtc: 60_000,
    basic: 30_000,
    state: "Telangana",
  });
  const afterChange = calculateStatutoryPreview({
    payrollMonth: 9,
    payrollYear: 2026,
    monthlyCtc: 60_000,
    basic: 30_000,
    state: "Telangana",
  });
  const afterTransitionMonth = calculateStatutoryPreview({
    payrollMonth: 10,
    payrollYear: 2026,
    monthlyCtc: 60_000,
    basic: 30_000,
    state: "Telangana",
  });

  assert.equal(beforeChange.employeePf, 1_800);
  assert.equal(beforeChange.employerPf, 1_800);
  assert.equal(afterChange.employeePf, 2_360);
  assert.equal(afterChange.employerPf, 2_360);
  assert.equal(afterTransitionMonth.employeePf, 3_000);
  assert.equal(afterTransitionMonth.employerEps, 2_082.5);
});

test("previews Telangana PT at the requested boundaries only", () => {
  const calculate = (monthlyCtc: number, state: string) =>
    calculateStatutoryPreview({
      payrollMonth: 11,
      payrollYear: 2026,
      monthlyCtc,
      basic: monthlyCtc / 2,
      state,
    }).professionalTax;

  assert.equal(calculate(15_000, "Telangana"), 0);
  assert.equal(calculate(15_001, "Telangana"), 150);
  assert.equal(calculate(20_000, "Telangana"), 150);
  assert.equal(calculate(20_001, "Telangana"), 200);
});

test("estimates Telangana PT from a Hyderabad work location", () => {
  const preview = calculateStatutoryPreview({
    payrollMonth: 11,
    payrollYear: 2026,
    monthlyCtc: 30_000,
    basic: 15_000,
    workLocation: "Hyderabad, India",
  });

  assert.equal(preview.professionalTax, 200);
});

test("assumes Telangana for unknown locations but respects known other states", () => {
  const calculate = (state: string, workLocation: string) =>
    calculateStatutoryPreview({
      payrollMonth: 11,
      payrollYear: 2026,
      monthlyCtc: 30_000,
      basic: 15_000,
      state,
      workLocation,
    }).professionalTax;

  assert.equal(calculate("Karnataka", "Remote"), 200);
  assert.equal(calculate("Karnataka", "Bengaluru"), 0);
});

test("estimates progressive TDS across remaining tax-year months", () => {
  const november = calculateStatutoryPreview({
    payrollMonth: 11,
    payrollYear: 2026,
    monthlyCtc: 100_000,
    basic: 50_000,
    state: "Telangana",
  });
  const december = calculateStatutoryPreview({
    payrollMonth: 12,
    payrollYear: 2026,
    monthlyCtc: 100_000,
    basic: 50_000,
    state: "Telangana",
  });

  assert.ok(november.tds > 0);
  assert.ok(december.tds > november.tds);
});

test("reduces TDS preview by tax already deducted in the year", () => {
  const withoutPriorTax = calculateStatutoryPreview({
    payrollMonth: 11,
    payrollYear: 2026,
    monthlyCtc: 100_000,
    basic: 50_000,
  });
  const withPriorTax = calculateStatutoryPreview({
    payrollMonth: 11,
    payrollYear: 2026,
    monthlyCtc: 100_000,
    basic: 50_000,
    tdsAlreadyDeducted: 100_000,
  });

  assert.equal(withPriorTax.tds, 0);
  assert.ok(withoutPriorTax.tds > withPriorTax.tds);
});
