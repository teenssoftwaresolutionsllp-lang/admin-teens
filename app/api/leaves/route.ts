
import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { uploadToS3, deleteS3Object } from "@/lib/s3";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const MAX_SUPPORTING_FILE_SIZE = 5 * 1024 * 1024;

const ALLOWED_SUPPORTING_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
]);

function isValidDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

// Calendar days: includes Saturdays and Sundays.
function getInclusiveDays(
  startDate: string,
  endDate: string
): number {
  const start = new Date(`${startDate}T00:00:00.000Z`).getTime();
  const end = new Date(`${endDate}T00:00:00.000Z`).getTime();

  return Math.floor((end - start) / 86400000) + 1;
}

// Working days: excludes Saturdays and Sundays.
function getWorkingDays(
  startDate: string,
  endDate: string
): number {
  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T00:00:00.000Z`);

  let totalDays = 0;
  const current = new Date(start);

  while (current <= end) {
    const day = current.getUTCDay();

    if (day !== 0 && day !== 6) {
      totalDays++;
    }

    current.setUTCDate(current.getUTCDate() + 1);
  }

  return totalDays;
}

function addCalendarDays(
  startDate: string,
  days: number
): string {
  const date = new Date(`${startDate}T00:00:00.000Z`);

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}

async function uploadSupportingDocument(
  employeeId: string,
  file: File
): Promise<{ path: string }> {
  if (file.size <= 0) {
    throw new Error("Please select a valid supporting document.");
  }

  if (file.size > MAX_SUPPORTING_FILE_SIZE) {
    throw new Error("Supporting document must be smaller than 5 MB.");
  }

  if (!ALLOWED_SUPPORTING_TYPES.has(file.type)) {
    throw new Error(
      "Upload a PDF, JPG, JPEG, or PNG supporting document."
    );
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const key = `leave-medical-documents/${employeeId}/${crypto.randomUUID()}-${safeName}`;

  try {
    await uploadToS3({
      key,
      body: Buffer.from(await file.arrayBuffer()),
      contentType: file.type,
      contentLength: file.size,
    });
  } catch (error) {
    console.error("S3 supporting document upload failed:", error);
    throw new Error("Supporting document upload failed.");
  }

  return { path: key };
}

export async function GET(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const requestedEmployeeId = searchParams.get("employeeId") || undefined;

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query(
          `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
          [actorId]
        );

        const role = String(profileResult.rows[0]?.role ?? "").toLowerCase();
        const canViewAnyEmployee = ["hr", "ceo", "admin"].includes(role);

        const ownEmployeeResult = await client.query(
          `SELECT id, user_id, joining_date
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId]
        );

        const ownEmployee = ownEmployeeResult.rows[0];

        let employeeId = requestedEmployeeId;

        if (!canViewAnyEmployee) {
          if (!ownEmployee) {
            return {
              status: 403,
              body: { error: "Employee access required." },
            };
          }

          if (requestedEmployeeId && requestedEmployeeId !== ownEmployee.id) {
            return {
              status: 403,
              body: { error: "You can only view your own leave information." },
            };
          }

          employeeId = ownEmployee.id;
        }

        if (employeeId) {
          const employeeCheck = await client.query(
            `SELECT id FROM public.employees WHERE id = $1 LIMIT 1`,
            [employeeId]
          );

          if (!employeeCheck.rows[0]) {
            return {
              status: 404,
              body: { error: "Employee not found." },
            };
          }
        }

        const requestParams: string[] = [];
        let whereClause = "";

        if (employeeId) {
          requestParams.push(employeeId);
          whereClause = "WHERE lr.employee_id = $1";
        }

        const requestsResult = await client.query(
          `SELECT
             lr.*,
             jsonb_build_object(
               'id', e.id,
               'employee_id', e.employee_id,
               'first_name', e.first_name,
               'last_name', e.last_name,
               'profile_photo_url', e.profile_photo_url,
               'department_id', e.department_id,
               'department',
                 CASE
                   WHEN d.id IS NULL THEN NULL
                   ELSE jsonb_build_object('id', d.id, 'name', d.name)
                 END
             ) AS employee,
             CASE
               WHEN lt.id IS NULL THEN NULL
               ELSE to_jsonb(lt)
             END AS leave_type
           FROM public.leave_requests lr
           JOIN public.employees e ON e.id = lr.employee_id
           LEFT JOIN public.departments d ON d.id = e.department_id
           LEFT JOIN public.leave_types lt ON lt.id = lr.leave_type_id
           ${whereClause}
           ORDER BY lr.created_at DESC`,
          requestParams
        );

        const leaveTypesResult = await client.query(
          `SELECT * FROM public.leave_types ORDER BY name ASC`
        );

        let leaveBalances: Record<string, unknown>[] = [];

        if (employeeId) {
          const employeeResult = await client.query(
            `SELECT id, joining_date::text AS joining_date
             FROM public.employees
             WHERE id = $1
             LIMIT 1`,
            [employeeId]
          );

          const employee = employeeResult.rows[0];
          const joiningDateString = employee?.joining_date
            ? String(employee.joining_date).split("T")[0]
            : "";

          if (!/^\d{4}-\d{2}-\d{2}$/.test(joiningDateString)) {
            throw new Error("Employee joining date is missing or invalid.");
          }

          const joiningDate = new Date(`${joiningDateString}T00:00:00.000Z`);

          if (Number.isNaN(joiningDate.getTime())) {
            throw new Error("Employee joining date is missing or invalid.");
          }

          const joiningYear = joiningDate.getUTCFullYear();
          const joiningMonth = joiningDate.getUTCMonth();
          const joiningDay = joiningDate.getUTCDate();
          const selectedYear = new Date().getFullYear();

          if (selectedYear >= joiningYear) {
            const activeTypes = leaveTypesResult.rows.filter((type) => {
              const code = String(type.code ?? "").trim().toUpperCase();
              return type.is_active &&
                ["CL", "SL", "EL", "ML", "PL"].includes(code);
            });

            const approvedResult = await client.query(
              `SELECT employee_id, leave_type_id, start_date, end_date,
                      total_days, status
               FROM public.leave_requests
               WHERE employee_id = $1
                 AND status = 'approved'
                 AND end_date >= $2::date
                 AND start_date <= $3::date`,
              [
                employeeId,
                `${joiningYear}-01-01`,
                `${selectedYear}-12-31`,
              ]
            );

            const approvedRequests = approvedResult.rows;

            const getYearlyUsedDays = (
              leaveTypeId: string,
              year: number
            ): number => {
              const periodStart = Date.UTC(year, 0, 1);
              const periodEnd = Date.UTC(year, 11, 31);

              return approvedRequests
                .filter((item) => item.leave_type_id === leaveTypeId)
                .reduce((total, item) => {
                  const startText = String(item.start_date).split("T")[0];
                  const endText = String(item.end_date).split("T")[0];
                  const start = new Date(`${startText}T00:00:00.000Z`).getTime();
                  const end = new Date(`${endText}T00:00:00.000Z`).getTime();

                  if (
                    !Number.isFinite(start) ||
                    !Number.isFinite(end) ||
                    end < start
                  ) return total;

                  const overlapStart = Math.max(start, periodStart);
                  const overlapEnd = Math.min(end, periodEnd);

                  if (overlapEnd < overlapStart) return total;

                  const totalCalendarDays =
                    Math.floor((end - start) / 86400000) + 1;
                  const overlappingDays =
                    Math.floor((overlapEnd - overlapStart) / 86400000) + 1;
                  const requestedDays = Number(item.total_days ?? 0);

                  if (totalCalendarDays <= 0 || requestedDays <= 0) {
                    return total;
                  }

                  return total +
                    (requestedDays * overlappingDays) / totalCalendarDays;
                }, 0);
            };

            const getAnnualCredits = (
              code: string,
              year: number
            ): number => {
              if (year < joiningYear) return 0;
              if (year > joiningYear) return 12;

              let joiningMonthCredits = 0;

              if (joiningDay <= 15) {
                joiningMonthCredits = 1;
              } else if (joiningDay <= 25) {
                joiningMonthCredits = code === "CL" ? 1 : 0;
              }

              return joiningMonthCredits + (11 - joiningMonth);
            };

            const balancesToSave: Array<{
              employee_id: string;
              leave_type_id: string;
              year: number;
              allocated_days: number;
              used_days: number;
              balance_days: number;
            }> = [];

            for (const leaveType of activeTypes) {
              const code = String(leaveType.code ?? "")
                .trim()
                .toUpperCase();

              const usedDays = getYearlyUsedDays(
                leaveType.id,
                selectedYear
              );

              let allocatedDays = 0;

              if (code === "CL") {
                let carryForward = 0;

                for (
                  let previousYear = joiningYear;
                  previousYear < selectedYear;
                  previousYear++
                ) {
                  const previousAllocation =
                    getAnnualCredits("CL", previousYear) + carryForward;
                  const previousUsed = getYearlyUsedDays(
                    leaveType.id,
                    previousYear
                  );
                  const previousBalance = Math.max(
                    0,
                    previousAllocation - previousUsed
                  );

                  carryForward = Number(
                    (previousBalance * 0.5).toFixed(2)
                  );
                }

                allocatedDays =
                  getAnnualCredits("CL", selectedYear) + carryForward;
              } else if (code === "SL") {
                allocatedDays = getAnnualCredits("SL", selectedYear);
              } else if (["EL", "ML", "PL"].includes(code)) {
                allocatedDays = Math.max(
                  0,
                  Number(leaveType.annual_quota ?? 0)
                );
              }

              const balanceDays = Math.max(0, allocatedDays - usedDays);

              balancesToSave.push({
                employee_id: employeeId,
                leave_type_id: leaveType.id,
                year: selectedYear,
                allocated_days: Number(allocatedDays.toFixed(2)),
                used_days: Number(usedDays.toFixed(2)),
                balance_days: Number(balanceDays.toFixed(2)),
              });
            }

            if (balancesToSave.length > 0) {
              const savedResult = await client.query(
                `INSERT INTO public.employee_leave_balances
                   (employee_id, leave_type_id, year,
                    allocated_days, used_days, balance_days)
                 SELECT
                   x.employee_id, x.leave_type_id, x.year,
                   x.allocated_days, x.used_days, x.balance_days
                 FROM jsonb_to_recordset($1::jsonb) AS x(
                   employee_id uuid,
                   leave_type_id uuid,
                   year integer,
                   allocated_days numeric,
                   used_days numeric,
                   balance_days numeric
                 )
                 ON CONFLICT (employee_id, leave_type_id, year)
                 DO UPDATE SET
                   allocated_days = EXCLUDED.allocated_days,
                   used_days = EXCLUDED.used_days,
                   balance_days = EXCLUDED.balance_days
                 RETURNING *`,
                [JSON.stringify(balancesToSave)]
              );

              leaveBalances = savedResult.rows.map((balance) => ({
                ...balance,
                leave_type: activeTypes.find(
                  (type) => type.id === balance.leave_type_id
                ) ?? null,
              }));
            }
          }
        }

        return {
          status: 200,
          body: {
            success: true,
            requests: requestsResult.rows,
            leaveRequests: requestsResult.rows,
            leaveTypes: leaveTypesResult.rows,
            leaveBalances,
          },
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (error: unknown) {
    console.error("GET /api/leaves error:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to load leave information.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  let uploadedPath: string | null = null;

  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const contentType = request.headers.get("content-type") || "";

    let body: Record<string, unknown>;
    let supportingFile: File | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();

      body = Object.fromEntries(
        Array.from(formData.entries())
          .filter(([, value]) => typeof value === "string")
          .map(([key, value]) => [key, value])
      );

      const newFile = formData.get("supportingDocument");
      const oldFile = formData.get("medicalDocument");
      const fileValue = newFile || oldFile;

      if (fileValue instanceof File && fileValue.size > 0) {
        supportingFile = fileValue;
      }
    } else {
      body = await request.json();
    }

    const employeeId = String(body.employeeId || "");
    const leaveTypeId = String(body.leaveTypeId || "");
    const startDate = String(body.startDate || "");
    const endDate = String(body.endDate || "");

    const reason =
      typeof body.reason === "string" ? body.reason.trim() : "";

    const isHalfDay =
      body.isHalfDay === true || body.isHalfDay === "true";

    const submittedDays = Number(body.totalDays);
    let days = submittedDays;

    const halfDayDuration =
      body.leaveDuration === "first_half" ||
      body.leaveDuration === "second_half"
        ? body.leaveDuration
        : null;

    const maternityDays = Number(
      body.maternityDays ?? body.specialLeaveDuration
    );

    const paternityDuration = Number(body.specialLeaveDuration);

    if (
      !employeeId ||
      !leaveTypeId ||
      !startDate ||
      !endDate ||
      body.totalDays === undefined ||
      body.totalDays === null
    ) {
      return NextResponse.json(
        { error: "Missing required leave fields." },
        { status: 400 }
      );
    }

    if (!isValidDate(startDate) || !isValidDate(endDate)) {
      return NextResponse.json(
        { error: "Please provide valid leave dates." },
        { status: 400 }
      );
    }

    if (endDate < startDate) {
      return NextResponse.json(
        { error: "To Date cannot be before From Date." },
        { status: 400 }
      );
    }

    if (!Number.isFinite(submittedDays) || submittedDays <= 0) {
      return NextResponse.json(
        { error: "Please select a valid leave duration." },
        { status: 400 }
      );
    }

    if (
      isHalfDay &&
      (startDate !== endDate ||
        submittedDays !== 0.5 ||
        !halfDayDuration)
    ) {
      return NextResponse.json(
        {
          error:
            "Half-day leave must be for one date, total 0.5 days, and specify First Half or Second Half.",
        },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query(
          `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
          [actorId]
        );

        const role = String(
          profileResult.rows[0]?.role ?? ""
        ).toLowerCase();

        const isAdmin = ["hr", "ceo", "admin"].includes(role);

        const employeeResult = await client.query(
          `SELECT
             id, user_id, joining_date::text AS joining_date, gender,
             reporting_manager_id, first_name, last_name
           FROM public.employees
           WHERE id = $1
           LIMIT 1`,
          [employeeId]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return {
            status: 404,
            body: {
              error: "Employee record not found. Please contact HR.",
            },
          };
        }

        const isOwnEmployee =
          employee.id === employeeId &&
          employee.user_id === actorId;

        if (!isOwnEmployee && !isAdmin) {
          return {
            status: 403,
            body: {
              error:
                "You are not authorized to submit leave for this employee.",
            },
          };
        }

        const joiningDate = employee.joining_date
          ? String(employee.joining_date).split("T")[0]
          : "";

        if (!isValidDate(joiningDate)) {
          return {
            status: 400,
            body: {
              error:
                "Your joining date is not available. Please contact HR.",
            },
          };
        }

        if (startDate < joiningDate) {
          return {
            status: 400,
            body: {
              error: `You cannot apply for leave before your joining date (${joiningDate}).`,
            },
          };
        }

        const leaveTypeResult = await client.query(
          `SELECT id, name, code, is_active
           FROM public.leave_types
           WHERE id = $1
           LIMIT 1`,
          [leaveTypeId]
        );

        const leaveType = leaveTypeResult.rows[0];

        if (!leaveType || !leaveType.is_active) {
          return {
            status: 400,
            body: { error: "Invalid or inactive leave type." },
          };
        }

        const code = String(leaveType.code ?? "")
          .trim()
          .toUpperCase();

        if (!["CL", "SL", "EL", "LOP", "ML", "PL"].includes(code)) {
          return {
            status: 400,
            body: { error: "Unsupported leave type." },
          };
        }

        const inclusiveDays = getInclusiveDays(startDate, endDate);
        const workingDays = getWorkingDays(startDate, endDate);

        if (code === "ML" || code === "PL") {
          if (!supportingFile) {
            return {
              status: 400,
              body: {
                error:
                  "Upload a supporting document for maternity or paternity leave.",
              },
            };
          }

          if (isHalfDay) {
            return {
              status: 400,
              body: {
                error:
                  "Maternity and paternity leave cannot be half-day.",
              },
            };
          }

          const employeeGender = String(
            employee.gender || ""
          ).toLowerCase();

          if (code === "ML") {
            if (employeeGender !== "female") {
              return {
                status: 400,
                body: {
                  error:
                    "Maternity leave is available for female employees only.",
                },
              };
            }

            if (![90, 180].includes(maternityDays)) {
              return {
                status: 400,
                body: {
                  error:
                    "Select maternity leave for 3 months (90 days) or 6 months (180 days).",
                },
              };
            }

            const expectedEndDate = addCalendarDays(
              startDate,
              maternityDays - 1
            );

            if (
              inclusiveDays !== maternityDays ||
              endDate !== expectedEndDate ||
              submittedDays !== maternityDays
            ) {
              return {
                status: 400,
                body: {
                  error: `For ${maternityDays} days of maternity leave, the end date must be ${expectedEndDate} and the total duration must be ${maternityDays} days.`,
                },
              };
            }

            days = maternityDays;
          }

          if (code === "PL") {
            if (employeeGender !== "male") {
              return {
                status: 400,
                body: {
                  error:
                    "Paternity leave is available for male employees only.",
                },
              };
            }

            if (![2, 7, 14, 21, 28].includes(paternityDuration)) {
              return {
                status: 400,
                body: {
                  error:
                    "Select paternity leave for 2 days, 1, 2, 3, or 4 weeks.",
                },
              };
            }

            if (
              inclusiveDays !== paternityDuration ||
              submittedDays !== paternityDuration
            ) {
              return {
                status: 400,
                body: {
                  error:
                    "Paternity leave duration must match the selected calendar dates.",
                },
              };
            }

            days = paternityDuration;
          }
        } else if (!isHalfDay) {
          const expectedDays =
            code === "LOP" ? workingDays : inclusiveDays;

          if (Math.abs(submittedDays - expectedDays) > 0.001) {
            return {
              status: 400,
              body: {
                error:
                  code === "LOP"
                    ? "LOP duration must match the working days (excluding Saturday and Sunday)."
                    : "Leave duration must match the calendar days (including Saturday and Sunday).",
                expectedDays,
                submittedDays,
              },
            };
          }

          days = expectedDays;
        }

        if (isHalfDay) {
          days = 0.5;
        }

        const reportingManagerId = employee.reporting_manager_id;

        if (!reportingManagerId) {
          return {
            status: 400,
            body: {
              error:
                "No reporting manager is assigned to this employee. Please contact HR before applying for leave.",
            },
          };
        }

        const managerResult = await client.query(
          `SELECT id, user_id, first_name, last_name
           FROM public.employees
           WHERE id = $1
           LIMIT 1`,
          [reportingManagerId]
        );

        const manager = managerResult.rows[0];

        if (!manager || !manager.user_id) {
          return {
            status: 400,
            body: {
              error:
                "The assigned reporting manager does not have a linked user account. Please contact HR.",
            },
          };
        }

        const overlapResult = await client.query(
          `SELECT id, leave_type_id, start_date, end_date, status
           FROM public.leave_requests
           WHERE employee_id = $1
             AND status IN (
               'pending', 'pending_manager', 'pending_hr', 'approved'
             )
             AND start_date <= $3::date
             AND end_date >= $2::date`,
          [employeeId, startDate, endDate]
        );

        const overlappingLeaves = overlapResult.rows;

        if (overlappingLeaves.length > 0) {
          const conflictingLeave = overlappingLeaves[0];

          return {
            status: 409,
            body: {
              success: false,
              code: "LEAVE_DATE_OVERLAP",
              error:
                `You already have a ${conflictingLeave.status} leave request ` +
                `from ${conflictingLeave.start_date} to ${conflictingLeave.end_date}. ` +
                "You cannot apply for leave on overlapping dates.",
              overlappingLeaves,
            },
          };
        }

        if (supportingFile) {
          const uploaded = await uploadSupportingDocument(
            employeeId,
            supportingFile
          );
          uploadedPath = uploaded.path;
        }

        const leaveDuration =
          isHalfDay
            ? halfDayDuration
            : code === "ML"
              ? maternityDays
              : code === "PL"
                ? paternityDuration
                : null;

        const leaveDurationUnit =
          code === "ML" || code === "PL" ? "days" : null;

        const leaveInsertResult = await client.query(
          `INSERT INTO public.leave_requests (
             employee_id,
             leave_type_id,
             start_date,
             end_date,
             total_days,
             is_half_day,
             reason,
             status,
             leave_duration,
             leave_duration_unit,
             supporting_document_url
           )
           VALUES (
             $1, $2, $3::date, $4::date, $5, $6,
             $7, 'pending_manager', $8, $9, $10
           )
           RETURNING *`,
          [
            employeeId,
            leaveTypeId,
            startDate,
            endDate,
            days,
            isHalfDay,
            reason || "Personal Leave",
            leaveDuration,
            leaveDurationUnit,
            uploadedPath,
          ]
        );

        const leaveReq = leaveInsertResult.rows[0];

        // Notification failure must not undo the leave request.
        await client.query("SAVEPOINT manager_notification");

        try {
          const notificationMessage =
            `${employee.first_name || ""} ${employee.last_name || ""}`.trim() +
            ` has submitted a ${leaveType.name} leave request from ${startDate} to ${endDate}.`;

          await client.query(
            `INSERT INTO public.notifications (
               recipient_user_id, title, message, type, is_read
             )
             VALUES ($1, $2, $3, $4, $5)`,
            [
              manager.user_id,
              "New Leave Request",
              notificationMessage,
              "manager_leave",
              false,
            ]
          );

          await client.query("RELEASE SAVEPOINT manager_notification");

          console.log(
            "Reporting Manager leave notification created:",
            manager.user_id
          );
        } catch (notificationError) {
          await client.query(
            "ROLLBACK TO SAVEPOINT manager_notification"
          );
          await client.query(
            "RELEASE SAVEPOINT manager_notification"
          );

          console.error(
            "Reporting Manager notification creation failed:",
            notificationError
          );
        }

        return {
          status: 201,
          body: {
            success: true,
            leaveRequest: {
              ...leaveReq,
              ...(supportingFile && uploadedPath
                ? { supporting_document_url: uploadedPath }
                : {}),
              ...(code === "ML"
                ? {
                    leave_duration: String(maternityDays),
                    leave_duration_unit: "days",
                  }
                : {}),
              ...(code === "PL"
                ? {
                    leave_duration: String(paternityDuration),
                    leave_duration_unit: "days",
                  }
                : {}),
            },
          },
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error: unknown) {
    console.error("POST /api/leaves error:", error);

    if (uploadedPath) {
      try {
        await deleteS3Object(uploadedPath);
      } catch (cleanupError) {
        console.error(
          "Supporting document cleanup error:",
          cleanupError
        );
      }
    }

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to submit leave application.",
      },
      { status: 500 }
    );
  }
}
