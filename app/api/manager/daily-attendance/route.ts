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

type TeamEmployee = {
  id: string;
  employee_id: string | null;
  first_name: string | null;
  last_name: string | null;
  status: string | null;
  early_release_date: string | null;
};

type AssignedEmployee = {
  id: string;
  employee_id: string | null;
  first_name: string | null;
  last_name: string | null;
};

type Manager = {
  id: string;
  user_id: string;
  is_reporting_manager: boolean;
  first_name: string | null;
  last_name: string | null;
};

type ManagerContext = {
  manager: Manager;
  userId: string;
  admin: Awaited<ReturnType<typeof createAdminClient>>;
};

type ManagerContextResult =
  | {
      success: true;
      context: ManagerContext;
    }
  | {
      success: false;
      response: NextResponse;
    };

function errorResponse(message: string, status = 400) {
  return NextResponse.json(
    {
      success: false,
      error: message,
    },
    { status }
  );
}

function isRecord(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }

  const [year, month, day] = date.split("-").map(Number);

  const parsedDate = new Date(
    Date.UTC(year, month - 1, day)
  );

  return (
    parsedDate.getUTCFullYear() === year &&
    parsedDate.getUTCMonth() === month - 1 &&
    parsedDate.getUTCDate() === day
  );
}

function isAttendanceStatus(
  value: unknown
): value is AttendanceStatus {
  return (
    value === "Present" ||
    value === "Absent" ||
    value === "WFH" ||
    value === "On Leave" ||
    value === "Pending"
  );
}

/**
 * Authenticate the user and verify reporting manager permission.
 */
async function getManagerContext(): Promise<ManagerContextResult> {
  const supabase = await createClient();
  const admin = await createAdminClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      success: false,
      response: errorResponse(
        "Unauthorized. Please log in.",
        401
      ),
    };
  }

  const {
    data: profile,
    error: profileError,
  } = await admin
    .from("profiles")
    .select("id, role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    console.error(
      "Manager profile lookup failed:",
      profileError
    );

    return {
      success: false,
      response: errorResponse(
        "Unable to verify manager role.",
        500
      ),
    };
  }

  if (!profile) {
    return {
      success: false,
      response: errorResponse(
        "User profile not found.",
        404
      ),
    };
  }

  if (profile.role !== "employee") {
    return {
      success: false,
      response: errorResponse(
        "Only reporting managers can submit daily attendance reports.",
        403
      ),
    };
  }

  const {
    data: managerData,
    error: managerError,
  } = await admin
    .from("employees")
    .select(
      "id, user_id, is_reporting_manager, first_name, last_name"
    )
    .eq("user_id", user.id)
    .maybeSingle();

  if (managerError) {
    console.error(
      "Manager employee lookup failed:",
      managerError
    );

    return {
      success: false,
      response: errorResponse(
        "Unable to verify manager profile.",
        500
      ),
    };
  }

  if (!managerData) {
    return {
      success: false,
      response: errorResponse(
        "Reporting manager employee profile not found.",
        404
      ),
    };
  }

  if (managerData.is_reporting_manager !== true) {
    return {
      success: false,
      response: errorResponse(
        "You are not authorized to submit daily attendance reports.",
        403
      ),
    };
  }

  const manager: Manager = {
    id: String(managerData.id),
    user_id: String(managerData.user_id),
    is_reporting_manager: true,
    first_name: managerData.first_name ?? null,
    last_name: managerData.last_name ?? null,
  };

  return {
    success: true,
    context: {
      manager,
      userId: user.id,
      admin,
    },
  };
}

/**
 * GET:
 * Check whether a daily attendance report exists for a date.
 */
