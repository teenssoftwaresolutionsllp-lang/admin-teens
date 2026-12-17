import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import {
  calculateEmployeeLopDays,
  calculateEmployeePayrollDays,
  calculateMasterPayrollRow,
  calculateRegisterTotals,
} from "@/lib/payroll/master-payroll-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function httpError(message: string, statusCode: number) {
  return Object.assign(new Error(message), { statusCode });
}

export async function POST(request: NextRequest) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return NextResponse.json(
      { success: false, error: "Authentication required" },
      { status: 401 }
    );
  }

  try {
    await verifyCognitoAccessToken(accessToken);
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid or expired session" },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const { month, year, adjustments = {} } = body as {
      month: number;
      year: number;
      adjustments?: Record<string, Record<string, any>>;
    };

    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw httpError("Invalid payroll month", 400);
    }

    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw httpError("Invalid payroll year", 400);
    }

    const now = new Date();
    const currentPeriod = year * 12 + month;
    const currentMonth = now.getFullYear() * 12 + (now.getMonth() + 1);

    if (currentPeriod >= currentMonth) {
      throw httpError(
        "Payroll can only be generated for completed months",
        400
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const role = profileResult.rows[0]?.role;

        if (role !== "hr" && role !== "ceo") {
          throw httpError("Access denied", 403);
        }

        const monthStart = new Date(
          Date.UTC(year, month - 1, 1)
        );
        const monthEnd = new Date(
          Date.UTC(year, month, 0)
        );
        const monthStartText = `${year}-${String(month).padStart(2, "0")}-01`;
        const monthEndText = `${year}-${String(month).padStart(2, "0")}-${String(
          monthEnd.getUTCDate()
        ).padStart(2, "0")}`;

        const daysInMonth = monthEnd.getUTCDate();
        const monthName = new Date(
          Date.UTC(year, month - 1, 1)
        ).toLocaleString("en-US", { month: "long", timeZone: "UTC" });

        const previousDate = new Date(Date.UTC(year, month - 2, 1));
        const previousMonth = previousDate.getUTCMonth() + 1;
        const previousYear = previousDate.getUTCFullYear();

        // Lock eligible employees so two concurrent payroll runs cannot
        // create competing current payslip versions for the same employees.
        const employeeResult = await client.query(
          `SELECT
             id,
             employee_id,
             first_name,
             last_name,
             designation,
             joining_date::text AS joining_date,
             bank_name,
             bank_account_number,
             ifsc_code,
             pan_number,
             uan_number,
             salary,
             status,
             department_id,
             project_id,
             pf_eligible,
             esi_healthcare_eligible,
             pt_eligible,
             tds_eligible,
             exit_date::text AS exit_date
           FROM public.employees
           WHERE status = ANY($1::text[])
             AND joining_date <= $2::date
             AND (exit_date IS NULL OR exit_date >= $3::date)
           ORDER BY employee_id ASC
           FOR UPDATE`,
          [["active", "on_notice"], monthEndText, monthStartText]
        );

        const employees = employeeResult.rows;

        if (employees.length === 0) {
          throw httpError(
            "No eligible employees found for this payroll period",
            400
          );
        }

        const employeeIds = employees.map((employee) => employee.id);

        // Only the current version of the previous month's payslip can
        // contribute pending statutory balances.
        const previousPayslipsResult = await client.query(
          `SELECT
             id,
             employee_id,
             pf_pending_amount,
             esi_pending_amount
           FROM public.payslips
           WHERE payroll_month = $1
             AND payroll_year = $2
             AND is_current = true`,
          [previousMonth, previousYear]
        );

        const previousPayslipByEmployee = new Map<string, any>();

        for (const slip of previousPayslipsResult.rows) {
          previousPayslipByEmployee.set(slip.employee_id, slip);
        }

        const pendingByEmployee = new Map<string, any>();

        for (const slip of previousPayslipsResult.rows) {
          const pendingPf = Number(slip.pf_pending_amount || 0);
          const pendingEsi = Number(slip.esi_pending_amount || 0);

          if (pendingPf > 0 || pendingEsi > 0) {
            pendingByEmployee.set(slip.employee_id, {
              pf_pending_amount: pendingPf,
              esi_pending_amount: pendingEsi,
            });
          }
        }

        // Lock and inspect every current payslip before changing any version.
        const existingPayslipsResult = await client.query(
          `SELECT *
           FROM public.payslips
           WHERE payroll_month = $1
             AND payroll_year = $2
             AND employee_id = ANY($3::uuid[])
             AND is_current = true
           FOR UPDATE`,
          [month, year, employeeIds]
        );

        const existingPayslipByEmployee = new Map<string, any>();

        for (const slip of existingPayslipsResult.rows) {
          existingPayslipByEmployee.set(slip.employee_id, slip);
        }

        // Never replace an approved or paid payslip.
        // This check happens before any payslip version is changed.
        for (const employee of employees) {
          const existing = existingPayslipByEmployee.get(employee.id);

          if (!existing) continue;

          const approvalStatus = String(
            existing.approval_status || ""
          ).toLowerCase();

          const paymentStatus = String(
            existing.payment_status || ""
          ).toLowerCase();

          if (
            approvalStatus === "approved" ||
            existing.paid_at ||
            paymentStatus === "paid"
          ) {
            throw httpError(
              `Payroll cannot be regenerated because employee ${employee.employee_id} has an approved or paid payslip for this period`,
              409
            );
          }
        }

        const attendanceResult = await client.query(
          `SELECT
             employee_id,
             attendance_date::text AS attendance_date,
             status
           FROM public.attendance_logs
           WHERE attendance_date >= $1::date
             AND attendance_date <= $2::date
             AND employee_id = ANY($3::uuid[])`,
          [monthStartText, monthEndText, employeeIds]
        );

        const leaveResult = await client.query(
          `SELECT
             lr.id,
             lr.employee_id,
             lr.start_date::text AS start_date,
             lr.end_date::text AS end_date,
             lr.total_days,
             lr.is_half_day,
             lr.status,
             CASE
               WHEN lt.id IS NULL THEN NULL
               ELSE jsonb_build_object(
                 'id', lt.id,
                 'name', lt.name,
                 'code', lt.code,
                 'is_paid', lt.is_paid
               )
             END AS leave_types
           FROM public.leave_requests lr
           LEFT JOIN public.leave_types lt
             ON lt.id = lr.leave_type_id
           WHERE lr.status = 'approved'
             AND lr.start_date <= $2::date
             AND lr.end_date >= $1::date
             AND lr.employee_id = ANY($3::uuid[])`,
          [monthStartText, monthEndText, employeeIds]
        );

        const holidaysResult = await client.query(
          `SELECT
             holiday_date::text AS holiday_date,
             is_working_day,
             is_optional
           FROM public.holidays
           WHERE holiday_date >= $1::date
             AND holiday_date <= $2::date`,
          [monthStartText, monthEndText]
        );

        const workingSaturdaysResult = await client.query(
          `SELECT holiday_date::text AS holiday_date
           FROM public.holidays
           WHERE holiday_date >= $1::date
             AND holiday_date <= $2::date
             AND calendar_id IS NULL
             AND is_working_day = true`,
          [monthStartText, monthEndText]
        );

        const holidays = holidaysResult.rows;
        const workingSaturdays = workingSaturdaysResult.rows
          .map((row) => {
            const day = new Date(
              `${row.holiday_date}T00:00:00.000Z`
            );
            return day.getUTCDay() === 6 ? day.getUTCDate() : null;
          })
          .filter((day): day is number => day !== null);

        const calculatedRows: ReturnType<
          typeof calculateMasterPayrollRow
        >[] = [];

        const payslipRecords: Array<{
          employeeId: string;
          record: Record<string, any>;
          previousSlipId?: string;
          recoveredStatutory: number;
        }> = [];

        for (const employee of employees) {
          const employeeAttendance = attendanceResult.rows.filter(
            (row) => row.employee_id === employee.id
          );

          const employeeLeaves = leaveResult.rows.filter(
            (row) => row.employee_id === employee.id
          );

          const calculatedLop = calculateEmployeeLopDays(
            employee.id,
            employeeAttendance as any,
            employeeLeaves as any,
            monthStartText,
            monthEndText,
            {
              joiningDate: employee.joining_date,
              exitDate: employee.exit_date,
              holidays: holidays as any,
              workingSaturdays,
            }
          );

          const employeeDaysInPeriod = calculateEmployeePayrollDays(
            employee.joining_date,
            employee.exit_date,
            monthStartText,
            monthEndText
          );

          const pendingStatutory = pendingByEmployee.get(employee.id);

          // Preserve the original bulk route's calculation behavior:
          // it passed undefined for existingPayslip. Existing records are
          // used for versioning/protection, not as calculation fallbacks.
          const employeeAdjustments = adjustments?.[employee.id] || {};

          const row = calculateMasterPayrollRow(
            employee as any,
            daysInMonth,
            calculatedLop,
            employeeAdjustments,
            undefined,
            pendingStatutory,
            employeeDaysInPeriod
          );

          const earningsBreakup = [
            { code: "BASIC", name: "Basic Salary", amount: row.basic },
            { code: "HRA", name: "House Rent Allowance", amount: row.hra },
            {
              code: "CONVEYANCE",
              name: "Conveyance Allowance",
              amount: row.conveyance,
            },
            {
              code: "MEDICAL",
              name: "Medical Allowance",
              amount: row.medical_allowance,
            },
            {
              code: "LTA",
              name: "Leave Travel Allowance",
              amount: row.leave_travel_allowance,
            },
            {
              code: "EMPLOYER_PF",
              name: "Employer PF",
              amount: row.employer_pf,
            },
            {
              code: "SPECIAL_ALLOWANCE",
              name: "Special Allowance",
              amount: row.special_allowance,
            },
          ];

          if (row.arrears > 0) {
            earningsBreakup.push({
              code: "ARREARS",
              name: "Arrears",
              amount: row.arrears,
            });
          }

          if (row.incentive > 0) {
            earningsBreakup.push({
              code: "INCENTIVE",
              name: "Incentive",
              amount: row.incentive,
            });
          }

          const deductionsBreakup: Array<{
            code: string;
            name: string;
            amount: number;
            type?: string;
          }> = [
            { code: "PT", name: "Professional Tax", amount: row.pt },
            { code: "PF", name: "Employee PF", amount: row.epf },
            { code: "TDS", name: "TDS", amount: row.tds },
            { code: "ADVANCE", name: "Advance", amount: row.advance },
            {
              code: "STATUTORY_RECOVERY",
              name: "Pending Statutory Recovery",
              amount: row.recovered_statutory ?? 0,
            },
          ];

          if (row.remarks) {
            deductionsBreakup.push({
              code: "REMARK",
              name: row.remarks,
              amount: 0,
              type: "remark",
            });
          }

          let pfPendingAmount = 0;
          let esiPendingAmount = 0;

          if (row.pay_days === 0) {
            if (employee.pf_eligible !== false) {
              pfPendingAmount = row.epf;
            }

            if (row.esic_emp > 0) {
              esiPendingAmount = row.esic_emp;
            }
          }

          const existing = existingPayslipByEmployee.get(employee.id);
          const previousSlip = previousPayslipByEmployee.get(employee.id);

          const record = {
            employee_id: employee.id,
            payroll_month: month,
            payroll_year: year,
            month_name: monthName,
            working_days: row.working_days,
            present_days: row.pay_days,
            paid_leaves: 0,
            lop_days: row.lop_days,
            gross_salary: row.gross_salary + row.incentive + row.arrears,
            lop_deduction: row.loss_of_pay,
            total_earnings: row.gross_salary + row.incentive + row.arrears,
            total_deductions: row.total_deductions,
            net_salary: row.net_payout,
            pf_pending_amount: pfPendingAmount,
            esi_pending_amount: esiPendingAmount,
            earnings_breakup: earningsBreakup,
            deductions_breakup: deductionsBreakup,
            payment_status: "processed",
            employer_pf: row.employer_pf,
            gratuity_provision: Math.round(
              (row.basic * 15) / (26 * 12)
            ),
            incentive: row.incentive,
            bonus: 0,
            compensation: row.arrears,
          };

          calculatedRows.push(row);

          payslipRecords.push({
            employeeId: employee.id,
            record,
            previousSlipId: previousSlip?.id,
            recoveredStatutory: Number(row.recovered_statutory || 0),
          });

          // Keep a reference to the old current version for version numbering.
          if (existing) {
            existingPayslipByEmployee.set(employee.id, existing);
          }
        }

        const savedPayslipIds: Array<{
          id: string;
          employee_id: string;
        }> = [];

        // Version every payslip in this transaction. The old version is
        // retained, and only the newly inserted version becomes current.
        for (const item of payslipRecords) {
          const existing = existingPayslipByEmployee.get(item.employeeId);
          const nextVersion = existing
            ? Number(existing.version_number || 1) + 1
            : 1;

          if (existing) {
            await client.query(
              `UPDATE public.payslips
               SET is_current = false
               WHERE id = $1
                 AND is_current = true`,
              [existing.id]
            );
          }

          const values = [
            item.record.employee_id,
            item.record.payroll_month,
            item.record.payroll_year,
            item.record.month_name,
            item.record.working_days,
            item.record.present_days,
            item.record.paid_leaves,
            item.record.lop_days,
            item.record.gross_salary,
            item.record.lop_deduction,
            item.record.total_earnings,
            item.record.total_deductions,
            item.record.net_salary,
            item.record.pf_pending_amount,
            item.record.esi_pending_amount,
            JSON.stringify(item.record.earnings_breakup),
            JSON.stringify(item.record.deductions_breakup),
            item.record.payment_status,
            item.record.employer_pf,
            item.record.gratuity_provision,
            item.record.incentive,
            item.record.bonus,
            item.record.compensation,
            nextVersion,
            actorId,
          ];

          const inserted = await client.query(
            `INSERT INTO public.payslips (
               employee_id,
               payroll_month,
               payroll_year,
               month_name,
               working_days,
               present_days,
               paid_leaves,
               lop_days,
               gross_salary,
               lop_deduction,
               total_earnings,
               total_deductions,
               net_salary,
               pf_pending_amount,
               esi_pending_amount,
               earnings_breakup,
               deductions_breakup,
               payment_status,
               employer_pf,
               gratuity_provision,
               incentive,
               bonus,
               compensation,
               version_number,
               is_current,
               generated_by
             )
             VALUES (
               $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
               $11, $12, $13, $14, $15, $16::jsonb, $17::jsonb,
               $18, $19, $20, $21, $22, $23, $24, true, $25
             )
             RETURNING id, employee_id`,
            values
          );

          const saved = inserted.rows[0];
          savedPayslipIds.push(saved);

          if (item.recoveredStatutory > 0 && item.previousSlipId) {
            await client.query(
              `UPDATE public.payslips
               SET pf_pending_amount = 0,
                   esi_pending_amount = 0
               WHERE id = $1
                 AND is_current = true`,
              [item.previousSlipId]
            );
          }
        }

        // Notifications are best-effort, as in the original route.
        // A notification failure must not roll back successfully generated
        // payroll records.
        await client.query("SAVEPOINT payroll_notifications");

        try {
          for (const employee of employees) {
            await client.query(
              `INSERT INTO public.notifications (
                 employee_id,
                 title,
                 message,
                 type,
                 is_read
               )
               VALUES ($1, $2, $3, $4, false)`,
              [
                employee.id,
                "Payroll Generated",
                `Your payroll for ${monthName} ${year} has been generated.`,
                "payroll",
              ]
            );
          }

          await client.query("RELEASE SAVEPOINT payroll_notifications");
        } catch (notificationError) {
          await client.query("ROLLBACK TO SAVEPOINT payroll_notifications");
          await client.query("RELEASE SAVEPOINT payroll_notifications");
          console.error(
            "[Run All Payroll] Notification insert failed:",
            notificationError
          );
        }

        const payslipIdByEmployee = new Map(
          savedPayslipIds.map((slip) => [slip.employee_id, slip.id])
        );

        const rows = calculatedRows.map((row) => ({
          ...row,
          payslip_id: payslipIdByEmployee.get(row.employee_id),
          status: "processed",
        }));

        return {
          success: true,
          message: "Payroll generated successfully",
          count: savedPayslipIds.length,
          period: {
            month,
            year,
            monthName,
            daysInMonth,
          },
          rows,
          totals: calculateRegisterTotals(calculatedRows),
        };
      }
    );

    return NextResponse.json(result);
  } catch (error: any) {
    console.error("[Run All Payroll] Error:", error);

    const status = Number(error?.statusCode) || 500;

    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Failed to generate payroll",
      },
      { status }
    );
  }
}
