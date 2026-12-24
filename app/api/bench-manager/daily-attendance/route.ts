import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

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

async function getAccessToken(): Promise<string | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get("hrms_access_token")?.value;

  if (!token) return null;

  const claims = await verifyCognitoAccessToken(token);
  return claims ? token : null;
}

async function getManager(
  client: {
    query: (
      text: string,
      values?: unknown[]
    ) => Promise<{ rows: Record<string, unknown>[] }>;
  },
  actorId: string
): Promise<Manager | null> {
  const profileResult = await client.query(
    `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
    [actorId]
  );

  if (profileResult.rows[0]?.role !== "employee") {
    return null;
  }

  const managerResult = await client.query(
    `
      SELECT
        id,
        user_id,
        is_bench_manager,
        first_name,
        last_name
      FROM public.employees
      WHERE user_id = $1
      LIMIT 1
    `,
    [actorId]
  );

  const manager = managerResult.rows[0] as Manager | undefined;

  if (!manager || manager.is_bench_manager !== true) {
    return null;
  }

  return manager;
}

// ======================================================
// GET DAILY ATTENDANCE REPORT
// ======================================================

export async function GET(request: NextRequest) {
  try {
    const accessToken = await getAccessToken();

    if (!accessToken) {
      return jsonResponse(
        {
          success: false,
          error: "Unauthorized. Please log in again.",
        },
        401
      );
    }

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

    return await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const manager = await getManager(client, actorId);

        if (!manager) {
          return jsonResponse(
            {
              success: false,
              error:
                "Only bench managers can access this page.",
            },
            403
          );
        }

        const reportResult = await client.query(
          `
            SELECT *
            FROM public.daily_attendance_reports
            WHERE manager_employee_id = $1
              AND attendance_date = $2::date
            LIMIT 1
          `,
          [manager.id, attendanceDate]
        );

        const report = reportResult.rows[0] ?? null;

        return jsonResponse({
          success: true,
          submitted: Boolean(report),
          report,
        });
      }
    );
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
    const accessToken = await getAccessToken();

    if (!accessToken) {
      return jsonResponse(
        {
          success: false,
          error: "Unauthorized. Please log in again.",
        },
        401
      );
    }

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

    const submittedEmployees: Record<string, unknown>[] = [];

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

    return await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const manager = await getManager(client, actorId);

        if (!manager) {
          return jsonResponse(
            {
              success: false,
              error:
                "Only bench managers can access this page.",
            },
            403
          );
        }

        // --------------------------------------------------
        // GET MANAGER TEAM
        // --------------------------------------------------

        const teamResult = await client.query<TeamEmployee>(
          `
            SELECT
              id,
              employee_id,
              first_name,
              last_name,
              status,
              early_release_date
            FROM public.employees
            WHERE reporting_manager_id IS NULL
              AND COALESCE(is_reporting_manager, FALSE) = FALSE
              AND COALESCE(is_manager, FALSE) = FALSE
              AND COALESCE(is_bench_manager, FALSE) = FALSE
          `,
          [manager.id]
        );

        const assignedTeam = teamResult.rows
          .filter((employee) => {
            const status = normalizeEmployeeStatus(
              employee.status
            );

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
                "No eligible employees are assigned to this bench manager for the selected date.",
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

        const submittedIds = submittedEmployees.map(
          (employee) => getString(employee.employeeUuid)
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

          if (!assignedEmployee) continue;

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

        const existingResult = await client.query(
          `
            SELECT id, status
            FROM public.daily_attendance_reports
            WHERE manager_employee_id = $1
              AND attendance_date = $2::date
            LIMIT 1
          `,
          [manager.id, attendanceDate]
        );

        const existingReport = existingResult.rows[0] ?? null;
        const isUpdate = Boolean(existingReport);
        const now = new Date().toISOString();

        // --------------------------------------------------
        // SAVE REPORT
        // --------------------------------------------------

        let savedReport;

        if (existingReport) {
          const updateResult = await client.query(
            `
              UPDATE public.daily_attendance_reports
              SET
                manager_user_id = $1,
                total_employees = $2,
                present_count = $3,
                absent_count = $4,
                wfh_count = $5,
                leave_count = $6,
                employee_details = $7::jsonb,
                status = 'submitted',
                submitted_at = $8
              WHERE id = $9
              RETURNING *
            `,
            [
              actorId,
              totalEmployees,
              presentCount,
              absentCount,
              wfhCount,
              leaveCount,
              JSON.stringify(employeeDetails),
              now,
              existingReport.id,
            ]
          );

          savedReport = updateResult.rows[0];
        } else {
          const insertResult = await client.query(
            `
              INSERT INTO public.daily_attendance_reports (
                manager_employee_id,
                manager_user_id,
                attendance_date,
                total_employees,
                present_count,
                absent_count,
                wfh_count,
                leave_count,
                employee_details,
                status,
                submitted_at
              )
              VALUES (
                $1, $2, $3::date, $4, $5, $6, $7, $8,
                $9::jsonb, 'submitted', $10
              )
              RETURNING *
            `,
            [
              manager.id,
              actorId,
              attendanceDate,
              totalEmployees,
              presentCount,
              absentCount,
              wfhCount,
              leaveCount,
              JSON.stringify(employeeDetails),
              now,
            ]
          );

          savedReport = insertResult.rows[0];
        }

        if (!savedReport) {
          throw new Error("Daily attendance report save returned no row.");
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

          try {
            await client.query("SAVEPOINT leave_restore");

            await client.query(
              `
                SELECT public.restore_leave_for_attendance_date(
                  $1::uuid,
                  $2::date
                )
              `,
              [detail.employeeUuid, attendanceDate]
            );

            await client.query("RELEASE SAVEPOINT leave_restore");
          } catch (restorationError) {
            await client.query(
              "ROLLBACK TO SAVEPOINT leave_restore"
            );
            await client.query(
              "RELEASE SAVEPOINT leave_restore"
            );

            console.error(
              `Leave restoration failed for employee ${detail.employeeUuid}:`,
              restorationError
            );
          }
        }

        // --------------------------------------------------
        // GET HR AND CEO RECIPIENTS
        // --------------------------------------------------

        let recipients: { id: string }[];

        try {
          const recipientsResult = await client.query<{ id: string }>(
            `
              SELECT id
              FROM public.profiles
              WHERE role = ANY($1::text[])
            `,
            [["hr", "ceo"]]
          );

          recipients = recipientsResult.rows;
        } catch (recipientsError) {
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

        const notificationTitle = isUpdate
          ? "Daily Attendance Report Updated"
          : "Daily Attendance Report Submitted";

        const notificationMessage =
          `${managerName} ${isUpdate ? "updated" : "submitted"} the daily attendance report for ${attendanceDate}. ` +
          `Total: ${totalEmployees}, Present: ${presentCount}, ` +
          `Absent: ${absentCount}, WFH: ${wfhCount}, ` +
          `On Leave: ${leaveCount}. Report ID: ${savedReport.id}`;

        let notificationSent = false;

        if (recipients.length > 0) {
          try {
            await client.query(
              "SAVEPOINT attendance_notifications"
            );

            const values: unknown[] = [];
            const placeholders = recipients.map(
              (recipient, index) => {
                const offset = index * 7;

                values.push(
                  recipient.id,
                  manager.id,
                  notificationTitle,
                  notificationMessage,
                  "attendance",
                  false,
                  now
                );

                return `(
                  $${offset + 1},
                  $${offset + 2},
                  $${offset + 3},
                  $${offset + 4},
                  $${offset + 5},
                  $${offset + 6},
                  $${offset + 7}
                )`;
              }
            );

            await client.query(
              `
                INSERT INTO public.notifications (
                  recipient_user_id,
                  employee_id,
                  title,
                  message,
                  type,
                  is_read,
                  created_at
                )
                VALUES ${placeholders.join(", ")}
              `,
              values
            );

            await client.query(
              "RELEASE SAVEPOINT attendance_notifications"
            );

            notificationSent = true;
          } catch (notificationError) {
            await client.query(
              "ROLLBACK TO SAVEPOINT attendance_notifications"
            );
            await client.query(
              "RELEASE SAVEPOINT attendance_notifications"
            );

            console.error(
              "Daily attendance notification insert failed:",
              notificationError
            );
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
                notificationsSent: recipients.length,
              }
            : {
                notificationWarning:
                  "Report saved, but HR notifications could not be sent.",
              }),
        });
      }
    );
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
