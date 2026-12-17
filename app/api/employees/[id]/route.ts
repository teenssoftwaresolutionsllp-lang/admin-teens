import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";

type EmployeeRow = Record<string, any>;

type RouteParams = {
  params: Promise<{ id: string }>;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function addCalendarDays(dateString: string, days: number): string | null {
  const date = new Date(`${dateString}T00:00:00.000Z`);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function getDateString(value: unknown): string | null {
  if (!value) return null;

  const date = new Date(String(value));

  if (Number.isNaN(date.getTime())) return null;

  return date.toISOString().slice(0, 10);
}

function errorResponse(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : "";

  if (message.startsWith("Unauthorized:")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (message.includes("profile identity could not be resolved")) {
    return NextResponse.json(
      { error: "Unable to verify user permissions." },
      { status: 403 }
    );
  }

  return NextResponse.json(
    { error: message || fallback },
    { status: 500 }
  );
}

export async function GET(
  request: NextRequest,
  props: RouteParams
) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return NextResponse.json(
      { error: "Unauthorized. Please log in." },
      { status: 401 }
    );
  }

  try {
    const { id } = await props.params;

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query<{ role: string | null }>(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const profile = profileResult.rows[0];

        if (!profile) {
          return {
            status: 403,
            body: { error: "Unable to verify user permissions." },
          };
        }

        const role = String(profile.role || "").toLowerCase();

        if (!["hr", "ceo", "employee"].includes(role)) {
          return {
            status: 403,
            body: {
              error: "You are not authorized to access this employee record.",
            },
          };
        }

        const employeeResult = await client.query<EmployeeRow>(
          `SELECT
             e.*,
             CASE
               WHEN d.id IS NULL THEN NULL
               ELSE jsonb_build_object('id', d.id, 'name', d.name)
             END AS department,
             CASE
               WHEN p.id IS NULL THEN NULL
               ELSE
                 to_jsonb(p) ||
                 jsonb_build_object(
                   'calendar',
                   CASE
                     WHEN hc.id IS NULL THEN NULL
                     ELSE to_jsonb(hc)
                   END
                 )
             END AS project
           FROM public.employees e
           LEFT JOIN public.departments d ON d.id = e.department_id
           LEFT JOIN public.projects p ON p.id = e.project_id
           LEFT JOIN public.holiday_calendars hc ON hc.id = p.calendar_id
           WHERE ${
             UUID_REGEX.test(id) ? "e.id" : "e.employee_id"
           } = $1
           LIMIT 1`,
          [id]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return {
            status: 404,
            body: { error: "Employee not found." },
          };
        }

        if (role === "employee" && employee.user_id !== actorId) {
          return {
            status: 403,
            body: {
              error: "You are not authorized to access this employee record.",
            },
          };
        }

        const documentsResult = await client.query(
          `SELECT *
           FROM public.employee_documents
           WHERE employee_id = $1`,
          [employee.id]
        );

        const { project, ...employeeWithoutProject } = employee;

        return {
          status: 200,
          body: {
            employee: project
              ? { ...employeeWithoutProject, project }
              : employeeWithoutProject,
            documents: documentsResult.rows || [],
          },
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("API Error in GET /api/employees/[id]:", error);
    return errorResponse(error, "Internal server error");
  }
}

export async function PUT(
  request: NextRequest,
  props: RouteParams
) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return NextResponse.json(
      { error: "Unauthorized. Please log in." },
      { status: 401 }
    );
  }

  try {
    const { id } = await props.params;
    const rawBody = await request.json();

    if (
      !rawBody ||
      typeof rawBody !== "object" ||
      Array.isArray(rawBody)
    ) {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const updateData: Record<string, any> = Object.fromEntries(
      Object.entries(rawBody).map(([key, value]) => [
        key,
        typeof value === "string" && value.trim() === "" ? null : value,
      ])
    );

    if (
      Object.prototype.hasOwnProperty.call(
        updateData,
        "reporting_manager_id"
      ) ||
      Object.prototype.hasOwnProperty.call(
        updateData,
        "is_reporting_manager"
      )
    ) {
      return NextResponse.json(
        {
          error:
            "Reporting manager assignments and permissions must be managed through the authorized reporting manager workflow.",
        },
        { status: 403 }
      );
    }

    // These values are controlled by the server from project settings.
    delete updateData.retained_calendar_id;
    delete updateData.retained_shift_start_time;
    delete updateData.retained_shift_end_time;
    delete updateData.retained_grace_period_minutes;
    delete updateData.retained_half_day_cutoff_minutes;
    delete updateData.retained_project_id;

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        if (updateData.department_id) {
          const departmentResult = await client.query(
            `SELECT id
             FROM public.departments
             WHERE id = $1
             LIMIT 1`,
            [updateData.department_id]
          );

          if (departmentResult.rows.length === 0) {
            return {
              status: 400,
              body: {
                error:
                  "Invalid department selected. Please select a valid department.",
              },
            };
          }
        }

        // Lock the employee row while validating and applying this update.
        const currentResult = await client.query<EmployeeRow>(
          `SELECT *
           FROM public.employees
           WHERE ${UUID_REGEX.test(id) ? "id" : "employee_id"} = $1
           LIMIT 1
           FOR UPDATE`,
          [id]
        );

        const currentEmployee = currentResult.rows[0];

        if (!currentEmployee) {
          return {
            status: 404,
            body: { error: "Employee not found" },
          };
        }

        const profileResult = await client.query<{ role: string | null }>(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const profile = profileResult.rows[0];

        if (!profile) {
          return {
            status: 403,
            body: { error: "Unable to verify user permissions." },
          };
        }

        const userRole = String(profile.role || "").toLowerCase();
        const isAdmin = ["hr", "ceo"].includes(userRole);

        if (!isAdmin && currentEmployee.user_id !== actorId) {
          return {
            status: 403,
            body: {
              error:
                "You are not authorized to update this employee record.",
            },
          };
        }

        const adminOnlyFields = [
          "project_id",
          "status",
          "notice_status",
          "resignation_date",
          "notice_period_days",
          "planned_last_working_date",
          "early_release_date",
          "early_release_reason",
          "early_release_by",
          "early_release_recorded_at",
          "exit_date",
          "temporary_login_days",
          "temporary_login_expires_at",
        ];

        if (!isAdmin) {
          const attemptedAdminChange = adminOnlyFields.some(
            (field) =>
              Object.prototype.hasOwnProperty.call(updateData, field) &&
              String(updateData[field] ?? "") !==
                String(currentEmployee[field] ?? "")
          );

          if (attemptedAdminChange) {
            return {
              status: 403,
              body: {
                error:
                  "Only HR and CEO can update resignation, notice-period, and exit details.",
              },
            };
          }
        }

        // Project changes retain the project's calendar and shift settings.
        const projectChanged =
          Object.prototype.hasOwnProperty.call(updateData, "project_id") &&
          String(currentEmployee.project_id ?? "") !==
            String(updateData.project_id ?? "");

        if (projectChanged) {
          const projectIdToRetain =
            updateData.project_id || currentEmployee.project_id;

          if (projectIdToRetain) {
            const projectResult = await client.query<{
              id: string;
              calendar_id: string | null;
              shift_start_time: string | null;
              shift_end_time: string | null;
              grace_period_minutes: number | null;
              half_day_cutoff_minutes: number | null;
            }>(
              `SELECT
                 id,
                 calendar_id,
                 shift_start_time,
                 shift_end_time,
                 grace_period_minutes,
                 half_day_cutoff_minutes
               FROM public.projects
               WHERE id = $1
               LIMIT 1`,
              [projectIdToRetain]
            );

            const project = projectResult.rows[0];

            if (!project) {
              return {
                status: 400,
                body: { error: "Selected project was not found." },
              };
            }

            if (
              !project.calendar_id ||
              !project.shift_start_time ||
              !project.shift_end_time
            ) {
              return {
                status: 400,
                body: {
                  error:
                    "The project must have a holiday calendar and shift timings configured.",
                },
              };
            }

            updateData.retained_project_id = project.id;
            updateData.retained_calendar_id = project.calendar_id;
            updateData.retained_shift_start_time =
              project.shift_start_time;
            updateData.retained_shift_end_time = project.shift_end_time;
            updateData.retained_grace_period_minutes =
              project.grace_period_minutes;
            updateData.retained_half_day_cutoff_minutes =
              project.half_day_cutoff_minutes;
          }
        }

        const oldStatus = String(
          currentEmployee.status || ""
        ).toLowerCase();

        const newStatus =
          typeof updateData.status === "string"
            ? updateData.status.toLowerCase()
            : oldStatus;

        // Starting or continuing a notice period.
        if (
          newStatus === "on_notice" ||
          updateData.notice_status === "notice_period"
        ) {
          const resignationDate = getDateString(
            updateData.resignation_date ??
              currentEmployee.resignation_date
          );

          const noticeDays = Number(
            updateData.notice_period_days ??
              currentEmployee.notice_period_days
          );

          if (
            !resignationDate ||
            !Number.isInteger(noticeDays) ||
            noticeDays < 1 ||
            noticeDays > 365
          ) {
            return {
              status: 400,
              body: {
                error:
                  "Provide a valid resignation date and notice period between 1 and 365 days.",
              },
            };
          }

          const plannedDate = addCalendarDays(
            resignationDate,
            noticeDays
          );

          if (!plannedDate) {
            return {
              status: 400,
              body: { error: "Invalid resignation date." },
            };
          }

          updateData.status = "resigned";
          updateData.resignation_date = resignationDate;
          updateData.notice_period_days = noticeDays;
          updateData.planned_last_working_date = plannedDate;
          updateData.notice_status = "notice_period";
          updateData.exit_date = null;
          updateData.early_release_date = null;
          updateData.early_release_reason = null;
          updateData.early_release_by = null;
          updateData.early_release_recorded_at = null;
        }

        // Early release from an active notice period.
        if (
          updateData.notice_status === "early_release" ||
          updateData.early_release_date
        ) {
          const releaseDate = getDateString(
            updateData.early_release_date
          );

          const releaseReason = String(
            updateData.early_release_reason ?? ""
          ).trim();

          if (!releaseDate) {
            return {
              status: 400,
              body: {
                error: "Please provide the actual early-release date.",
              },
            };
          }

          if (!releaseReason) {
            return {
              status: 400,
              body: { error: "A reason is required for early release." },
            };
          }

          if (
            currentEmployee.status?.toLowerCase() !== "on_notice" &&
            currentEmployee.notice_status !== "notice_period"
          ) {
            return {
              status: 400,
              body: {
                error:
                  "Only employees in a notice period can be released early.",
              },
            };
          }

          updateData.status = "resigned";
          updateData.notice_status = "early_release";
          updateData.early_release_date = releaseDate;
          updateData.early_release_reason = releaseReason;
          updateData.exit_date = releaseDate;
          updateData.planned_last_working_date =
            updateData.planned_last_working_date ??
            currentEmployee.planned_last_working_date;
          updateData.early_release_recorded_at =
            new Date().toISOString();
        }

        // Normal notice-period completion.
        if (updateData.notice_status === "notice_completed") {
          const plannedDate = getDateString(
            updateData.planned_last_working_date ??
              currentEmployee.planned_last_working_date
          );

          if (!plannedDate) {
            return {
              status: 400,
              body: {
                error: "The planned last working date is missing.",
              },
            };
          }

          if (
            currentEmployee.status?.toLowerCase() !== "on_notice" &&
            currentEmployee.notice_status !== "notice_period"
          ) {
            return {
              status: 400,
              body: {
                error:
                  "Only employees in a notice period can complete it.",
              },
            };
          }

          updateData.status = "resigned";
          updateData.notice_status = "notice_completed";
          updateData.exit_date = plannedDate;
        }

        const isStartingNoticePeriod =
          updateData.notice_status === "notice_period" &&
          currentEmployee.notice_status !== "notice_period";

        const isCompletingNoticePeriod =
          ["notice_completed", "early_release"].includes(
            String(updateData.notice_status || "")
          ) &&
          currentEmployee.notice_status === "notice_period";

        const isLegacyExit =
          ["resigned", "laid_off", "terminated"].includes(newStatus) &&
          newStatus !== oldStatus &&
          !isStartingNoticePeriod &&
          !isCompletingNoticePeriod;

        if (isLegacyExit || isCompletingNoticePeriod) {
          const loginDays = Number(updateData.temporary_login_days);

          if (
            !Number.isFinite(loginDays) ||
            loginDays < 0 ||
            loginDays > 45
          ) {
            return {
              status: 400,
              body: {
                error:
                  "Temporary login access must be between 0 and 45 days.",
              },
            };
          }

          const finalExitDate =
            updateData.exit_date || currentEmployee.exit_date;

          const expiryBase = finalExitDate
            ? new Date(`${finalExitDate}T23:59:59.000Z`)
            : new Date();

          if (Number.isNaN(expiryBase.getTime())) {
            return {
              status: 400,
              body: { error: "Invalid exit date." },
            };
          }

          expiryBase.setUTCDate(
            expiryBase.getUTCDate() + loginDays
          );

          updateData.temporary_login_days = loginDays;
          updateData.temporary_login_expires_at =
            expiryBase.toISOString();
        }

        if (newStatus === "active") {
          updateData.temporary_login_expires_at = null;
        }

        // Discover valid columns from PostgreSQL before constructing UPDATE.
        const columnsResult = await client.query<{ column_name: string }>(
          `SELECT column_name
           FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'employees'`
        );

        const validColumns = new Set(
          columnsResult.rows.map((row) => row.column_name)
        );

        const protectedColumns = new Set([
          "id",
          "user_id",
          "created_at",
          "updated_at",
          "reporting_manager_id",
          "is_reporting_manager",
        ]);

        const entries = Object.entries(updateData);

        for (const [column] of entries) {
          if (!validColumns.has(column)) {
            throw new Error(
              `Invalid employee field: ${column}`
            );
          }

          if (protectedColumns.has(column)) {
            throw new Error(
              `Updating employee field "${column}" is not permitted.`
            );
          }

          if (!/^[a-z_][a-z0-9_]*$/i.test(column)) {
            throw new Error("Invalid employee field name.");
          }
        }

        const assignments = entries.map(
          ([column], index) => `"${column}" = $${index + 1}`
        );

        assignments.push("updated_at = NOW()");

        const values = entries.map(([, value]) => value);

        const updateResult = await client.query(
          `UPDATE public.employees
           SET ${assignments.join(", ")}
           WHERE id = $${values.length + 1}
           RETURNING id`,
          [...values, currentEmployee.id]
        );

        if (updateResult.rows.length === 0) {
          return {
            status: 404,
            body: {
              error: "Employee not found or update failed.",
            },
          };
        }

        const updatedResult = await client.query<EmployeeRow>(
          `SELECT
             e.*,
             CASE
               WHEN d.id IS NULL THEN NULL
               ELSE jsonb_build_object('id', d.id, 'name', d.name)
             END AS department
           FROM public.employees e
           LEFT JOIN public.departments d ON d.id = e.department_id
           WHERE e.id = $1
           LIMIT 1`,
          [currentEmployee.id]
        );

        const updated = updatedResult.rows[0];

        // Best-effort notice-completion notifications.
        // Notification failures must not undo the employee update.
        if (
          updateData.notice_status === "notice_completed" &&
          currentEmployee.notice_status !== "notice_completed"
        ) {
          try {
            await client.query(
              "SAVEPOINT notice_completion_notifications"
            );

            try {
              const employeeName = [
                updated?.first_name,
                updated?.last_name,
              ]
                .filter(Boolean)
                .join(" ");

              const hrResult = await client.query<{ id: string }>(
                `SELECT id
                 FROM public.profiles
                 WHERE role = 'hr'`
              );

              const notifications: Array<{
                recipientId: string;
                title: string;
                message: string;
              }> = [];

              if (updated?.user_id) {
                notifications.push({
                  recipientId: updated.user_id,
                  title: "Notice Period Completed",
                  message:
                    "Your notice period has been completed.",
                });
              }

              for (const hr of hrResult.rows) {
                notifications.push({
                  recipientId: hr.id,
                  title: "Notice Period Completed",
                  message:
                    `The notice period for ${employeeName || "an employee"} ` +
                    "has been completed.",
                });
              }

              for (const notification of notifications) {
                await client.query(
                  `INSERT INTO public.notifications (
                     employee_id,
                     recipient_user_id,
                     title,
                     message,
                     type,
                     is_read
                   )
                   VALUES ($1, $2, $3, $4, $5, $6)`,
                  [
                    currentEmployee.id,
                    notification.recipientId,
                    notification.title,
                    notification.message,
                    "resignation",
                    false,
                  ]
                );
              }

              await client.query(
                "RELEASE SAVEPOINT notice_completion_notifications"
              );
            } catch (notificationError) {
              await client
                .query(
                  "ROLLBACK TO SAVEPOINT notice_completion_notifications"
                )
                .catch(() => undefined);

              await client
                .query(
                  "RELEASE SAVEPOINT notice_completion_notifications"
                )
                .catch(() => undefined);

              console.error(
                "Failed to create notice-completion notifications:",
                notificationError
              );
            }
          } catch (notificationError) {
            console.error(
              "Could not establish notice-completion notification savepoint:",
              notificationError
            );
          }
        }

        return {
          status: 200,
          body: updated,
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
    });
  } catch (error) {
    console.error("API Error in PUT /api/employees/[id]:", error);
    return errorResponse(error, "Internal server error");
  }
}
