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
  | "On Leave"
  | "Pending";

type AssignedEmployee = {
  id: string;
  employee_id: string | null;
  first_name: string | null;
  last_name: string | null;
};

type EmployeeAttendance = {
  employeeUuid: string;
  employeeId: string;
  name: string;
  date: string;
  checkIn: string | null;
  checkOut: string | null;
  hours: number;
  workMode: string | null;
  status: AttendanceStatus;
  remarks: string | null;
};

type Manager = {
  id: string;
  user_id: string;
  is_reporting_manager: boolean;
  first_name: string | null;
  last_name: string | null;
};

type AdminClient = Awaited<ReturnType<typeof createAdminClient>>;

type ManagerContext = {
  admin: AdminClient;
  userId: string;
  manager: Manager;
};

function jsonResponse(
  data: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(data, { status });
}

function normalizeEmployeeStatus(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function normalizeAttendanceStatus(value: unknown): AttendanceStatus {
  const status = String(value ?? "").trim().toLowerCase();

  if (status === "present") return "Present";
  if (status === "absent") return "Absent";
  if (status === "wfh" || status === "work from home") {
    return "WFH";
  }
  if (status === "on leave" || status === "leave") {
    return "On Leave";
  }

  return "Pending";
}

function getString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function getNullableString(value: unknown): string | null {
  return getString(value) || null;
}

function getNumber(value: unknown): number {
  const result = Number(value);
  return Number.isFinite(result) && result >= 0 ? result : 0;
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

// ======================================================
// MANAGER AUTHENTICATION
// ======================================================

async function getManagerContext(): Promise<
  | { success: true; context: ManagerContext }
  | { success: false; response: NextResponse }
> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      success: false,
      response: jsonResponse(
        {
          success: false,
          error: "Unauthorized. Please log in again.",
        },
        401
      ),
    };
  }

  const admin = await createAdminClient();

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("id, role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    console.error("Daily attendance profile error:", profileError);

    return {
      success: false,
      response: jsonResponse(
        {
          success: false,
          error: "Unable to verify your account.",
          debug: {
            message: profileError.message,
            code: profileError.code,
          },
        },
        500
      ),
    };
  }

  if (!profile || profile.role !== "employee") {
    return {
      success: false,
      response: jsonResponse(
        {
          success: false,
          error: "Only reporting managers can access this page.",
        },
        403
      ),
    };
  }

  const { data: manager, error: managerError } = await admin
    .from("employees")
    .select(
      "id, user_id, is_reporting_manager, first_name, last_name"
    )
    .eq("user_id", user.id)
    .maybeSingle();

  if (managerError) {
    console.error("Daily attendance manager lookup error:", managerError);

    return {
      success: false,
      response: jsonResponse(
        {
          success: false,
          error: "Unable to retrieve manager details.",
          debug: {
            message: managerError.message,
            code: managerError.code,
          },
        },
        500
      ),
    };
  }

  if (!manager || manager.is_reporting_manager !== true) {
    return {
      success: false,
      response: jsonResponse(
        {
          success: false,
          error: "You are not assigned as a reporting manager.",
        },
        403
      ),
    };
  }

  return {
    success: true,
    context: {
      admin,
      userId: user.id,
      manager: manager as Manager,
    },
  };
}

// ======================================================
// GET DAILY ATTENDANCE REPORT
// ======================================================

export async function GET(request: NextRequest) {
  try {
    const managerResult = await getManagerContext();

    if (!managerResult.success) {
      return managerResult.response;
    }

    const { admin, manager } = managerResult.context;

    const attendanceDate =
      request.nextUrl.searchParams.get("date") ||
      new Date().toISOString().slice(0, 10);

    if (!isValidDate(attendanceDate)) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid attendance date.",
        },
        400
      );
    }

    const { data: report, error: reportError } = await admin
      .from("daily_attendance_reports")
      .select("*")
      .eq("manager_employee_id", manager.id)
      .eq("attendance_date", attendanceDate)
      .maybeSingle();

    if (reportError) {
      console.error("Daily attendance report fetch error:", reportError);

      return jsonResponse(
        {
          success: false,
          error: "Unable to retrieve the daily attendance report.",
          debug: {
            message: reportError.message,
            code: reportError.code,
          },
        },
        500
      );
    }

    return jsonResponse({
      success: true,
      report: report ?? null,
    });
  } catch (error) {
    console.error("Daily attendance GET error:", error);

    return jsonResponse(
      {
        success: false,
        error: "Something went wrong while retrieving the report.",
      },
      500
    );
  }
}

// ======================================================
// POST DAILY ATTENDANCE REPORT TO HR
// ======================================================

