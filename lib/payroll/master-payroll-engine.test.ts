import assert from "node:assert/strict";
import test from "node:test";
import { calculateMasterPayrollRow } from "./master-payroll-engine";

test("does not return a negative net payout when deductions exceed earnings", () => {
  const row = calculateMasterPayrollRow(
    {
      id: "employee-1",
      employee_id: "TEST-001",
      first_name: "Test",
      last_name: "Employee",
      joining_date: "2026-01-01",
      designation: null,
      bank_name: null,
      bank_account_number: null,
      ifsc_code: null,
      pan_number: null,
      uan_number: null,
      salary: 24_000,
      status: "active",
      work_location: "Hyderabad",
    },
    30,
    0,
    { advance: 50_000 },
    null,
    undefined,
    30
  );

  assert.equal(row.net_payout, 0);
  assert.match(row.remarks, /Deductions exceed current earnings/);
  assert.match(row.remarks, /HR review required/);
});
