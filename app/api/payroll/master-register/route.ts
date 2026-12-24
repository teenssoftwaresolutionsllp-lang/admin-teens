import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { getRdsAttendanceReadiness } from "@/lib/payroll/rds-attendance-readiness";
import {
  calculateMasterPayrollRow,
  calculateRegisterTotals,
  calculateEmployeeLopDays,
  MasterPayrollEmployee,
  calculateEmployeePayrollDays,
  MasterPayrollRow,
  RawAttendanceLog,
  RawLeaveRequest,
} from "@/lib/payroll/master-payroll-engine";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH_NAMES = [
  "January", "February", "March", "April",
  "May", "June", "July", "August",
  "September", "October", "November", "December",
];

async function checkAdminAuth(
  request: NextRequest,
  callback: (client: any, actorId: string) => Promise<NextResponse>
) {
  const token = request.cookies.get("hrms_access_token")?.value;

  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await verifyCognitoAccessToken(token);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return withCognitoTransaction(token, async (client, actorId) => {
    const profileResult = await client.query(
      `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
      [actorId]
    );

    const role = profileResult.rows[0]?.role;

    if (!["ceo", "hr"].includes(role)) {
      return NextResponse.json(
        { error: "Forbidden: HR or CEO access required" },
        { status: 403 }
      );
    }

    return callback(client, actorId);
  });
}

export async function GET(request: NextRequest) {
  try {
    return await checkAdminAuth(request, async (client) => {
      const { searchParams } = new URL(request.url);
      const today = new Date();

      const currentMonth = today.getMonth() + 1;
      const currentYear = today.getFullYear();
      const currentPeriod = currentYear * 12 + currentMonth;

      const defaultMonth = currentMonth === 1 ? 12 : currentMonth - 1;
      const defaultYear = currentMonth === 1 ? currentYear - 1 : currentYear;

      const monthParam = searchParams.get("month");
      const yearParam = searchParams.get("year");

      const month = monthParam ? Number(monthParam) : defaultMonth;
      const year = yearParam ? Number(yearParam) : defaultYear;

      if (!Number.isInteger(month) || month < 1 || month > 12) {
        return NextResponse.json(
          { error: "Invalid month parameter" },
          { status: 400 }
        );
      }

      if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        return NextResponse.json(
          { error: "Invalid year parameter" },
          { status: 400 }
        );
      }

      const requestedPeriod = year * 12 + month;

      if (requestedPeriod >= currentPeriod) {
        return NextResponse.json(
          {
            error:
              "Payroll can only be opened or generated after the payroll month is completed. Current and future months are locked.",
          },
          { status: 400 }
        );
      }

      const daysInMonth = new Date(year, month, 0).getDate();
      const monthStart =
        `${year}-${String(month).padStart(2, "0")}-01`;
      const monthEnd =
        `${year}-${String(month).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;

      // 1. Eligible employees and department names.
      const employeeResult = await client.query(
        `SELECT
           e.id,
           e.employee_id,
           e.first_name,
           e.last_name,
           e.designation,
           e.joining_date,
           e.bank_name,
           e.bank_account_number,
           e.ifsc_code,
           e.pan_number,
           e.uan_number,
           e.salary,
           e.status,
           e.department_id,
           d.name AS department,
           e.project_id,
           e.retained_calendar_id,
           e.retained_shift_start_time,
           e.retained_shift_end_time,
           e.shift_type,
           e.pf_eligible,
           e.esi_healthcare_eligible,
           e.pt_eligible,
           e.tds_eligible,
           e.exit_date
         FROM public.employees e
         LEFT JOIN public.departments d ON d.id = e.department_id
         WHERE e.status = ANY($1::text[])
           AND e.joining_date <= $2::date
           AND (e.exit_date IS NULL OR e.exit_date >= $3::date)
         ORDER BY e.employee_id ASC`,
        [["active", "on_notice"], monthEnd, monthStart]
      );

      const employees = employeeResult.rows.map((emp: any) => ({
        ...emp,
        department: emp.department || "General",
      })) as MasterPayrollEmployee[];

      // 2. Existing payslips for this period.
      const payslipResult = await client.query(
        `SELECT *
         FROM public.payslips
         WHERE payroll_month = $1
           AND payroll_year = $2
           AND is_current = true`,
        [month, year]
      );

      const payslipsByEmployee = new Map<
        string,
        Record<string, unknown>
      >();

      for (const payslip of payslipResult.rows) {
        payslipsByEmployee.set(
          payslip.employee_id,
          payslip as Record<string, unknown>
        );
      }

      // 3. Resolve final attendance, pending days and employee calendars.
      const readiness = await getRdsAttendanceReadiness(
        client,
        employees,
        monthStart,
        monthEnd
      );

      const safeAttendanceLogs =
        readiness.finalAttendanceLogs as RawAttendanceLog[];
      const safeLeaveRequests =
        readiness.approvedLeaveRequests as RawLeaveRequest[];

      // 4. Calculate LOP using each employee's resolved calendar and pending dates.
      const lopDaysByEmployee = new Map<string, number>();

      for (const emp of employees) {
        const options = readiness.lopOptionsByEmployee.get(emp.id);
        const pendingDates =
          readiness.pendingDatesByEmployee.get(emp.id) ?? [];

        const empLop = calculateEmployeeLopDays(
          emp.id,
          safeAttendanceLogs,
          safeLeaveRequests,
          monthStart,
          monthEnd,
          {
            joiningDate: emp.joining_date,
            exitDate: emp.exit_date,
            holidays: options?.holidays ?? [],
            workingSaturdays: options?.workingSaturdays ?? [],
            workingDates: options?.workingDates ?? [],
            pendingDates,
          }
        );

        lopDaysByEmployee.set(emp.id, empLop);
      }

      // 7. Previous month's pending PF/ESI contributions.
      const prevDate = new Date(year, month - 2, 1);
      const prevMonth = prevDate.getMonth() + 1;
      const prevYear = prevDate.getFullYear();

      const prevPayslipResult = await client.query(
        `SELECT employee_id, pf_pending_amount, esi_pending_amount
         FROM public.payslips
         WHERE payroll_month = $1
           AND payroll_year = $2
           AND is_current = true`,
        [prevMonth, prevYear]
      );

      const pendingByEmployee = new Map<
        string,
        { pf: number; esi: number }
      >();

      for (const payslip of prevPayslipResult.rows) {
        const pf = Number(payslip.pf_pending_amount || 0);
        const esi = Number(payslip.esi_pending_amount || 0);

        if (pf > 0 || esi > 0) {
          pendingByEmployee.set(payslip.employee_id, { pf, esi });
        }
      }

      // 8. Calculate payroll rows using the existing payroll engine.
      const rows: MasterPayrollRow[] = employees.map((emp) => {
        const existingSlip = payslipsByEmployee.get(emp.id);
        const calculatedLop = lopDaysByEmployee.get(emp.id) ?? 0;
        const pendingStatutory = pendingByEmployee.get(emp.id);

        let adjustments;

        if (existingSlip) {
          const earningsBreakup = Array.isArray(
            existingSlip.earnings_breakup
          )
            ? existingSlip.earnings_breakup as Array<Record<string, unknown>>
            : [];

          const deductionsBreakup = Array.isArray(
            existingSlip.deductions_breakup
          )
            ? existingSlip.deductions_breakup as Array<Record<string, unknown>>
            : [];

          const arrearsItem = earningsBreakup.find(
            (item) => item.code === "ARREARS" || item.name === "Arrears"
          );

          const advanceItem = deductionsBreakup.find(
            (item) => item.code === "ADVANCE" || item.name === "Advance"
          );

          const tdsItem = deductionsBreakup.find(
            (item) => item.code === "TDS" || item.name === "TDS"
          );

          const remarkItem = deductionsBreakup.find(
            (item) => item.type === "remark" || item.code === "REMARK"
          );

          const hasRecoveredStatutory = deductionsBreakup.some(
            (item) => item.code === "STATUTORY_RECOVERY"
          );

          adjustments = {
            incentive: Number(existingSlip.incentive || 0),
            arrears: Number(arrearsItem?.amount || 0),
            advance: Number(advanceItem?.amount || 0),
            tds: Number(tdsItem?.amount || 0),
            lopDays:
              existingSlip.lop_days !== undefined &&
              Number(existingSlip.lop_days) > 0
                ? Number(existingSlip.lop_days)
                : calculatedLop,
            remarks: String(
              remarkItem?.text || existingSlip.remarks || ""
            ),
            recoverPendingStatutory: hasRecoveredStatutory,
          };
        }

        const employeeDaysInPeriod = calculateEmployeePayrollDays(
          emp.joining_date,
          emp.exit_date,
          monthStart,
          monthEnd
        );

        return calculateMasterPayrollRow(
          emp,
          daysInMonth,
          calculatedLop,
          adjustments,
          existingSlip,
          pendingStatutory,
          employeeDaysInPeriod,
          readiness.pendingDatesByEmployee.get(emp.id)?.length ?? 0
        );
      });

      const totals = calculateRegisterTotals(rows);
      const hasSavedRun = rows.some((row) => Boolean(row.payslip_id));

      return NextResponse.json({
        period: {
          month,
          year,
          monthName: MONTH_NAMES[month - 1],
          daysInMonth,
          startDate: monthStart,
          endDate: monthEnd,
        },
        hasSavedRun,
        employeeCount: rows.length,
        rows,
        totals,
      });
    });
  } catch (error) {
    console.error("[Master Register GET] Error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "An unexpected error occurred while loading master register.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    return await checkAdminAuth(request, async (client) => {
      const body = await request.json();

      const {
        employeeId,
        month,
        year,
        incentive,
        arrears,
        advance,
        tds,
        lopDays,
        remarks,
        recoverPendingStatutory,
      } = body;

      if (!employeeId || !month || !year) {
        return NextResponse.json(
          { error: "Employee ID, month, and year are required" },
          { status: 400 }
        );
      }

      // Fetch employee.
      const employeeResult = await client.query(
        `SELECT * FROM public.employees WHERE id = $1 LIMIT 1`,
        [employeeId]
      );

      const employee = employeeResult.rows[0];

      if (!employee) {
        return NextResponse.json(
          { error: "Employee not found" },
          { status: 404 }
        );
      }

      const daysInMonth = new Date(year, month, 0).getDate();

      // Previous month's pending statutory contributions.
      const prevDate = new Date(year, month - 2, 1);
      const prevMonth = prevDate.getMonth() + 1;
      const prevYear = prevDate.getFullYear();

      const prevSlipResult = await client.query(
        `SELECT pf_pending_amount, esi_pending_amount
         FROM public.payslips
         WHERE employee_id = $1
           AND payroll_month = $2
           AND payroll_year = $3
           AND is_current = true
         LIMIT 1`,
        [employeeId, prevMonth, prevYear]
      );

      const prevSlip = prevSlipResult.rows[0];

      const pendingStatutory = {
        pf: Number(prevSlip?.pf_pending_amount || 0),
        esi: Number(prevSlip?.esi_pending_amount || 0),
      };

      // Existing payslip for the selected month.
      const existingSlipResult = await client.query(
        `SELECT *
         FROM public.payslips
         WHERE employee_id = $1
           AND payroll_month = $2
           AND payroll_year = $3
           AND is_current = true
         LIMIT 1`,
        [employeeId, month, year]
      );

      const existingSlip = existingSlipResult.rows[0];

      const adjustments = {
        incentive:
          incentive !== undefined
            ? Number(incentive)
            : Number(existingSlip?.incentive || 0),
        arrears: arrears !== undefined ? Number(arrears) : 0,
        advance: advance !== undefined ? Number(advance) : 0,
        tds: tds !== undefined ? Number(tds) : 0,
        lopDays:
          lopDays !== undefined
            ? Number(lopDays)
            : Number(existingSlip?.lop_days || 0),
        remarks: remarks !== undefined ? String(remarks) : "",
        recoverPendingStatutory: Boolean(recoverPendingStatutory),
      };

      const row = calculateMasterPayrollRow(
        employee as MasterPayrollEmployee,
        daysInMonth,
        0,
        adjustments,
        existingSlip,
        pendingStatutory
      );

      // Preserve original behaviour: update an existing payslip only.
      if (existingSlip) {
        const earningsBreakup = [
          {
            code: "BASIC",
            name: "Basic Salary",
            type: "earning",
            amount: row.basic,
          },
          {
            code: "HRA",
            name: "House Rent Allowance",
            type: "earning",
            amount: row.hra,
          },
          {
            code: "CONVEYANCE",
            name: "Conveyance Allowance",
            type: "earning",
            amount: row.conveyance,
          },
          {
            code: "MEDICAL",
            name: "Medical Allowance",
            type: "earning",
            amount: row.medical_allowance,
          },
          {
            code: "LTA",
            name: "Leave Travel Allowance",
            type: "earning",
            amount: row.leave_travel_allowance,
          },
          {
            code: "EMPLOYER_PF",
            name: "Employer PF",
            type: "earning",
            amount: row.employer_pf,
          },
          {
            code: "SPECIAL_ALLOWANCE",
            name: "Special Allowance",
            type: "earning",
            amount: row.special_allowance,
          },
          ...(row.arrears > 0
            ? [{
                code: "ARREARS",
                name: "Arrears of Salary",
                type: "earning",
                amount: row.arrears,
              }]
            : []),
          ...(row.incentive > 0
            ? [{
                code: "INCENTIVE",
                name: "Incentive",
                type: "earning",
                amount: row.incentive,
              }]
            : []),
        ];

        const deductionsBreakup = [
          ...(row.pt > 0
            ? [{
                code: "PT",
                name: "Professional Tax",
                type: "deduction",
                amount: row.pt,
              }]
            : []),
          ...(row.epf > 0
            ? [{
                code: "PF",
                name: "EPF",
                type: "deduction",
                amount: row.epf,
              }]
            : []),
          ...(row.tds > 0
            ? [{
                code: "TDS",
                name: "TDS",
                type: "deduction",
                amount: row.tds,
              }]
            : []),
          ...(row.advance > 0
            ? [{
                code: "ADVANCE",
                name: "Advance",
                type: "deduction",
                amount: row.advance,
              }]
            : []),
          ...(row.other_deduction > 0
            ? [{
                code: "STATUTORY_RECOVERY",
                name: "Pending Statutory Recovery",
                type: "deduction",
                amount: row.other_deduction,
              }]
            : []),
          ...(row.remarks
            ? [{
                code: "REMARK",
                name: "Remarks",
                type: "remark",
                text: row.remarks,
              }]
            : []),
        ];

        await client.query(
          `UPDATE public.payslips
           SET working_days = $1,
               present_days = $2,
               lop_days = $3,
               gross_salary = $4,
               lop_deduction = $5,
               total_earnings = $6,
               total_deductions = $7,
               net_salary = $8,
               employer_pf = $9,
               incentive = $10,
               earnings_breakup = $11::jsonb,
               deductions_breakup = $12::jsonb
           WHERE id = $13`,
          [
            row.working_days,
            row.pay_days,
            row.lop_days,
            row.ctc + row.incentive + row.arrears,
            row.loss_of_pay,
            row.ctc + row.incentive + row.arrears,
            row.total_deductions,
            row.net_payout,
            row.employer_pf,
            row.incentive,
            JSON.stringify(earningsBreakup),
            JSON.stringify(deductionsBreakup),
            existingSlip.id,
          ]
        );

        // Clear previous pending balances only when recovery was requested.
        if (
          recoverPendingStatutory &&
          (pendingStatutory.pf > 0 || pendingStatutory.esi > 0)
        ) {
          await client.query(
            `UPDATE public.payslips
             SET pf_pending_amount = 0,
                 esi_pending_amount = 0
             WHERE employee_id = $1
               AND payroll_month = $2
               AND payroll_year = $3
               AND is_current = true`,
            [employeeId, prevMonth, prevYear]
          );
        }
      }

      return NextResponse.json({
        success: true,
        row,
      });
    });
  } catch (error) {
    console.error("[Master Register PATCH] Error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "An unexpected error occurred while updating adjustments.",
      },
      { status: 500 }
    );
  }
}
