
import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type AttendanceStatus =
  | "Present"
  | "Absent"
  | "WFH"
  | "On Leave";

type EmployeeAttendance = {
  employeeUuid: string;
  employeeId: string;
  employee: string;
  date: string;
  checkIn: string;
  checkOut: string;
  hours: number;
  workMode: string;
  status: AttendanceStatus;
  remarks: string;
};

function errorResponse(message: string, status = 400) {
  return NextResponse.json(
    { success: false, error: message },
    { status }
  );
}

export async function POST(request: NextRequest) {
  try {
    // 1. Authenticate user
    const supabase = await createClient();
    const admin = await createAdminClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return errorResponse(
        "Unauthorized. Please log in.",
        401
      );
    }

    // 2. Verify user role
    const { data: profile, error: profileError } =
      await admin
        .from("profiles")
        .select("id, role")
        .eq("id", user.id)
        .maybeSingle();

    if (profileError) {
      console.error(
        "Manager profile role lookup failed:",
        {
          message: profileError.message,
          code: profileError.code,
          details: profileError.details,
          hint: profileError.hint,
        }
      );

      return errorResponse(
        "Unable to verify manager role.",
        500
      );
    }

    if (!profile) {
      return errorResponse(
        "User profile not found.",
        404
      );
    }

    if (profile.role !== "employee") {
      return errorResponse(
        "Only employees with reporting manager permission can submit this report.",
        403
      );
    }

    // 3. Get reporting manager employee record
    const { data: manager, error: managerError } =
      await admin
        .from("employees")
        .select(
          "id, user_id, is_reporting_manager, first_name, last_name"
        )
        .eq("user_id", user.id)
        .maybeSingle();

    if (managerError) {
      console.error(
        "Manager employee lookup failed:",
        {
          message: managerError.message,
          code: managerError.code,
          details: managerError.details,
          hint: managerError.hint,
          authUserId: user.id,
        }
      );

      return errorResponse(
        "Unable to verify manager profile.",
        500
      );
    }

    if (!manager) {
      return errorResponse(
        "Reporting manager employee profile not found.",
        404
      );
    }

    if (manager.is_reporting_manager !== true) {
      return errorResponse(
        "Only an authorized reporting manager can submit this report.",
        403
      );
    }

    const managerName =
      [manager.first_name, manager.last_name]
        .filter(Boolean)
        .join(" ") || "Reporting Manager";

    // 4. Validate request body
    const body = await request.json();

    const attendanceDate = body.attendanceDate;
    const employees =
      body.employees as EmployeeAttendance[];

    if (
      typeof attendanceDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(attendanceDate)
    ) {
      return errorResponse(
        "A valid attendance date is required."
      );
    }

    // Validate date without timezone conversion
    const [year, month, day] = attendanceDate
      .split("-")
      .map(Number);

    const parsedDate = new Date(
      Date.UTC(year, month - 1, day)
    );

    const isValidDate =
      parsedDate.getUTCFullYear() === year &&
      parsedDate.getUTCMonth() === month - 1 &&
      parsedDate.getUTCDate() === day;

    if (!isValidDate) {
      return errorResponse(
        "Invalid attendance date."
      );
    }

    if (
      !Array.isArray(employees) ||
      employees.length === 0
    ) {
      return errorResponse(
        "Employee attendance details are required."
      );
    }

    // 5. Fetch employees assigned to this manager
    const { data: team, error: teamError } =
      await admin
        .from("employees")
        .select(
          "id, employee_id, first_name, last_name"
        )
        .eq("reporting_manager_id", manager.id);

    if (teamError) {
      console.error(
        "Assigned team lookup failed:",
        {
          message: teamError.message,
          code: teamError.code,
          details: teamError.details,
          hint: teamError.hint,
          managerId: manager.id,
        }
      );

      return errorResponse(
        "Unable to verify reporting manager team.",
        500
      );
    }

    const assignedTeam = team ?? [];

    if (assignedTeam.length === 0) {
      return errorResponse(
        "No employees are assigned to this reporting manager."
      );
    }

    // 6. Verify submitted employees belong to this manager
    const assignedIds = new Set(
      assignedTeam.map((employee) =>
        String(employee.id)
      )
    );

    const submittedIds = employees.map((employee) =>
      String(employee.employeeUuid ?? "")
    );

    if (submittedIds.some((id) => !id)) {
      return errorResponse(
        "Invalid employee ID in attendance report."
      );
    }

    if (
      new Set(submittedIds).size !== submittedIds.length
    ) {
      return errorResponse(
        "Duplicate employees found in attendance report."
      );
    }

    if (
      submittedIds.some(
        (id) => !assignedIds.has(id)
      )
    ) {
      return errorResponse(
        "The report contains employees who are not assigned to you.",
        403
      );
    }

    const incompleteReport =
      employees.length !== assignedTeam.length ||
      assignedTeam.some(
        (employee) =>
          !submittedIds.includes(String(employee.id))
      );

    if (incompleteReport) {
      return errorResponse(
        "The attendance report is incomplete. Refresh the team attendance and include every assigned employee."
      );
    }

    // 7. Validate attendance details
    const validStatuses: AttendanceStatus[] = [
      "Present",
      "Absent",
      "WFH",
      "On Leave",
    ];

    for (const employee of employees) {
      if (
        !validStatuses.includes(employee.status) ||
        employee.date !== attendanceDate ||
        !employee.employeeUuid ||
        !Number.isFinite(Number(employee.hours)) ||
        Number(employee.hours) < 0
      ) {
        return errorResponse(
          "Invalid employee attendance details."
        );
      }
    }

    // 8. Calculate attendance summary
    const summary = {
      total: employees.length,
      present: employees.filter(
        (employee) => employee.status === "Present"
      ).length,
      absent: employees.filter(
        (employee) => employee.status === "Absent"
      ).length,
      wfh: employees.filter(
        (employee) => employee.status === "WFH"
      ).length,
      leave: employees.filter(
        (employee) => employee.status === "On Leave"
      ).length,
    };

    // 9. Check whether a report already exists
    const {
      data: existingReports,
      error: existingError,
    } = await admin
      .from("daily_attendance_reports")
      .select("id, status")
      .eq("manager_employee_id", manager.id)
      .eq("attendance_date", attendanceDate)
      .limit(1);

    if (existingError) {
      console.error(
        "PREVIOUS ATTENDANCE REPORT LOOKUP FAILED:",
        {
          message: existingError.message,
          code: existingError.code,
          details: existingError.details,
          hint: existingError.hint,
          managerId: manager.id,
          attendanceDate,
        }
      );

      return errorResponse(
        "Unable to check previous attendance reports.",
        500
      );
    }

    // IMPORTANT:
    // limit(1) returns an array.
    // An empty array is truthy in JavaScript.
    // Therefore, check the first record instead.
    const existingReport =
      existingReports?.[0] ?? null;

    console.log(
      "DAILY ATTENDANCE DUPLICATE CHECK:",
      {
        managerId: manager.id,
        attendanceDate,
        existingReport,
      }
    );

    if (existingReport) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Daily attendance for this date has already been submitted to HR.",
          report: existingReport,
        },
        { status: 409 }
      );
    }

    // 10. Insert daily attendance report
    const { data: report, error: insertError } =
      await admin
        .from("daily_attendance_reports")
        .insert({
          manager_employee_id: manager.id,
          manager_user_id: user.id,
          attendance_date: attendanceDate,
          total_employees: summary.total,
          present_count: summary.present,
          absent_count: summary.absent,
          wfh_count: summary.wfh,
          leave_count: summary.leave,
          employee_details: employees,
          status: "submitted",
          submitted_at: new Date().toISOString(),
        })
        .select("*")
        .single();

    if (insertError || !report) {
      console.error(
        "Daily attendance insert failed:",
        {
          message: insertError?.message,
          code: insertError?.code,
          details: insertError?.details,
          hint: insertError?.hint,
        }
      );

      return errorResponse(
        insertError?.code === "23505"
          ? "This daily attendance report has already been submitted."
          : "Unable to save daily attendance report.",
        insertError?.code === "23505" ? 409 : 500
      );
    }

    // 11. Find HR and CEO notification recipients
    const {
      data: recipients,
      error: recipientError,
    } = await admin
      .from("profiles")
      .select("id")
      .in("role", ["hr", "ceo"]);

    if (recipientError) {
      console.error(
        "HR recipient lookup failed:",
        recipientError
      );

      return NextResponse.json({
        success: true,
        message:
          "Attendance report saved successfully.",
        report,
        summary,
        notificationSent: false,
        notificationWarning:
          "Report saved, but HR recipients could not be retrieved.",
      });
    }

    const recipientIds = [
      ...new Set(
        (recipients ?? [])
          .map((profile) => profile.id)
          .filter(Boolean)
      ),
    ];

    if (recipientIds.length === 0) {
      return NextResponse.json({
        success: true,
        message:
          "Attendance report saved successfully.",
        report,
        summary,
        notificationSent: false,
        notificationWarning:
          "Report saved, but no HR or CEO profiles were found.",
      });
    }

    // 12. Create HR and CEO notifications
    const notifications = recipientIds.map(
      (recipientId) => ({
        recipient_user_id: recipientId,
        employee_id: manager.id,
        title: "Daily Attendance Report Submitted",
        message:
          `${managerName} submitted the daily attendance report for ${attendanceDate}. ` +
          `Total: ${summary.total}, Present: ${summary.present}, ` +
          `Absent: ${summary.absent}, WFH: ${summary.wfh}, ` +
          `On Leave: ${summary.leave}. Report ID: ${report.id}`,
        type: "attendance",
        is_read: false,
        created_at: new Date().toISOString(),
      })
    );

    const {
      error: notificationError,
    } = await admin
      .from("notifications")
      .insert(notifications);

    if (notificationError) {
      console.error(
        "Daily attendance notification insert failed:",
        {
          message: notificationError.message,
          code: notificationError.code,
          details: notificationError.details,
          hint: notificationError.hint,
        }
      );

      return NextResponse.json({
        success: true,
        message:
          "Attendance report saved successfully.",
        report,
        summary,
        notificationSent: false,
        notificationWarning:
          "Report was saved, but notification creation failed. Check the notifications table schema.",
      });
    }

    // 13. Return success
    return NextResponse.json({
      success: true,
      message:
        "Daily attendance successfully submitted to HR.",
      report,
      summary,
      notificationSent: true,
      notificationsSent: recipientIds.length,
    });

  } catch (error) {
    console.error(
      "Daily attendance API error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Internal server error.",
      },
      { status: 500 }
    );
  }
}