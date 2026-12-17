import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import {
  calculateMasterPayrollRow,
  calculateEmployeeLopDays,
  MasterPayrollEmployee,
  MasterPayrollAdjustments,
  RawAttendanceLog,
  RawLeaveRequest,
} from "@/lib/payroll/master-payroll-engine";

export const runtime = "nodejs";

const monthNames = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export async function POST(request: NextRequest) {
  try {
    const token = request.cookies.get("hrms_access_token")?.value;

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await verifyCognitoAccessToken(token);

    const body = await request.json();
    const { employeeId, month, year, additionalEarnings = [] } = body;

    if (!employeeId) {
      return NextResponse.json(
        { error: "Please select an employee" },
        { status: 400 }
      );
    }

    const payrollMonth = Number(month);
    const payrollYear = Number(year);

    if (
      !Number.isInteger(payrollMonth) ||
      payrollMonth < 1 ||
      payrollMonth > 12
    ) {
      return NextResponse.json(
        { error: "Invalid payroll month" },
        { status: 400 }
      );
    }

    if (!Number.isInteger(payrollYear)) {
      return NextResponse.json(
        { error: "Invalid payroll year" },
        { status: 400 }
      );
    }

    const now = new Date();
    const requestedPeriod = payrollYear * 12 + payrollMonth;
    const currentPeriod = now.getFullYear() * 12 + now.getMonth() + 1;

    if (requestedPeriod >= currentPeriod) {
      return NextResponse.json(
        {
          error:
            "Payroll can only be generated after the payroll month is completed. Current and future months are locked.",
        },
        { status: 400 }
      );
    }

    const requestedAdditionalEarnings = Array.isArray(additionalEarnings)
      ? additionalEarnings
      : [];

    let parsedIncentive = 0;
    let parsedArrears = 0;

    for (const earning of requestedAdditionalEarnings) {
      const amount = Number(earning?.amount) || 0;

      if (earning?.type === "Incentive" || earning?.type === "Bonus") {
        parsedIncentive += amount;
      } else if (earning?.type === "Compensation") {
        parsedArrears += amount;
      }
    }

    const monthName = monthNames[payrollMonth - 1];
    const daysInMonth = new Date(payrollYear, payrollMonth, 0).getDate();
    const monthStart =
      `${payrollYear}-${String(payrollMonth).padStart(2, "0")}-01`;
    const monthEnd =
      `${payrollYear}-${String(payrollMonth).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const profileResult = await client.query(
        `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
        [actorId]
      );

      if (!["hr", "ceo"].includes(profileResult.rows[0]?.role)) {
        throw Object.assign(new Error("Forbidden"), { statusCode: 403 });
      }

      // Load the employee using the existing HRMS employee ID.
      const employeeResult = await client.query(
        `SELECT
          id, employee_id, first_name, last_name, designation,
          joining_date::text AS joining_date, bank_name, bank_account_number, ifsc_code,
          pan_number, uan_number, salary, status, department_id,
          project_id, pf_eligible, esi_healthcare_eligible,
          pt_eligible, tds_eligible, exit_date::text AS exit_date
        FROM public.employees
        WHERE id = $1
        LIMIT 1`,
        [employeeId]
      );

      const employee = employeeResult.rows[0];

      if (!employee) {
        throw Object.assign(new Error("Employee not found."), {
          statusCode: 404,
        });
      }

      if (!employee.joining_date) {
        throw Object.assign(
          new Error("Employee joining date is missing."),
          { statusCode: 400 }
        );
      }

      const joiningDateString = String(employee.joining_date).slice(0, 10);
      const [joiningYear, joiningMonth] = joiningDateString
        .split("-")
        .map(Number);

      if (
        !Number.isInteger(joiningYear) ||
        !Number.isInteger(joiningMonth) ||
        joiningMonth < 1 ||
        joiningMonth > 12
      ) {
        throw Object.assign(
          new Error("Employee has an invalid joining date."),
          { statusCode: 400 }
        );
      }

      const joiningPeriod = joiningYear * 12 + joiningMonth;

      if (requestedPeriod < joiningPeriod) {
        throw Object.assign(
          new Error(
            `Payroll cannot be generated for ${monthName} ${payrollYear}. Employee joined in ${monthNames[joiningMonth - 1]} ${joiningYear}.`
          ),
          { statusCode: 400 }
        );
      }

      // Attendance records for the requested payroll period.
      const attendanceResult = await client.query(
        `SELECT employee_id, attendance_date::text AS attendance_date, status
         FROM public.attendance_logs
         WHERE employee_id = $1
           AND attendance_date >= $2
           AND attendance_date <= $3`,
        [employeeId, monthStart, monthEnd]
      );

      // Approved leave requests, including their leave type details.
      const leaveResult = await client.query(
        `SELECT
           lr.id, lr.employee_id, lr.start_date::text AS start_date, lr.end_date::text AS end_date,
           lr.total_days, lr.is_half_day, lr.status,
           CASE WHEN lt.id IS NULL THEN NULL
             ELSE jsonb_build_object(
               'id', lt.id,
               'name', lt.name,
               'code', lt.code,
               'is_paid', lt.is_paid
             )
           END AS leave_types
         FROM public.leave_requests lr
         LEFT JOIN public.leave_types lt ON lt.id = lr.leave_type_id
         WHERE lr.employee_id = $1
           AND lr.status = 'approved'
           AND lr.start_date <= $2
           AND lr.end_date >= $3`,
        [employeeId, monthEnd, monthStart]
      );

      // Preserve the old endpoint's all-calendar holiday lookup.
      const holidayResult = await client.query(
        `SELECT holiday_date::text AS holiday_date, is_working_day, is_optional
         FROM public.holidays
         WHERE holiday_date >= $1
           AND holiday_date <= $2`,
        [monthStart, monthEnd]
      );

      // Preserve DataStore.getWorkingSaturdays(year, month) behavior:
      // company-wide calendar only, working days only, Saturdays only.
      const workingSaturdayResult = await client.query(
        `SELECT holiday_date::text AS holiday_date
         FROM public.holidays
         WHERE holiday_date >= $1
           AND holiday_date <= $2
           AND is_working_day = true
           AND calendar_id IS NULL`,
        [monthStart, monthEnd]
      );

      const workingSaturdays = workingSaturdayResult.rows
        .map((row: { holiday_date: string | Date }) => {
          const date = String(row.holiday_date).slice(0, 10);
          return {
            date,
            day: Number(date.slice(8, 10)),
          };
        })
        .filter((item: { date: string; day: number }) => {
          if (!Number.isInteger(item.day)) return false;
          return new Date(`${item.date}T00:00:00`).getDay() === 6;
        })
        .map((item: { day: number }) => item.day)
        .sort((a: number, b: number) => a - b);

      const calculatedLopDays = calculateEmployeeLopDays(
        employeeId,
        attendanceResult.rows as RawAttendanceLog[],
        leaveResult.rows as RawLeaveRequest[],
        monthStart,
        monthEnd,
        {
          joiningDate: employee.joining_date,
          exitDate: employee.exit_date,
          holidays: holidayResult.rows,
          workingSaturdays,
        }
      );

      // Previous month's pending statutory contributions.
      const previousDate = new Date(payrollYear, payrollMonth - 2, 1);
      const previousMonth = previousDate.getMonth() + 1;
      const previousYear = previousDate.getFullYear();

      const previousPayslipResult = await client.query(
        `SELECT id, employee_id, pf_pending_amount, esi_pending_amount
         FROM public.payslips
         WHERE employee_id = $1
           AND payroll_month = $2
           AND payroll_year = $3
           AND is_current = true
         ORDER BY created_at DESC
         LIMIT 1`,
        [employeeId, previousMonth, previousYear]
      );

      const previousPayslip = previousPayslipResult.rows[0];
      const pendingPf = Number(previousPayslip?.pf_pending_amount || 0);
      const pendingEsi = Number(previousPayslip?.esi_pending_amount || 0);
      const pendingStatutory =
        pendingPf > 0 || pendingEsi > 0
          ? { pf: pendingPf, esi: pendingEsi }
          : undefined;

      // Use the current payslip as the adjustment baseline.
      const existingResult = await client.query(
        `SELECT *
         FROM public.payslips
         WHERE employee_id = $1
           AND payroll_month = $2
           AND payroll_year = $3
           AND is_current = true
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [employeeId, payrollMonth, payrollYear]
      );

      const existingPayslip = existingResult.rows[0] || null;

      // Never silently replace an approved or paid payroll record.
      if (
        existingPayslip &&
        (
          existingPayslip.approval_status === "approved" ||
          existingPayslip.paid_at ||
          existingPayslip.payment_status === "paid"
        )
      ) {
        throw Object.assign(
          new Error(
            "This payslip is already approved or paid. It cannot be regenerated."
          ),
          { statusCode: 409 }
        );
      }

      const empAdjustments: MasterPayrollAdjustments = {
        incentive:
          parsedIncentive > 0
            ? parsedIncentive
            : existingPayslip?.incentive
              ? Number(existingPayslip.incentive)
              : 0,
        arrears:
          parsedArrears > 0
            ? parsedArrears
            : existingPayslip?.compensation
              ? Number(existingPayslip.compensation)
              : 0,
        recoverPendingStatutory: Boolean(pendingStatutory),
      };

      // Keep the existing payroll engine and calculation rules unchanged.
      const row = calculateMasterPayrollRow(
        employee as MasterPayrollEmployee,
        daysInMonth,
        calculatedLopDays,
        empAdjustments,
        existingPayslip || undefined,
        pendingStatutory
      );

      const earningsBreakup = [
        { code: "BASIC", name: "Basic Salary", type: "earning", amount: row.basic },
        { code: "HRA", name: "House Rent Allowance", type: "earning", amount: row.hra },
        { code: "CONVEYANCE", name: "Conveyance Allowance", type: "earning", amount: row.conveyance },
        { code: "MEDICAL", name: "Medical Allowance", type: "earning", amount: row.medical_allowance },
        { code: "LTA", name: "Leave Travel Allowance", type: "earning", amount: row.leave_travel_allowance },
        { code: "EMPLOYER_PF", name: "Employer PF", type: "earning", amount: row.employer_pf },
        { code: "SPECIAL_ALLOWANCE", name: "Special Allowance", type: "earning", amount: row.special_allowance },
        ...(row.arrears > 0
          ? [{ code: "ARREARS", name: "Arrears of Salary", type: "earning", amount: row.arrears }]
          : []),
        ...(row.incentive > 0
          ? [{ code: "INCENTIVE", name: "Incentive", type: "earning", amount: row.incentive }]
          : []),
      ];

      const deductionsBreakup = [
        ...(row.pt > 0
          ? [{ code: "PT", name: "Professional Tax", type: "deduction", amount: row.pt }]
          : []),
        ...(row.epf > 0
          ? [{ code: "PF", name: "EPF", type: "deduction", amount: row.epf }]
          : []),
        ...(row.tds > 0
          ? [{ code: "TDS", name: "TDS", type: "deduction", amount: row.tds }]
          : []),
        ...(row.advance > 0
          ? [{ code: "ADVANCE", name: "Advance", type: "deduction", amount: row.advance }]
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
          ? [{ code: "REMARK", name: "Remarks", type: "remark", text: row.remarks }]
          : []),
      ];

      const isAbsentMonth = row.pay_days === 0;
      const pendingPfForAbsence =
        isAbsentMonth && employee.pf_eligible !== false ? row.epf : 0;
      const pendingEsiForAbsence =
        isAbsentMonth && row.esic_emp > 0 ? row.esic_emp : 0;

      const payslipRecord = {
        employee_id: employee.id,
        payroll_month: payrollMonth,
        payroll_year: payrollYear,
        month_name: monthName,
        working_days: row.working_days,
        present_days: row.pay_days,
        paid_leaves: 0,
        lop_days: row.lop_days,
        gross_salary: row.ctc + row.incentive + row.arrears,
        lop_deduction: row.loss_of_pay,
        total_earnings: row.ctc + row.incentive + row.arrears,
        total_deductions: row.total_deductions,
        net_salary: row.net_payout,
        pf_pending_amount: pendingPfForAbsence,
        esi_pending_amount: pendingEsiForAbsence,
        earnings_breakup: earningsBreakup,
        deductions_breakup: deductionsBreakup,
        payment_status: "processed",
        employer_pf: row.employer_pf,
        gratuity_provision:
          Math.round(((row.basic * 15) / (26 * 12)) * 100) / 100,
        incentive: row.incentive,
        bonus: 0,
        compensation: row.arrears,
      };

      let savedPayslip;

      if (existingPayslip) {
        // Retain the previous version for audit history.
        await client.query(
          `UPDATE public.payslips
           SET is_current = false
           WHERE id = $1 AND is_current = true`,
          [existingPayslip.id]
        );
      }

      const nextVersion = existingPayslip
        ? Number(existingPayslip.version_number || 1) + 1
        : 1;

      const insertResult = await client.query(
        `INSERT INTO public.payslips (
          employee_id, payroll_month, payroll_year, month_name,
          working_days, present_days, paid_leaves, lop_days,
          gross_salary, lop_deduction, total_earnings, total_deductions,
          net_salary, pf_pending_amount, esi_pending_amount,
          earnings_breakup, deductions_breakup, payment_status,
          employer_pf, gratuity_provision, incentive, bonus, compensation,
          version_number, is_current, generated_by
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,
          $16::jsonb,$17::jsonb,$18,$19,$20,$21,$22,$23,$24,true,$25
        )
        RETURNING *`,
        [
          payslipRecord.employee_id,
          payslipRecord.payroll_month,
          payslipRecord.payroll_year,
          payslipRecord.month_name,
          payslipRecord.working_days,
          payslipRecord.present_days,
          payslipRecord.paid_leaves,
          payslipRecord.lop_days,
          payslipRecord.gross_salary,
          payslipRecord.lop_deduction,
          payslipRecord.total_earnings,
          payslipRecord.total_deductions,
          payslipRecord.net_salary,
          payslipRecord.pf_pending_amount,
          payslipRecord.esi_pending_amount,
          JSON.stringify(payslipRecord.earnings_breakup),
          JSON.stringify(payslipRecord.deductions_breakup),
          payslipRecord.payment_status,
          payslipRecord.employer_pf,
          payslipRecord.gratuity_provision,
          payslipRecord.incentive,
          payslipRecord.bonus,
          payslipRecord.compensation,
          nextVersion,
          actorId,
        ]
      );

      savedPayslip = insertResult.rows[0];

      // Clear recovered statutory amounts in the same transaction.
      if (row.recovered_statutory && row.recovered_statutory > 0 && previousPayslip) {
        await client.query(
          `UPDATE public.payslips
           SET pf_pending_amount = 0, esi_pending_amount = 0
           WHERE id = $1`,
          [previousPayslip.id]
        );
      }

      // Notification failure must not fail payroll generation.
      await client.query("SAVEPOINT payroll_notification");
      try {
        await client.query(
          `INSERT INTO public.notifications (
             employee_id, title, message, type, is_read
           ) VALUES ($1, $2, $3, $4, $5)`,
          [
            employeeId,
            "Payslip Generated",
            `Your payslip for ${monthName} ${payrollYear} has been generated.`,
            "payslip",
            false,
          ]
        );
        await client.query("RELEASE SAVEPOINT payroll_notification");
      } catch (notificationError) {
        await client.query("ROLLBACK TO SAVEPOINT payroll_notification");
        await client.query("RELEASE SAVEPOINT payroll_notification");
        console.error(
          "[Individual Payroll Run] Notification non-blocking error:",
          notificationError
        );
      }

      return {
        savedPayslip,
        employee,
      };
    });

    return NextResponse.json({
      success: true,
      generatedCount: 1,
      payslips: [{
        ...result.savedPayslip,
        employee: result.employee,
      }],
    });
  } catch (error: unknown) {
    console.error("[Individual Payroll Run] Error:", error);

    const statusCode =
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      typeof error.statusCode === "number"
        ? error.statusCode
        : 500;

    const message =
      error instanceof Error
        ? error.message
        : "Failed to generate payroll";

    return NextResponse.json(
      { error: message },
      { status: statusCode }
    );
  }
}