export async function POST(request: NextRequest) {
  try {
    const managerResult = await getManagerContext();

    if (!managerResult.success) {
      return managerResult.response;
    }

    const { admin, userId, manager } = managerResult.context;

    const body = await request.json();

    const attendanceDate = getString(body.attendanceDate);
    const submittedEmployees = body.employees;

    if (!isValidDate(attendanceDate)) {
      return jsonResponse(
        {
          success: false,
          error: "Please provide a valid attendance date.",
        },
        400
      );
    }

    if (
      !Array.isArray(submittedEmployees) ||
      submittedEmployees.length === 0
    ) {
      return jsonResponse(
        {
          success: false,
          error: "No attendance records were submitted.",
        },
        400
      );
    }

    // --------------------------------------------------
    // GET MANAGER TEAM
    // Correct database column: status
    // --------------------------------------------------

    const { data: team, error: teamError } = await admin
      .from("employees")
      .select(
        "id, employee_id, first_name, last_name, status"
      )
      .eq("reporting_manager_id", manager.id);

    if (teamError) {
      console.error("DAILY ATTENDANCE TEAM QUERY ERROR:", {
        message: teamError.message,
        code: teamError.code,
        details: teamError.details,
        hint: teamError.hint,
      });

      return jsonResponse(
        {
          success: false,
          error: "Unable to retrieve your assigned team.",
          debug: {
            message: teamError.message,
            code: teamError.code,
            details: teamError.details,
            hint: teamError.hint,
          },
        },
        500
      );
    }

    // Include only active and currently serving notice-period employees.
    const assignedTeam: AssignedEmployee[] = (team ?? [])
      .filter((employee) => {
        const status = normalizeEmployeeStatus(employee.status);

        return (
          status === "active" ||
          status === "on_notice"
        );
      })
      .map((employee) => ({
        id: String(employee.id),
        employee_id: employee.employee_id ?? null,
        first_name: employee.first_name ?? null,
        last_name: employee.last_name ?? null,
      }));

    if (assignedTeam.length === 0) {
      return jsonResponse(
        {
          success: false,
          error: "No active team members are assigned to you.",
        },
        400
      );
    }

    // --------------------------------------------------
    // VALIDATE SUBMITTED EMPLOYEES
    // --------------------------------------------------

    const assignedEmployeeMap = new Map(
      assignedTeam.map((employee) => [
        employee.id,
        employee,
      ])
    );

    const submittedIds = submittedEmployees.map((employee) =>
      getString(employee?.employeeUuid)
    );

    if (submittedIds.some((id) => !id)) {
      return jsonResponse(
        {
          success: false,
          error: "Some attendance records have missing employee IDs.",
        },
        400
      );
    }

    const uniqueSubmittedIds = new Set(submittedIds);

    if (uniqueSubmittedIds.size !== submittedIds.length) {
      return jsonResponse(
        {
          success: false,
          error: "Duplicate employee attendance records were submitted.",
        },
        400
      );
    }

    const invalidEmployees = submittedIds.filter(
      (id) => !assignedEmployeeMap.has(id)
    );

    if (invalidEmployees.length > 0) {
      return jsonResponse(
        {
          success: false,
          error:
            "Some submitted employees are not assigned to your team.",
          invalidEmployeeIds: invalidEmployees,
        },
        400
      );
    }

    const missingEmployees = assignedTeam.filter(
      (employee) => !uniqueSubmittedIds.has(employee.id)
    );

    if (missingEmployees.length > 0) {
      const missingNames = missingEmployees.map((employee) => {
        const name = [
          employee.first_name,
          employee.last_name,
        ]
          .filter(Boolean)
          .join(" ");

        return name || employee.employee_id || employee.id;
      });

      return jsonResponse(
        {
          success: false,
          error:
            "The attendance report is incomplete. Refresh team attendance and include every assigned employee.",
          missingEmployees: missingNames,
          expectedCount: assignedTeam.length,
          submittedCount: uniqueSubmittedIds.size,
        },
        400
      );
    }

    // --------------------------------------------------
    // BUILD EMPLOYEE ATTENDANCE DETAILS
    // --------------------------------------------------

    const employeeDetails: EmployeeAttendance[] = [];

    for (const submitted of submittedEmployees) {
      const employeeUuid = getString(submitted.employeeUuid);
      const assignedEmployee = assignedEmployeeMap.get(employeeUuid);

      if (!assignedEmployee) {
        continue;
      }

      const employeeId = getString(submitted.employeeId);

      if (
        assignedEmployee.employee_id &&
        employeeId !== assignedEmployee.employee_id
      ) {
        return jsonResponse(
          {
            success: false,
            error: `Employee ID does not match for ${
              assignedEmployee.first_name || "an employee"
            }.`,
          },
          400
        );
      }

      const name =
        [
          assignedEmployee.first_name,
          assignedEmployee.last_name,
        ]
          .filter(Boolean)
          .join(" ") ||
        getString(submitted.name) ||
        employeeId;

      employeeDetails.push({
        employeeUuid: assignedEmployee.id,
        employeeId:
          assignedEmployee.employee_id || employeeId,
        name,
        date: attendanceDate,
        checkIn: getNullableString(submitted.checkIn),
        checkOut: getNullableString(submitted.checkOut),
        hours: getNumber(submitted.hours),
        workMode: getNullableString(submitted.workMode),
        status: normalizeAttendanceStatus(submitted.status),
        remarks: getNullableString(submitted.remarks),
      });
    }

    if (employeeDetails.length !== assignedTeam.length) {
      return jsonResponse(
        {
          success: false,
          error:
            "The attendance report is incomplete. Please refresh and try again.",
          expectedCount: assignedTeam.length,
          submittedCount: employeeDetails.length,
        },
        400
      );
    }

    // --------------------------------------------------
    // CALCULATE SUMMARY
    // --------------------------------------------------

    const totalEmployees = employeeDetails.length;

    const presentCount = employeeDetails.filter(
      (employee) => employee.status === "Present"
    ).length;

    const absentCount = employeeDetails.filter(
      (employee) => employee.status === "Absent"
    ).length;

    const wfhCount = employeeDetails.filter(
      (employee) => employee.status === "WFH"
    ).length;

    const leaveCount = employeeDetails.filter(
      (employee) => employee.status === "On Leave"
    ).length;

    // --------------------------------------------------
    // CHECK EXISTING REPORT
    // --------------------------------------------------

    const { data: existingReport, error: existingError } =
      await admin
        .from("daily_attendance_reports")
        .select("id, status")
        .eq("manager_employee_id", manager.id)
        .eq("attendance_date", attendanceDate)
        .maybeSingle();

    if (existingError) {
      console.error(
        "Daily attendance existing report check error:",
        existingError
      );

      return jsonResponse(
        {
          success: false,
          error: "Unable to check the existing attendance report.",
          debug: {
            message: existingError.message,
            code: existingError.code,
          },
        },
        500
      );
    }

    if (existingReport) {
      return jsonResponse(
        {
          success: false,
          error:
            "Daily attendance has already been submitted for this date.",
          reportId: existingReport.id,
        },
        409
      );
    }

    // --------------------------------------------------
    // SAVE DAILY ATTENDANCE REPORT
    // --------------------------------------------------

    const { data: savedReport, error: insertError } = await admin
      .from("daily_attendance_reports")
      .insert({
        manager_employee_id: manager.id,
        manager_user_id: userId,
        attendance_date: attendanceDate,
        total_employees: totalEmployees,
        present_count: presentCount,
        absent_count: absentCount,
        wfh_count: wfhCount,
        leave_count: leaveCount,
        employee_details: employeeDetails,
        status: "submitted",
        submitted_at: new Date().toISOString(),
      })
      .select("*")
      .single();

    if (insertError) {
      console.error(
        "Daily attendance report insert error:",
        insertError
      );

      return jsonResponse(
        {
          success: false,
          error: "Unable to submit the daily attendance report.",
          debug: {
            message: insertError.message,
            code: insertError.code,
            details: insertError.details,
            hint: insertError.hint,
          },
        },
        500
      );
    }

    // --------------------------------------------------
    // GET HR AND CEO RECIPIENTS
    // --------------------------------------------------

    const { data: recipients, error: recipientsError } =
      await admin
        .from("profiles")
        .select("id, role")
        .in("role", ["hr", "ceo"]);

    if (recipientsError) {
      console.error(
        "Daily attendance notification recipients error:",
        recipientsError
      );

      return jsonResponse({
        success: true,
        message: "Daily attendance submitted successfully.",
        report: savedReport,
        notificationSent: false,
      });
    }

    // --------------------------------------------------
    // SEND NOTIFICATIONS
    // --------------------------------------------------

    const managerName =
      [manager.first_name, manager.last_name]
        .filter(Boolean)
        .join(" ") || "Reporting Manager";

    const notificationRows = (recipients ?? []).map(
      (recipient) => ({
        recipient_user_id: recipient.id,
        employee_id: manager.id,
        title: "Daily Attendance Submitted",
        message: `${managerName} submitted the daily attendance report for ${attendanceDate}. Total: ${totalEmployees}, Present: ${presentCount}, Absent: ${absentCount}, WFH: ${wfhCount}, On Leave: ${leaveCount}.`,
        type: "attendance",
        is_read: false,
        created_at: new Date().toISOString(),
      })
    );

    let notificationSent = false;

    if (notificationRows.length > 0) {
      const { error: notificationError } = await admin
        .from("notifications")
        .insert(notificationRows);

      if (notificationError) {
        console.error(
          "Daily attendance notification insert error:",
          notificationError
        );
      } else {
        notificationSent = true;
      }
    }

    return jsonResponse({
      success: true,
      message: "Daily attendance submitted successfully.",
      report: savedReport,
      summary: {
        totalEmployees,
        presentCount,
        absentCount,
        wfhCount,
        leaveCount,
      },
      notificationSent,
    });
  } catch (error) {
    console.error("Daily attendance POST error:", error);

    return jsonResponse(
      {
        success: false,
        error:
          "Something went wrong while submitting daily attendance.",
      },
      500
    );
  }
}