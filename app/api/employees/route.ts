import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";

type EmployeeRow = Record<string, unknown>;

export async function GET(request: NextRequest) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }

  try {
    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        // Only HR and CEO can access the complete employee list.
        const profileResult = await client.query<{ role: string }>(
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

        if (!["hr", "ceo"].includes(profile.role)) {
          return {
            status: 403,
            body: {
              error: "You are not authorized to access the employee list.",
            },
          };
        }

        // Best-effort last-working-day reminders.
        // A savepoint prevents reminder failures from aborting the main transaction.
        try {
          await client.query("SAVEPOINT employee_reminders");

          try {
            // Calculate tomorrow's date in India Standard Time.
            const indiaToday = new Date(
              Date.now() + 330 * 60 * 1000
            )
              .toISOString()
              .slice(0, 10);

            const tomorrowDate = new Date(
              `${indiaToday}T00:00:00.000Z`
            );
            tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);
            const tomorrow = tomorrowDate.toISOString().slice(0, 10);

            const employeesDueResult = await client.query<{
              id: string;
              employee_id: string;
              first_name: string | null;
              last_name: string | null;
            }>(
              `SELECT
                 id,
                 employee_id,
                 first_name,
                 last_name
               FROM public.employees
               WHERE notice_status = 'notice_period'
                 AND planned_last_working_date = $1::date`,
              [tomorrow]
            );

            const employeesDue = employeesDueResult.rows;

            if (employeesDue.length > 0) {
              const hrUsersResult = await client.query<{ id: string }>(
                `SELECT id
                 FROM public.profiles
                 WHERE role IN ('hr', 'ceo')`
              );

              const hrUsers = hrUsersResult.rows;

              if (hrUsers.length > 0) {
                const employeeIds = employeesDue.map(
                  (employee) => employee.id
                );
                const recipientIds = hrUsers.map((hr) => hr.id);

                const existingResult = await client.query<{
                  employee_id: string;
                  recipient_user_id: string;
                  message: string;
                }>(
                  `SELECT employee_id, recipient_user_id, message
                   FROM public.notifications
                   WHERE title = $1
                     AND type = $2
                     AND employee_id = ANY($3::uuid[])
                     AND recipient_user_id = ANY($4::uuid[])`,
                  [
                    "Last Working Day Tomorrow",
                    "resignation",
                    employeeIds,
                    recipientIds,
                  ]
                );

                const existingNotifications = existingResult.rows;

                for (const employee of employeesDue) {
                  const employeeName = [
                    employee.first_name,
                    employee.last_name,
                  ]
                    .filter(Boolean)
                    .join(" ");

                  const message =
                    `Reminder: ${employeeName || employee.employee_id} ` +
                    `has their planned last working day tomorrow (${tomorrow}).`;

                  for (const hr of hrUsers) {
                    const alreadyExists = existingNotifications.some(
                      (notification) =>
                        notification.employee_id === employee.id &&
                        notification.recipient_user_id === hr.id &&
                        notification.message.includes(
                          `planned last working day tomorrow (${tomorrow}).`
                        )
                    );

                    if (!alreadyExists) {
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
                          employee.id,
                          hr.id,
                          "Last Working Day Tomorrow",
                          message,
                          "resignation",
                          false,
                        ]
                      );
                    }
                  }
                }
              }
            }

            await client.query("RELEASE SAVEPOINT employee_reminders");
          } catch (reminderError) {
            await client
              .query("ROLLBACK TO SAVEPOINT employee_reminders")
              .catch(() => undefined);

            await client
              .query("RELEASE SAVEPOINT employee_reminders")
              .catch(() => undefined);

            console.error(
              "Last-working-day reminder check failed:",
              reminderError
            );
          }
        } catch (reminderError) {
          console.error(
            "Could not establish last-working-day reminder savepoint:",
            reminderError
          );
        }

        const { searchParams } = new URL(request.url);
        const search = searchParams.get("search");
        const department = searchParams.get("department");
        const status = searchParams.get("status");
        const employmentType = searchParams.get("employment_type");

        // Retrieve employees with the same department and project/calendar
        // relationships previously returned by DataStore.getEmployees().
        const employeesResult = await client.query<EmployeeRow>(
          `SELECT
             e.*,
             CASE
               WHEN d.id IS NULL THEN NULL
               ELSE jsonb_build_object(
                 'id', d.id,
                 'name', d.name
               )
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
           LEFT JOIN public.departments d
             ON d.id = e.department_id
           LEFT JOIN public.projects p
             ON p.id = e.project_id
           LEFT JOIN public.holiday_calendars hc
             ON hc.id = p.calendar_id
           ORDER BY e.created_at DESC`
        );

        // Omit project when there is no assigned project, matching the
        // previous DataStore response where project was undefined.
        let employees: EmployeeRow[] = employeesResult.rows.map(
          ({ project, ...employee }) =>
            project ? { ...employee, project } : employee
        );

        if (search) {
          const searchLower = search.toLowerCase();

          employees = employees.filter((employee) => {
            const fullName =
              `${employee.first_name ?? ""} ${employee.last_name ?? ""}`
                .toLowerCase();

            const email =
              typeof employee.email === "string"
                ? employee.email.toLowerCase()
                : "";

            const employeeId =
              typeof employee.employee_id === "string"
                ? employee.employee_id.toLowerCase()
                : "";

            return (
              fullName.includes(searchLower) ||
              email.includes(searchLower) ||
              employeeId.includes(searchLower)
            );
          });
        }

        if (department && department !== "all") {
          employees = employees.filter(
            (employee) => employee.department_id === department
          );
        }

        if (status && status !== "all") {
          employees = employees.filter(
            (employee) => employee.status === status
          );
        }

        if (employmentType && employmentType !== "all") {
          employees = employees.filter(
            (employee) => employee.employment_type === employmentType
          );
        }

        return {
          status: 200,
          body: employees,
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "";

    if (message.startsWith("Unauthorized:")) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    if (message.includes("HRMS profile identity could not be resolved")) {
      return NextResponse.json(
        { error: "Unable to verify user permissions." },
        { status: 403 }
      );
    }

    console.error("API Error in GET /api/employees:", error);

    return NextResponse.json(
      { error: "Failed to load employees." },
      { status: 500 }
    );
  }
}

export async function POST() {
  return NextResponse.json(
    {
      error:
        "Direct employee creation is disabled. Employees must be created through the verified onboarding and joining conversion workflow.",
    },
    { status: 403 }
  );
}
