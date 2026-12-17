import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

const monthNames = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export async function GET(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (
      !accessToken ||
      !(await verifyCognitoAccessToken(accessToken))
    ) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);

    const employeeId = searchParams.get("employeeId");
    const month = Number(searchParams.get("month"));
    const year = Number(searchParams.get("year"));

    if (
      !employeeId ||
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12 ||
      !Number.isInteger(year)
    ) {
      return NextResponse.json(
        { error: "Invalid employee or payroll period." },
        { status: 400 }
      );
    }

    // Calculate the immediately previous payroll month.
    const previousDate = new Date(year, month - 2, 1);
    const previousMonth = previousDate.getMonth() + 1;
    const previousYear = previousDate.getFullYear();

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        // Only HR and CEO can view statutory pending amounts.
        const profileResult = await client.query(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const role = String(
          profileResult.rows[0]?.role || ""
        ).toLowerCase();

        if (!["hr", "ceo"].includes(role)) {
          return {
            status: 403,
            body: {
              error: "You are not authorized to view pending contributions.",
            },
          };
        }

        const payslipResult = await client.query(
          `SELECT
             employee_id,
             payroll_month,
             payroll_year,
             pf_eligible_amount,
             pf_deducted_amount,
             pf_pending_amount,
             esi_eligible_amount,
             esi_deducted_amount,
             esi_pending_amount
           FROM public.payslips
           WHERE employee_id = $1
             AND payroll_month = $2
             AND payroll_year = $3
             AND is_current = true
           LIMIT 1`,
          [employeeId, previousMonth, previousYear]
        );

        const payslip = payslipResult.rows[0];

        const pfPending = Number(payslip?.pf_pending_amount || 0);
        const esiPending = Number(payslip?.esi_pending_amount || 0);

        return {
          status: 200,
          body: {
            hasPending: pfPending > 0 || esiPending > 0,
            employeeId,
            previousMonth,
            previousYear,
            previousMonthName: monthNames[previousMonth - 1],
            pf: {
              eligible: Number(payslip?.pf_eligible_amount || 0),
              deducted: Number(payslip?.pf_deducted_amount || 0),
              pending: pfPending,
            },
            esi: {
              eligible: Number(payslip?.esi_eligible_amount || 0),
              deducted: Number(payslip?.esi_deducted_amount || 0),
              pending: esiPending,
            },
            totalPending: Number((pfPending + esiPending).toFixed(2)),
          },
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
    });
  } catch (error) {
    console.error("Pending contributions API error:", error);

    return NextResponse.json(
      { error: "Something went wrong." },
      { status: 500 }
    );
  }
}
