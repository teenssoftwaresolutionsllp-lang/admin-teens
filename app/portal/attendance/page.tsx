import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  AttendanceLog,
  AttendanceRegularization,
  Employee,
  HolidayCalendar,
  LeaveRequest,
  LeaveType,
  Project,
} from "@/lib/types";

import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import EmployeeAttendanceView from "@/components/portal/EmployeeAttendanceView";

export const dynamic = "force-dynamic";

function getLocalDateParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);

  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
  };
}

function getDateKey(date: Date, timezone: string): string {
  const parts = getLocalDateParts(date, timezone);

  return [
    parts.year,
    String(parts.month).padStart(2, "0"),
    String(parts.day).padStart(2, "0"),
  ].join("-");
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  date.setUTCDate(date.getUTCDate() + days);

  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function getShiftAttendanceDate(
  now: Date,
  startTime: string,
  endTime: string,
  timezone: string
): string {
  const local = getLocalDateParts(now, timezone);
  const today = getDateKey(now, timezone);

  const [startHour, startMinute] = startTime.split(":").map(Number);
  const [endHour, endMinute] = endTime.split(":").map(Number);

  const startMinutes = startHour * 60 + startMinute;
  const endMinutes = endHour * 60 + endMinute;
  const currentMinutes = local.hour * 60 + local.minute;

  const isOvernight = endMinutes <= startMinutes;

  if (isOvernight && currentMinutes < endMinutes) {
    return addDaysToDateKey(today, -1);
  }

  return today;
}

export default async function EmployeeAttendancePage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken) {
    redirect("/login");
  }

  const claims = await verifyCognitoAccessToken(accessToken);

  if (!claims) {
    redirect("/login");
  }

  const pageData = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      // 1. Find employee using the existing HRMS profile UUID.
      let employeeResult = await client.query(
        `SELECT
           e.*,
           e.joining_date::text AS joining_date,
           jsonb_build_object(
             'id', d.id,
             'name', d.name
           ) AS department
         FROM public.employees e
         LEFT JOIN public.departments d ON d.id = e.department_id
         WHERE e.user_id = $1
         LIMIT 1`,
        [actorId]
      );

      // 2. Preserve the old normalized-email fallback.
      if (employeeResult.rows.length === 0) {
        const profileResult = await client.query(
          `SELECT email
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const profileEmail = profileResult.rows[0]?.email;

        if (profileEmail) {
          employeeResult = await client.query(
            `SELECT
               e.*,
               e.joining_date::text AS joining_date,
               jsonb_build_object(
                 'id', d.id,
                 'name', d.name
               ) AS department
             FROM public.employees e
             LEFT JOIN public.departments d ON d.id = e.department_id
             WHERE LOWER(BTRIM(e.email)) = LOWER(BTRIM($1))
             LIMIT 1`,
            [profileEmail]
          );
        }
      }

      const employee = employeeResult.rows[0] as Employee | undefined;

      if (!employee) {
        return { employee: null };
      }

      // 3. Load only the projects relevant to this employee.
      const projectIds = [
        employee.project_id,
        employee.retained_project_id,
      ].filter((id): id is string => Boolean(id));

      const projectsResult = await client.query(
        `SELECT
           id,
           name,
           client_country,
           timezone,
           calendar_id,
           shift_start_time,
           shift_end_time,
           grace_period_minutes,
           half_day_cutoff_minutes
         FROM public.projects
         WHERE id = ANY($1::uuid[])
            OR (
              $2::uuid IS NOT NULL
              AND calendar_id = $2::uuid
            )`,
        [projectIds, employee.retained_calendar_id || null]
      );

      const projects = projectsResult.rows as Project[];

      const assignedProject =
        projects.find((item) => item.id === employee.project_id) || null;

      const retainedProject = employee.retained_project_id
        ? projects.find(
            (item) => item.id === employee.retained_project_id
          ) || null
        : null;

      const retainedCalendarProject =
        !assignedProject &&
        !retainedProject &&
        employee.retained_calendar_id
          ? projects.find(
              (item) =>
                item.calendar_id === employee.retained_calendar_id
            ) || null
          : null;

      const baseProject =
        assignedProject ||
        retainedProject ||
        retainedCalendarProject;

      if (!baseProject) {
        return {
          employee,
          project: null,
        };
      }

      const isUsingRetainedSettings = !assignedProject;

      const calendarId = isUsingRetainedSettings
        ? employee.retained_calendar_id || baseProject.calendar_id
        : baseProject.calendar_id;

      // 4. Load the selected calendar and its holidays.
      const calendarResult = await client.query(
        `SELECT
           hc.*,
           COALESCE(
             jsonb_agg(
               to_jsonb(h)
               ORDER BY h.holiday_date
             ) FILTER (WHERE h.id IS NOT NULL),
             '[]'::jsonb
           ) AS holidays
         FROM public.holiday_calendars hc
         LEFT JOIN public.holidays h ON h.calendar_id = hc.id
         WHERE hc.id = $1
         GROUP BY hc.id
         LIMIT 1`,
        [calendarId]
      );

      const calendar = calendarResult.rows[0] as
        | HolidayCalendar
        | undefined;

      const project: Project = {
        ...baseProject,

        ...(isUsingRetainedSettings
          ? {
              shift_start_time:
                employee.retained_shift_start_time ||
                baseProject.shift_start_time,

              shift_end_time:
                employee.retained_shift_end_time ||
                baseProject.shift_end_time,

              grace_period_minutes:
                employee.retained_grace_period_minutes ??
                baseProject.grace_period_minutes,

              half_day_cutoff_minutes:
                employee.retained_half_day_cutoff_minutes ??
                baseProject.half_day_cutoff_minutes,
            }
          : {}),

        calendar: calendar || undefined,
      };

      // 5. Resolve the attendance date using the effective shift.
      let timezone = "Asia/Kolkata";
      let shiftStart = "09:00";
      let shiftEnd = "18:00";

      if (employee.project_id) {
        if (!assignedProject) {
          throw new Error(
            "Employee has a project assignment, but the project could not be found."
          );
        }

        timezone = assignedProject.timezone || "Asia/Kolkata";
        shiftStart = assignedProject.shift_start_time;
        shiftEnd = assignedProject.shift_end_time;
      } else if (
        employee.retained_shift_start_time &&
        employee.retained_shift_end_time
      ) {
        shiftStart = employee.retained_shift_start_time;
        shiftEnd = employee.retained_shift_end_time;
      } else if (employee.shift_type === "night") {
        shiftStart = "18:30";
        shiftEnd = "03:30";
      }

      const attendanceDate = getShiftAttendanceDate(
        new Date(),
        shiftStart,
        shiftEnd,
        timezone
      );

      // 6. Load today's attendance, then check for an unfinished
      // overnight session on the previous attendance date.
      let todayResult = await client.query(
        `SELECT al.*,
           to_char(al.attendance_date, 'YYYY-MM-DD') AS attendance_date_text
         FROM public.attendance_logs al
         WHERE employee_id = $1
           AND attendance_date = $2
         LIMIT 1`,
        [employee.id, attendanceDate]
      );

      if (todayResult.rows.length === 0) {
        const previousDate = addDaysToDateKey(attendanceDate, -1);

        todayResult = await client.query(
          `SELECT al.*,
           to_char(al.attendance_date, 'YYYY-MM-DD') AS attendance_date_text
         FROM public.attendance_logs al
           WHERE employee_id = $1
             AND attendance_date = $2
             AND check_out_time IS NULL
             AND check_in_time IS NOT NULL
           LIMIT 1`,
          [employee.id, previousDate]
        );
      }

      const todayRow = todayResult.rows[0] as
        | (AttendanceLog & { attendance_date_text?: string })
        | undefined;

      const todayLog: AttendanceLog | null = todayRow
        ? {
            ...todayRow,
            attendance_date: todayRow.attendance_date_text ?? String(todayRow.attendance_date),
          }
        : null;

      // 7. Load this employee's attendance history.
      const historyResult = await client.query(
        `SELECT al.*,
           to_char(al.attendance_date, 'YYYY-MM-DD') AS attendance_date_text
         FROM public.attendance_logs al
         WHERE employee_id = $1
         ORDER BY attendance_date DESC`,
        [employee.id]
      );

      // 8. Load only this employee's regularization requests.
      const regularizationsResult = await client.query(
        `SELECT
           ar.*,
           jsonb_build_object(
             'id', e.id,
             'employee_id', e.employee_id,
             'first_name', e.first_name,
             'last_name', e.last_name,
             'email', e.email,
             'profile_photo_url', e.profile_photo_url
           ) AS employee
         FROM public.attendance_regularizations ar
         LEFT JOIN public.employees e ON e.id = ar.employee_id
         WHERE ar.employee_id = $1
         ORDER BY ar.created_at DESC`,
        [employee.id]
      );

      // 9. Load this employee's leave requests and leave types.
      const leaveRequestsResult = await client.query(
        `SELECT
           lr.*,
           lr.start_date::text AS start_date,
           lr.end_date::text AS end_date,
           CASE
             WHEN lt.id IS NULL THEN NULL
             ELSE to_jsonb(lt)
           END AS leave_type,
           jsonb_build_object(
             'id', e.id,
             'employee_id', e.employee_id,
             'first_name', e.first_name,
             'last_name', e.last_name,
             'profile_photo_url', e.profile_photo_url,
             'department_id', e.department_id,
             'department', CASE
               WHEN d.id IS NULL THEN NULL
               ELSE jsonb_build_object(
                 'id', d.id,
                 'name', d.name
               )
             END
           ) AS employee
         FROM public.leave_requests lr
         LEFT JOIN public.leave_types lt ON lt.id = lr.leave_type_id
         LEFT JOIN public.employees e ON e.id = lr.employee_id
         LEFT JOIN public.departments d ON d.id = e.department_id
         WHERE lr.employee_id = $1
         ORDER BY lr.created_at DESC`,
        [employee.id]
      );

      const leaveTypesResult = await client.query(
        `SELECT *
         FROM public.leave_types
         WHERE is_active = TRUE
         ORDER BY name ASC`
      );

      return {
        employee,
        project,
        todayLog,
        historyLogs: historyResult.rows.map((row) => ({
          ...row,
          attendance_date: row.attendance_date_text ?? String(row.attendance_date),
        })),
        regularizations: regularizationsResult.rows,
        leaveRequests: leaveRequestsResult.rows,
        leaveTypes: leaveTypesResult.rows,
      };
    }
  );

  if (!pageData.employee) {
    return (
      <div className="p-8 text-center text-slate-500">
        Employee not found. Please contact HR to link your account.
      </div>
    );
  }

  if (!pageData.project) {
    return (
      <div className="p-8 text-center text-slate-500">
        No assigned or retained project/holiday calendar is configured.
        Please contact HR.
      </div>
    );
  }

  return (
    <EmployeeAttendanceView
      employee={pageData.employee}
      project={pageData.project}
      todayLog={pageData.todayLog as AttendanceLog | null}
      historyLogs={pageData.historyLogs as AttendanceLog[]}
      regularizations={
        pageData.regularizations as AttendanceRegularization[]
      }
      leaveRequests={pageData.leaveRequests as LeaveRequest[]}
      leaveTypes={pageData.leaveTypes as LeaveType[]}
    />
  );
}
