import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-server";
import { getPendingFinalAttendanceForPayroll } from "@/lib/payroll/attendance-readiness";
import { requireHrPermission } from "@/lib/hr-permissions";
import { isStatutoryPreviewOnly } from "@/lib/payroll/statutory-preview";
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

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

async function checkAdminAuth() {
  const guard = await requireHrPermission("payroll.reports", "view");
  if (!guard.ok) {
    return {
      ok: false as const,
      error: guard.error,
      status: guard.status,
    };
  }

  return {
    ok: true as const,
    user: { id: guard.context.userId },
    role: guard.context.role,
    allowedDepartmentIds: guard.allowedDepartmentIds,
  };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await checkAdminAuth();

    if (!auth.ok) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const { searchParams } = new URL(request.url);
    const today = new Date();

    const currentMonth = today.getMonth() + 1;
    const currentYear = today.getFullYear();
    const currentPeriod = currentYear * 12 + currentMonth;

    // Default to the last completed month.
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

    // HR cannot open or run current or future months.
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

    const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;

    const monthEnd = `${year}-${String(month).padStart(2, "0")}-${String(
      daysInMonth
    ).padStart(2, "0")}`;

    const admin = await createAdminClient();

    // 1. Fetch eligible employees.
    const { data: employeeRows, error: empError } = await admin
      .from("employees")
      .select(`
        id,
        employee_id,
        first_name,
        last_name,
        designation,
        joining_date,
        bank_name,
        bank_account_number,
        ifsc_code,
        pan_number,
        uan_number,
        salary,
        status,
        state,
        work_location,
        department_id,
        department:departments(name),
        project_id,
        retained_project_id,
        retained_calendar_id,
        retained_shift_start_time,
        retained_shift_end_time,
        shift_type,
        pf_eligible,
        esi_healthcare_eligible,
        pt_eligible,
        tds_eligible,
        exit_date
      `)
      .in("status", ["active", "on_notice"])
      .lte("joining_date", monthEnd)
      .or(`exit_date.is.null,exit_date.gte.${monthStart}`)
      .order("employee_id", { ascending: true });

    if (empError) {
      console.error("[Master Register] Employee query error:", empError);

      return NextResponse.json(
        { error: "Failed to load employees" },
        { status: 500 }
      );
    }

    type RawEmployeeItem = Omit<MasterPayrollEmployee, "department"> & {
      department?: { name?: string | null } | string | null;
    };

    const employees = (employeeRows ?? []).map((emp) => {
      const e = emp as unknown as RawEmployeeItem;

      const deptName =
        typeof e.department === "object" && e.department !== null
          ? (e.department as { name?: string | null }).name || "General"
          : typeof e.department === "string"
            ? e.department
            : "General";

      return {
        ...e,
        department: deptName,
      };
    }) as MasterPayrollEmployee[];

    // 2. Fetch existing saved payslips for this period.
    const { data: payslipRows, error: payslipsError } = await admin
      .from("payslips")
      .select("*")
      .eq("payroll_month", month)
      .eq("payroll_year", year);

    if (payslipsError) {
      console.error("[Master Register] Payslip query error:", payslipsError);
    }

    const payslipsByEmployee = new Map<
      string,
      Record<string, unknown>
    >();

    for (const p of payslipRows ?? []) {
      payslipsByEmployee.set(
        p.employee_id,
        p as Record<string, unknown>
      );
    }

    const taxYearStart = month >= 4 ? year : year - 1;
    const { data: taxYearPayslips, error: taxYearPayslipsError } = await admin
      .from("payslips")
      .select(
        "employee_id, payroll_month, payroll_year, deductions_breakup, is_current"
      )
      .gte("payroll_year", taxYearStart)
      .lte("payroll_year", taxYearStart + 1)
      .eq("is_current", true);

    if (taxYearPayslipsError) {
      throw new Error(
        `Could not load tax-year TDS history: ${taxYearPayslipsError.message}`
      );
    }

    const selectedPeriod = year * 12 + month;
    const tdsAlreadyDeductedByEmployee = new Map<string, number>();
    for (const slip of taxYearPayslips ?? []) {
      const slipPeriod = Number(slip.payroll_year) * 12 + Number(slip.payroll_month);
      if (slipPeriod >= selectedPeriod) continue;

      const deductions = Array.isArray(slip.deductions_breakup)
        ? (slip.deductions_breakup as Array<Record<string, unknown>>)
        : [];
      const tdsAmount = deductions
        .filter((item) => item.code === "TDS" || item.name === "TDS")
        .reduce((sum, item) => {
          const amount = Number(item.amount || 0);
          return Number.isFinite(amount) && amount > 0 ? sum + amount : sum;
        }, 0);
      if (!slip.employee_id || tdsAmount <= 0) continue;
      tdsAlreadyDeductedByEmployee.set(
        slip.employee_id,
        (tdsAlreadyDeductedByEmployee.get(slip.employee_id) ?? 0) + tdsAmount
      );
    }

    // 3. Fetch approved leaves and manager-finalized attendance.
    const { data: leaveRequests, error: leaveError } = await admin
      .from("leave_requests")
      .select(`
        id,
        employee_id,
        start_date,
        end_date,
        total_days,
        is_half_day,
        status,
        leave_types ( id, name, code, is_paid )
      `)
      .eq("status", "approved")
      .lte("start_date", monthEnd)
      .gte("end_date", monthStart);

    if (leaveError) {
      throw new Error(
        `Could not load approved leave requests: ${leaveError.message}`
      );
    }

    const attendanceReadiness =
      await getPendingFinalAttendanceForPayroll({
        employees: employees.map((emp) => ({
          id: emp.id,
          employee_id: emp.employee_id,
          first_name: emp.first_name,
          last_name: emp.last_name,
          joining_date: emp.joining_date,
          exit_date: emp.exit_date,
          project_id: emp.project_id,
          retained_project_id: emp.retained_project_id,
          retained_calendar_id: emp.retained_calendar_id,
          retained_shift_start_time: emp.retained_shift_start_time,
          retained_shift_end_time: emp.retained_shift_end_time,
          shift_type: emp.shift_type,
        })),
        monthStart,
        monthEnd,
      });

    const safeAttendanceLogs =
      attendanceReadiness.finalAttendanceLogs as RawAttendanceLog[];

    const safeLeaveRequests =
      (leaveRequests ?? []) as RawLeaveRequest[];

    // Group pending dates by employee UUID.
    const pendingDatesByEmployee = new Map<string, string[]>();

    for (const item of attendanceReadiness.pendingAttendance) {
      const dates =
        pendingDatesByEmployee.get(item.employeeUuid) ?? [];

      dates.push(item.attendanceDate);

      pendingDatesByEmployee.set(item.employeeUuid, dates);
    }

    const pendingDaysByEmployee = new Map<string, number>();

    for (const [employeeId, dates] of pendingDatesByEmployee) {
      pendingDaysByEmployee.set(employeeId, dates.length);
    }

    // Calculate LOP using final attendance and employee-specific calendars.
    const lopDaysByEmployee = new Map<string, number>();

    for (const emp of employees) {
      const calendarOptions =
        attendanceReadiness.lopOptionsByEmployee.get(emp.id);

      const empLop = calculateEmployeeLopDays(
        emp.id,
        safeAttendanceLogs,
        safeLeaveRequests,
        monthStart,
        monthEnd,
        {
          joiningDate: emp.joining_date,
          exitDate: emp.exit_date,
          holidays: calendarOptions?.holidays ?? [],
          workingSaturdays:
            calendarOptions?.workingSaturdays ?? [],
          workingDates: calendarOptions?.workingDates ?? [],
          pendingDates: pendingDatesByEmployee.get(emp.id) ?? [],
        }
      );

      lopDaysByEmployee.set(emp.id, empLop);
    }

    // 4. Fetch previous month's pending PF/ESI contributions.
    const prevDate = new Date(year, month - 2, 1);
    const prevMonth = prevDate.getMonth() + 1;
    const prevYear = prevDate.getFullYear();

    const { data: prevPayslips } = await admin
      .from("payslips")
      .select("employee_id, pf_pending_amount, esi_pending_amount")
      .eq("payroll_month", prevMonth)
      .eq("payroll_year", prevYear);

    const pendingByEmployee = new Map<
      string,
      { pf: number; esi: number }
    >();

    for (const p of prevPayslips ?? []) {
      const pf = Number(p.pf_pending_amount || 0);
      const esi = Number(p.esi_pending_amount || 0);

      if (pf > 0 || esi > 0) {
        pendingByEmployee.set(p.employee_id, { pf, esi });
      }
    }

    // 5. Calculate rows for all employees.
    const rows: MasterPayrollRow[] = employees.map((emp) => {
      const existingSlip = payslipsByEmployee.get(emp.id);
      const calculatedLop = lopDaysByEmployee.get(emp.id) ?? 0;
      const pendingStatutory = pendingByEmployee.get(emp.id);
      const pendingDays = pendingDaysByEmployee.get(emp.id) ?? 0;

      // Extract saved adjustments from existing payslip if present.
      let adjustments;

      if (existingSlip) {
        const earningsBreakup = Array.isArray(
          existingSlip.earnings_breakup
        )
          ? (existingSlip.earnings_breakup as Array<
              Record<string, unknown>
            >)
          : [];

        const deductionsBreakup = Array.isArray(
          existingSlip.deductions_breakup
        )
          ? (existingSlip.deductions_breakup as Array<
              Record<string, unknown>
            >)
          : [];

        const arrearsItem = earningsBreakup.find(
          (b) => b.code === "ARREARS" || b.name === "Arrears"
        );

        const advanceItem = deductionsBreakup.find(
          (b) => b.code === "ADVANCE" || b.name === "Advance"
        );

        const tdsItem = deductionsBreakup.find(
          (b) => b.code === "TDS" || b.name === "TDS"
        );

        const remarkItem = deductionsBreakup.find(
          (b) => b.type === "remark" || b.code === "REMARK"
        );

        const hasRecoveredStatutory = deductionsBreakup.some(
          (b) => b.code === "STATUTORY_RECOVERY"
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

      const calendarOptions =
        attendanceReadiness.lopOptionsByEmployee.get(emp.id);

      // Attendance Reports working dates are the source of truth.
      const employeeDaysInPeriod = calculateEmployeePayrollDays(
        emp.joining_date,
        emp.exit_date,
        monthStart,
        monthEnd,
        {
          holidays: calendarOptions?.holidays ?? [],
          workingSaturdays:
            calendarOptions?.workingSaturdays ?? [],
          workingDates: calendarOptions?.workingDates ?? [],
        }
      );

      return calculateMasterPayrollRow(
        emp,
        daysInMonth,
        calculatedLop,
        adjustments,
        existingSlip,
        pendingStatutory,
        employeeDaysInPeriod,
        pendingDays,
        {
          payrollMonth: month,
          payrollYear: year,
          tdsAlreadyDeducted:
            tdsAlreadyDeductedByEmployee.get(emp.id) ?? 0,
        }
      );
    });

    // 6. Calculate register totals.
    const totals = calculateRegisterTotals(rows);

    const hasSavedRun = rows.some((r) => Boolean(r.payslip_id));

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
      statutoryPreviewOnly: isStatutoryPreviewOnly(),
      statutoryPreviewNotice:
        "Provisional only: PF assumes Basic wages and user-supplied caps; PT assumes Telangana when work location is missing or generic (such as On-site, Hybrid, or Remote), and is zero for a known other-state location; TDS uses the supplied new-regime slabs before deductions, rebate, surcharge, and cess. Advance and LOP remain zero unless approved recovery or attendance data applies. HR must verify these assumptions and rules before finalization.",
      employeeCount: rows.length,
      rows,
      totals,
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
    const auth = await checkAdminAuth();

    if (!auth.ok) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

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

    const admin = await createAdminClient();

    // Fetch employee.
    const { data: employee, error: empError } = await admin
      .from("employees")
      .select("*")
      .eq("id", employeeId)
      .single();

    if (empError || !employee) {
      return NextResponse.json(
        { error: "Employee not found" },
        { status: 404 }
      );
    }

    const daysInMonth = new Date(year, month, 0).getDate();

    const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;

    const monthEnd = `${year}-${String(month).padStart(2, "0")}-${String(
      daysInMonth
    ).padStart(2, "0")}`;

    // Recalculate attendance readiness for this employee.
    // Never trust pending-day values supplied by the browser.
    const attendanceReadiness =
      await getPendingFinalAttendanceForPayroll({
        employees: [
          {
            id: employee.id,
            employee_id: employee.employee_id,
            first_name: employee.first_name,
            last_name: employee.last_name,
            joining_date: employee.joining_date,
            exit_date: employee.exit_date,
            project_id: employee.project_id,
            retained_project_id: employee.retained_project_id,
            retained_calendar_id: employee.retained_calendar_id,
            retained_shift_start_time:
              employee.retained_shift_start_time,
            retained_shift_end_time:
              employee.retained_shift_end_time,
            shift_type: employee.shift_type,
          },
        ],
        monthStart,
        monthEnd,
      });

    const pendingDates = attendanceReadiness.pendingAttendance
      .filter((item) => item.employeeUuid === employee.id)
      .map((item) => item.attendanceDate);

    const pendingDays = pendingDates.length;

    const calendarOptions =
      attendanceReadiness.lopOptionsByEmployee.get(employee.id);

    const { data: leaveRequests, error: leaveError } = await admin
      .from("leave_requests")
      .select(`
        id,
        employee_id,
        start_date,
        end_date,
        total_days,
        is_half_day,
        status,
        leave_types ( id, name, code, is_paid )
      `)
      .eq("status", "approved")
      .lte("start_date", monthEnd)
      .gte("end_date", monthStart);

    if (leaveError) {
      throw new Error(
        `Could not load approved leave requests: ${leaveError.message}`
      );
    }

    const calculatedLop = calculateEmployeeLopDays(
      employee.id,
      attendanceReadiness.finalAttendanceLogs as RawAttendanceLog[],
      (leaveRequests ?? []) as RawLeaveRequest[],
      monthStart,
      monthEnd,
      {
        joiningDate: employee.joining_date,
        exitDate: employee.exit_date,
        holidays: calendarOptions?.holidays ?? [],
        workingSaturdays:
          calendarOptions?.workingSaturdays ?? [],
        workingDates: calendarOptions?.workingDates ?? [],
        pendingDates,
      }
    );

    const employeeDaysInPeriod = calculateEmployeePayrollDays(
      employee.joining_date,
      employee.exit_date,
      monthStart,
      monthEnd,
      {
        holidays: calendarOptions?.holidays ?? [],
        workingSaturdays:
          calendarOptions?.workingSaturdays ?? [],
        workingDates: calendarOptions?.workingDates ?? [],
      }
    );

    // Fetch previous month's pending statutory contributions.
    const prevDate = new Date(year, month - 2, 1);
    const prevMonth = prevDate.getMonth() + 1;
    const prevYear = prevDate.getFullYear();

    const { data: prevSlip } = await admin
      .from("payslips")
      .select("pf_pending_amount, esi_pending_amount")
      .eq("employee_id", employeeId)
      .eq("payroll_month", prevMonth)
      .eq("payroll_year", prevYear)
      .maybeSingle();

    const pendingStatutory = {
      pf: Number(prevSlip?.pf_pending_amount || 0),
      esi: Number(prevSlip?.esi_pending_amount || 0),
    };

    // Fetch existing payslip.
    const { data: existingSlip } = await admin
      .from("payslips")
      .select("*")
      .eq("employee_id", employeeId)
      .eq("payroll_month", month)
      .eq("payroll_year", year)
      .maybeSingle();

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
      calculatedLop,
      adjustments,
      existingSlip,
      pendingStatutory,
      employeeDaysInPeriod,
      pendingDays
    );

    // If payslip exists, update it.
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
          ? [
              {
                code: "ARREARS",
                name: "Arrears of Salary",
                type: "earning",
                amount: row.arrears,
              },
            ]
          : []),
        ...(row.incentive > 0
          ? [
              {
                code: "INCENTIVE",
                name: "Incentive",
                type: "earning",
                amount: row.incentive,
              },
            ]
          : []),
      ];

      const deductionsBreakup = [
        ...(row.pt > 0
          ? [
              {
                code: "PT",
                name: "Professional Tax",
                type: "deduction",
                amount: row.pt,
              },
            ]
          : []),
        ...(row.epf > 0
          ? [
              {
                code: "PF",
                name: "EPF",
                type: "deduction",
                amount: row.epf,
              },
            ]
          : []),
        ...(row.tds > 0
          ? [
              {
                code: "TDS",
                name: "TDS",
                type: "deduction",
                amount: row.tds,
              },
            ]
          : []),
        ...(row.advance > 0
          ? [
              {
                code: "ADVANCE",
                name: "Advance",
                type: "deduction",
                amount: row.advance,
              },
            ]
          : []),
        ...(row.other_deduction > 0
          ? [
              {
                code: "STATUTORY_RECOVERY",
                name: "Pending Statutory Recovery",
                type: "deduction",
                amount: row.other_deduction,
              },
            ]
          : []),
        ...(row.remarks
          ? [
              {
                code: "REMARK",
                name: "Remarks",
                type: "remark",
                text: row.remarks,
              },
            ]
          : []),
      ];

      await admin
        .from("payslips")
        .update({
          working_days: row.working_days,
          present_days: row.pay_days,
          lop_days: row.lop_days,
          gross_salary: row.ctc + row.incentive + row.arrears,
          lop_deduction: row.loss_of_pay,
          total_earnings: row.ctc + row.incentive + row.arrears,
          total_deductions: row.total_deductions,
          net_salary: row.net_payout,
          employer_pf: row.employer_pf,
          incentive: row.incentive,
          earnings_breakup: earningsBreakup,
          deductions_breakup: deductionsBreakup,
        })
        .eq("id", existingSlip.id);

      // If pending statutory was recovered, clear the previous month's balance.
      if (
        recoverPendingStatutory &&
        (pendingStatutory.pf > 0 || pendingStatutory.esi > 0)
      ) {
        await admin
          .from("payslips")
          .update({
            pf_pending_amount: 0,
            esi_pending_amount: 0,
          })
          .eq("employee_id", employeeId)
          .eq("payroll_month", prevMonth)
          .eq("payroll_year", prevYear);
      }
    }

    return NextResponse.json({
      success: true,
      row,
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