export async function GET(request: NextRequest) {
  try {
    const result = await getManagerContext();

    if (!result.success) {
      return result.response;
    }

    const { manager, admin } = result.context;

    const attendanceDate =
      request.nextUrl.searchParams.get("attendanceDate") ||
      request.nextUrl.searchParams.get("date");

    if (
      !attendanceDate ||
      !isValidDate(attendanceDate)
    ) {
      return errorResponse(
        "A valid attendance date is required."
      );
    }

    const {
      data: report,
      error,
    } = await admin
      .from("daily_attendance_reports")
      .select("*")
      .eq("manager_employee_id", manager.id)
      .eq("attendance_date", attendanceDate)
      .maybeSingle();

    if (error) {
      console.error(
        "Daily attendance report lookup failed:",
        error
      );

      return errorResponse(
        "Unable to retrieve daily attendance report.",
        500
      );
    }

    return NextResponse.json({
      success: true,
      submitted: Boolean(report),
      report: report ?? null,
    });
  } catch (error) {
    console.error(
      "Daily attendance GET error:",
      error
    );

    return errorResponse(
      "Internal server error.",
      500
    );
  }
}

/**
 * POST:
 * Submit daily attendance report to HR and CEO.
 */
export async function POST(request: NextRequest) {
  try {
    // 1. Authenticate and verify manager.
    const result = await getManagerContext();

    if (!result.success) {
      return result.response;
    }

    const { manager, userId, admin } = result.context;

    const managerName =
      [
        manager.first_name,
        manager.last_name,
      ]
        .filter(Boolean)
        .join(" ")
        .trim() || "Reporting Manager";

    // 2. Read request body.
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return errorResponse("Invalid request body.");
    }

    if (!isRecord(body)) {
      return errorResponse("Invalid request body.");
    }

    const attendanceDate = body.attendanceDate;

    if (
      !isString(attendanceDate) ||
      !isValidDate(attendanceDate)
    ) {
      return errorResponse(
        "A valid attendance date is required."
      );
    }

    if (
      !Array.isArray(body.employees) ||
      body.employees.length === 0
    ) {
      return errorResponse(
        "Employee attendance details are required."
      );
    }

    // 3. Get employees assigned to this manager.

    // 3. Get eligible employees assigned to this manager.
    const {
      data: team,
      error: teamError,
    } = await admin
      .from("employees")
      .select(
        "id, employee_id, first_name, last_name, status, early_release_date"
      )
      .eq("reporting_manager_id", manager.id);

    if (teamError) {
      console.error(
        "Assigned team lookup failed:",
        teamError
      );

      return errorResponse(
        "Unable to verify reporting manager team.",
        500
      );
    }

    // Only active and on-notice employees are eligible.
    // Exclude employees whose early release has taken effect
    // on or before the selected attendance date.
    const eligibleTeam = ((team ?? []) as TeamEmployee[]).filter((employee) => {
      const employeeStatus = String(employee.status ?? "")
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, "_");

      const isEligibleStatus = [
        "active",
        "on_notice",
      ].includes(employeeStatus);

      const earlyReleaseEffective =
        employee.early_release_date &&
        employee.early_release_date <= attendanceDate;

      return isEligibleStatus && !earlyReleaseEffective;
    });

    const assignedTeam: AssignedEmployee[] =
      eligibleTeam.map((employee) => ({
        id: String(employee.id),
        employee_id: employee.employee_id ?? null,
        first_name: employee.first_name ?? null,
        last_name: employee.last_name ?? null,
      }));

    if (assignedTeam.length === 0) {
      return errorResponse(
        "No eligible employees are assigned to this reporting manager for the selected date."
      );
    }


    // 4. Create employee lookup using database employee IDs.
    const assignedEmployees = new Map<
      string,
      AssignedEmployee
    >(
      assignedTeam.map((employee) => [
        employee.id,
        employee,
      ])
    );

    // 5. Validate submitted employee objects.
    const submittedEmployees: Record<string, unknown>[] = [];

    for (let index = 0; index < body.employees.length; index++) {
      const item = body.employees[index];

      if (!isRecord(item)) {
        return errorResponse(
          `Invalid employee attendance details at row ${index + 1}.`
        );
      }

      submittedEmployees.push(item);
    }

    // 6. Validate employee UUIDs.
    const submittedIds = submittedEmployees.map(
      (employee) =>
        String(employee.employeeUuid ?? "").trim()
    );

    if (submittedIds.some((id) => !id)) {
      return errorResponse(
        "An employee record is missing employeeUuid. Please refresh team attendance and try again."
      );
    }

    if (
      new Set(submittedIds).size !== submittedIds.length
    ) {
      return errorResponse(
        "Duplicate employees found in attendance report."
      );
    }

    for (const id of submittedIds) {
      if (!assignedEmployees.has(id)) {
        return errorResponse(
          `Employee ${id} is not assigned to you.`,
          403
        );
      }
    }

    // Require every assigned employee in the report.
    if (
      submittedIds.length !== assignedTeam.length ||
      assignedTeam.some(
        (employee) =>
          !submittedIds.includes(employee.id)
      )
    ) {
      return errorResponse(
        "The attendance report is incomplete. Refresh team attendance and include every assigned employee."
      );
    }

    // 7. Validate and normalize attendance details.
    const normalizedEmployees: EmployeeAttendance[] = [];

    for (let index = 0; index < submittedEmployees.length; index++) {
      const employee = submittedEmployees[index];

      const employeeUuid = String(
        employee.employeeUuid ?? ""
      ).trim();

      const assignedEmployee =
        assignedEmployees.get(employeeUuid);

      if (!assignedEmployee) {
        return errorResponse(
          `Invalid employee at row ${index + 1}.`
        );
      }

      // Allow empty hours for employees without attendance logs.
      const hours =
        employee.hours === undefined ||
        employee.hours === null ||
        employee.hours === ""
          ? 0
          : Number(employee.hours);

      // Remarks are optional.
      const remarks = isString(employee.remarks)
        ? employee.remarks
        : "";

      // Check attendance status.
      if (!isAttendanceStatus(employee.status)) {
        console.error(
          "Invalid attendance status:",
          {
            employeeUuid,
            status: employee.status,
          }
        );

        return errorResponse(
          `Invalid attendance status for employee ${assignedEmployee.employee_id ?? employeeUuid}. Received: ${String(employee.status)}.`
        );
      }

      // Check working hours.
      if (
        !Number.isFinite(hours) ||
        hours < 0 ||
        hours > 24
      ) {
        console.error(
          "Invalid attendance hours:",
          {
            employeeUuid,
            hours: employee.hours,
          }
        );

        return errorResponse(
          `Invalid working hours for employee ${assignedEmployee.employee_id ?? employeeUuid}.`
        );
      }

      // Normalize optional attendance fields.
      const checkIn = isString(employee.checkIn)
        ? employee.checkIn
        : "";

      const checkOut = isString(employee.checkOut)
        ? employee.checkOut
        : "";

      const workMode = isString(employee.workMode)
        ? employee.workMode
        : "";

      // Verify employee ID when supplied.
      if (
        employee.employeeId &&
        String(employee.employeeId) !==
          String(assignedEmployee.employee_id ?? "")
      ) {
        return errorResponse(
          `Employee ID does not match the assigned team for employee ${employeeUuid}.`
        );
      }

      // Use employee identity from the database.
      const employeeName =
        [
          assignedEmployee.first_name,
          assignedEmployee.last_name,
        ]
          .filter(Boolean)
          .join(" ")
          .trim() || "Employee";

      normalizedEmployees.push({
        employeeUuid: assignedEmployee.id,
        employeeId: String(
          assignedEmployee.employee_id ?? ""
        ),
        employee: employeeName,

        // Use the selected report date.
        date: attendanceDate,

        checkIn,
        checkOut,
        hours,
        workMode,
        status: employee.status,
        remarks,
      });
    }

    // 8. Calculate attendance summary.
    const summary = {
      total: normalizedEmployees.length,

      present: normalizedEmployees.filter(
        (employee) => employee.status === "Present"
      ).length,

      absent: normalizedEmployees.filter(
        (employee) => employee.status === "Absent"
      ).length,

      wfh: normalizedEmployees.filter(
        (employee) => employee.status === "WFH"
      ).length,

      leave: normalizedEmployees.filter(
        (employee) => employee.status === "On Leave"
      ).length,

      pending: normalizedEmployees.filter(
        (employee) => employee.status === "Pending"
      ).length,
    };



    // 9. Check for an existing report.
    const {
      data: existingReport,
      error: existingError,
    } = await admin
      .from("daily_attendance_reports")
      .select("id, status")
      .eq("manager_employee_id", manager.id)
      .eq("attendance_date", attendanceDate)
      .maybeSingle();

    if (existingError) {
      console.error(
        "Previous attendance report lookup failed:",
        existingError
      );

      return errorResponse(
        "Unable to check previous attendance reports.",
        500
      );
    }

    // 10. Insert a new report or update the existing report.
    const now = new Date().toISOString();

    const reportPayload = {
      manager_employee_id: manager.id,
      manager_user_id: userId,
      attendance_date: attendanceDate,
      total_employees: summary.total,
      present_count: summary.present,
      absent_count: summary.absent,
      wfh_count: summary.wfh,
      leave_count: summary.leave,
      employee_details: normalizedEmployees,
      status: "submitted",
      submitted_at: now,
    };

    const isUpdate = Boolean(existingReport);

    const saveResult = existingReport
      ? await admin
          .from("daily_attendance_reports")
          .update(reportPayload)
          .eq("id", existingReport.id)
          .select("*")
          .single()
      : await admin
          .from("daily_attendance_reports")
          .insert(reportPayload)
          .select("*")
          .single();

    const {
      data: report,
      error: saveError,
    } = saveResult;

    if (saveError || !report) {
      console.error(
        "Daily attendance report save failed:",
        saveError
      );

      if (saveError?.code === "23505") {
        return errorResponse(
          "A daily attendance report already exists for this date. Please try again.",
          409
        );
      }

      return errorResponse(
        "Unable to save daily attendance report.",
        500
      );
    }

    // Check leave restoration for employees marked Present by the manager.
    for (const detail of normalizedEmployees) {
      if (
        !detail.employeeUuid ||
        String(detail.status ?? "").trim().toLowerCase() !== "present"
      ) {
        continue;
      }

      const { error: restorationError } = await admin.rpc(
        "restore_leave_for_attendance_date",
        {
          p_employee_id: detail.employeeUuid,
          p_attendance_date: attendanceDate,
        }
      );

      if (restorationError) {
        console.error(
          `Leave restoration failed for employee ${detail.employeeUuid}:`,
          restorationError
        );
      }
    }

    // 11. Find HR and CEO recipients.
    const {
      data: hrUsers,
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

    const recipientIds: string[] = Array.from(
      new Set<string>(
        (hrUsers ?? [])
          .map((profile: { id: string }) => profile.id)
          .filter(
            (id: string): id is string =>
              typeof id === "string" && id.length > 0
          )
      )
    );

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

    // 12. Create notifications for HR and CEO.
    const notifications = recipientIds.map(
      (recipientId: string) => ({
        recipient_user_id: recipientId,
        employee_id: manager.id,
        title: isUpdate
          ? "Daily Attendance Report Updated"
          : "Daily Attendance Report Submitted",
        message:
          `${managerName} ${isUpdate ? "updated" : "submitted"} the daily attendance report for ${attendanceDate}. ` +
          `Total: ${summary.total}, Present: ${summary.present}, ` +
          `Absent: ${summary.absent}, WFH: ${summary.wfh}, ` +
          `On Leave: ${summary.leave}, Pending: ${summary.pending}. ` +
          `Report ID: ${report.id}`,
        type: "attendance",
        is_read: false,
        created_at: now,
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
        notificationError
      );
    return NextResponse.json({
      success: true,
      message: isUpdate
        ? "Daily attendance report successfully updated."
        : "Daily attendance successfully submitted to HR.",
      updated: isUpdate,
      report,
      summary,
      notificationSent: true,
      notificationsSent: recipientIds.length,
    });
    }

    // 13. Return success.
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
      "Daily attendance POST error:",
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