import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";
import { getBenchEffectiveDates } from "@/lib/bench-manager";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type AttendanceStatus =
  | "Present"
  | "Absent"
  | "WFH"
  | "On Leave"
  | "Pending";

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

type Manager = {
  id: string;
  user_id: string;
  is_bench_manager: boolean;
  first_name: string | null;
  last_name: string | null;
};

type AdminClient = Awaited<
  ReturnType<typeof createAdminClient>
>;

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

function getString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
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

function normalizeAttendanceStatus(
  value: unknown
): AttendanceStatus | null {
  const status = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");

  switch (status) {
    case "present":
      return "Present";

    case "absent":
      return "Absent";

    case "wfh":
    case "work from home":
    case "working from home":
      return "WFH";

    case "on leave":
    case "leave":
      return "On Leave";

    case "pending":
    case "not checked in":
    case "not submitted":
    case "not marked":
      return "Pending";

    default:
      return null;
  }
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
    console.error(
      "Daily attendance profile error:",
      profileError
    );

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
          error:
            "Only reporting managers can access this page.",
        },
        403
      ),
    };
  }

  const { data: manager, error: managerError } = await admin
    .from("employees")
    .select(
      "id, user_id, is_bench_manager, first_name, last_name"
    )
    .eq("user_id", user.id)
    .maybeSingle();

  if (managerError) {
    console.error(
      "Daily attendance manager lookup error:",
      managerError
    );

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

  if (!manager || manager.is_bench_manager !== true) {
    return {
      success: false,
      response: jsonResponse(
        {
          success: false,
          error:
            "You are not assigned as a Bench manager.",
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
      request.nextUrl.searchParams.get("attendanceDate") ||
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
      console.error(
        "Daily attendance report fetch error:",
        reportError
      );

      return jsonResponse(
        {
          success: false,
          error:
            "Unable to retrieve the daily attendance report.",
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
      submitted: Boolean(report),
      report: report ?? null,
    });
  } catch (error) {
    console.error("Daily attendance GET error:", error);

    return jsonResponse(
      {
        success: false,
        error:
          "Something went wrong while retrieving the report.",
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

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return jsonResponse(
        {
          success: false,
          error: "Invalid request body.",
        },
        400
      );
    }

    if (!isRecord(body)) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid request body.",
        },
        400
      );
    }

    const attendanceDate = getString(body.attendanceDate);

    const submittedEmployees: Record<string, unknown>[] = [];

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
      !Array.isArray(body.employees) ||
      body.employees.length === 0
    ) {
      return jsonResponse(
        {
          success: false,
          error: "No attendance records were submitted.",
        },
        400
      );
    }

    for (let index = 0; index < body.employees.length; index++) {
      const employee = body.employees[index];

      if (!isRecord(employee)) {
        return jsonResponse(
          {
            success: false,
            error: `Invalid attendance details at row ${index + 1}.`,
          },
          400
        );
      }

      submittedEmployees.push(employee);
    }

    // --------------------------------------------------
    // GET MANAGER TEAM
    // --------------------------------------------------

    const { data: rawTeam, error: teamError } = await admin
      .from("employees")
      .select(
        "id, employee_id, first_name, last_name, status, early_release_date, joining_date, created_at"
      )
      .is("reporting_manager_id", null)
      .or("is_reporting_manager.is.null,is_reporting_manager.eq.false")
      .or("is_manager.is.null,is_manager.eq.false")
      .or("is_bench_manager.is.null,is_bench_manager.eq.false");

    const benchStartMap = await getBenchEffectiveDates(
      admin,
      (rawTeam || []).map((e) => e.id)
    );

    const team = (rawTeam || []).filter((emp) => {
      const benchStart = benchStartMap.get(emp.id);
      if (benchStart) {
        return attendanceDate >= benchStart;
      }
      const joinedOn =
        emp.joining_date ||
        (emp.created_at
          ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
              new Date(emp.created_at)
            )
          : null);
      return Boolean(joinedOn && attendanceDate >= joinedOn);
    });

    if (teamError) {
      console.error(
        "DAILY ATTENDANCE TEAM QUERY ERROR:",
        {
          message: teamError.message,
          code: teamError.code,
          details: teamError.details,
          hint: teamError.hint,
        }
      );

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

    const assignedTeam: AssignedEmployee[] = (
      (team ?? []) as TeamEmployee[]
    )
      .filter((employee) => {
        const status = normalizeEmployeeStatus(employee.status);

        const isEligibleStatus =
          status === "active" || status === "on_notice";

        const earlyReleaseEffective = Boolean(
          employee.early_release_date &&
            employee.early_release_date <= attendanceDate
        );

        return isEligibleStatus && !earlyReleaseEffective;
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
          error:
            "No eligible employees are assigned to this reporting manager for the selected date.",
        },
        400
      );
    }

    const assignedEmployeeMap = new Map(
      assignedTeam.map((employee) => [
        employee.id,
        employee,
      ])
    );

    const submittedIds = submittedEmployees.map((employee) =>
      getString(employee.employeeUuid)
    );

    if (submittedIds.some((id) => !id)) {
      return jsonResponse(
        {
          success: false,
          error:
            "Some attendance records have missing employee IDs.",
        },
        400
      );
    }

    const uniqueSubmittedIds = new Set(submittedIds);

    if (uniqueSubmittedIds.size !== submittedIds.length) {
      return jsonResponse(
        {
          success: false,
          error:
            "Duplicate employee attendance records were submitted.",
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
      const employeeUuid = getString(
        submitted.employeeUuid
      );

      const assignedEmployee =
        assignedEmployeeMap.get(employeeUuid);

      if (!assignedEmployee) {
        continue;
      }

      const employeeId = getString(submitted.employeeId);

      if (
        submitted.employeeId &&
        employeeId !==
          String(assignedEmployee.employee_id ?? "")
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

      const employeeName = [
        assignedEmployee.first_name,
        assignedEmployee.last_name,
      ]
        .filter(Boolean)
        .join(" ") || "Employee";

      const hours =
        submitted.hours === undefined ||
        submitted.hours === null ||
        submitted.hours === ""
          ? 0
          : Number(submitted.hours);

      const normalizedStatus = normalizeAttendanceStatus(
        submitted.status
      );

      if (!normalizedStatus) {
        return jsonResponse(
          {
            success: false,
            error: `Invalid attendance status for employee ${
              assignedEmployee.employee_id ?? employeeUuid
            }.`,
            receivedStatus: submitted.status ?? null,
            acceptedStatuses: [
              "Present",
              "Absent",
              "WFH",
              "On Leave",
              "Pending",
            ],
          },
          400
        );
      }

      if (
        !Number.isFinite(hours) ||
        hours < 0 ||
        hours > 24
      ) {
        return jsonResponse(
          {
            success: false,
            error: `Invalid working hours for employee ${
              assignedEmployee.employee_id ?? employeeUuid
            }.`,
          },
          400
        );
      }

      employeeDetails.push({
        employeeUuid: assignedEmployee.id,
        employeeId:
          assignedEmployee.employee_id || employeeId,
        employee: employeeName,
        date: attendanceDate,
        checkIn: getString(submitted.checkIn),
        checkOut: getString(submitted.checkOut),
        hours,
        workMode: getString(submitted.workMode),
        status: normalizedStatus,
        remarks: getString(submitted.remarks),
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
        "Daily attendance existing report check error:",
        existingError
      );

      return jsonResponse(
        {
          success: false,
          error:
            "Unable to check the existing attendance report.",
          debug: {
            message: existingError.message,
            code: existingError.code,
          },
        },
        500
      );
    }

    // --------------------------------------------------
    // SAVE REPORT
    // --------------------------------------------------

    const now = new Date().toISOString();

    const reportPayload = {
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
      data: savedReport,
      error: saveError,
    } = saveResult;

    if (saveError || !savedReport) {
      console.error(
        "Daily attendance report save failed:",
        saveError
      );

      if (saveError?.code === "23505") {
        return jsonResponse(
          {
            success: false,
            error:
              "A daily attendance report already exists for this date. Please try again.",
          },
          409
        );
      }

      return jsonResponse(
        {
          success: false,
          error: "Unable to save daily attendance report.",
          debug: saveError
            ? {
                message: saveError.message,
                code: saveError.code,
                details: saveError.details,
                hint: saveError.hint,
              }
            : undefined,
        },
        500
      );
    }

    // Idempotently restore leave credits for employees marked Present who have
    // complete clock-in/clock-out logs on this report date.
    const presentEmployees = Array.isArray(savedReport.employee_details)
      ? savedReport.employee_details.filter(
          (d: { employee_id?: string; status?: string }) =>
            d.employee_id && d.status?.trim().toLowerCase() === "present"
        )
      : [];

    if (presentEmployees.length > 0 && savedReport.report_date) {
      await Promise.all(
        presentEmployees.map((d: { employee_id: string }) =>
          admin.rpc("restore_leave_for_verified_attendance", {
            p_employee_id: d.employee_id,
            p_attendance_date: savedReport.report_date,
          })
        )
      );
    }

    // --------------------------------------------------
    // RESTORE LEAVE FOR EMPLOYEES MARKED PRESENT
    // --------------------------------------------------

    for (const detail of employeeDetails) {
      if (
        !detail.employeeUuid ||
        detail.status !== "Present"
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
        message: isUpdate
          ? "Daily attendance report updated successfully."
          : "Daily attendance submitted successfully.",
        report: savedReport,
        updated: isUpdate,
        notificationSent: false,
        notificationWarning:
          "Report saved, but HR recipients could not be retrieved.",
      });
    }

    // --------------------------------------------------
    // SEND NOTIFICATIONS
    // --------------------------------------------------

    const managerName =
      [
        manager.first_name,
        manager.last_name,
      ]
        .filter(Boolean)
        .join(" ") || "Bench Manager";
    const notificationRows = (recipients ?? []).map(
      (recipient) => ({
        recipient_user_id: recipient.id,
        employee_id: manager.id,
        title: isUpdate
          ? "Daily Attendance Report Updated"
          : "Daily Attendance Report Submitted",
        message:
          `${managerName} ${isUpdate ? "updated" : "submitted"} the daily attendance report for ${attendanceDate}. ` +
          `Total: ${totalEmployees}, Present: ${presentCount}, ` +
          `Absent: ${absentCount}, WFH: ${wfhCount}, ` +
          `On Leave: ${leaveCount}. Report ID: ${savedReport.id}`,
        type: "attendance",
        is_read: false,
        created_at: now,
      })
    );

    let notificationSent = false;

    if (notificationRows.length > 0) {
      const { error: notificationError } = await admin
        .from("notifications")
        .insert(notificationRows);

      if (notificationError) {
        console.error(
          "Daily attendance notification insert failed:",
          notificationError
        );
      } else {
        notificationSent = true;
      }
    }

    return jsonResponse({
      success: true,
      message: isUpdate
        ? "Daily attendance report successfully updated."
        : "Daily attendance successfully submitted to HR.",
      updated: isUpdate,
      report: savedReport,
      summary: {
        totalEmployees,
        presentCount,
        absentCount,
        wfhCount,
        leaveCount,
      },
      notificationSent,
      ...(notificationSent
        ? {
            notificationsSent: notificationRows.length,
          }
        : {
            notificationWarning:
              "Report saved, but HR notifications could not be sent.",
          }),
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
