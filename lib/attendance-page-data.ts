import type { AttendanceLog, Employee, HolidayCalendar, Project } from "@/lib/types";

type DbClient = {
  query: (sql: string, values?: unknown[]) => Promise<{ rows: any[] }>;
};

export type ApprovedAttendanceLeave = {
  id: string;
  employee_id: string;
  start_date: string;
  end_date: string;
  total_days: number;
  is_half_day: boolean;
  leave_duration: "first_half" | "second_half" | null;
  leave_type: { id: string; name: string; code: string }[] | null;
};

export type AttendanceSetting = {
  setting_key: string;
  employee_id: string | null;
  count_approved_leaves_toward_weekly_minimum: boolean;
  updated_by: string | null;
  updated_at: string;
};

export async function loadAttendancePageData(client: DbClient) {
  const [logsResult, leavesResult, settingsResult, calendarsResult, projectsResult, employeesResult] =
    await Promise.all([
      client.query(
        `SELECT * FROM public.attendance_logs ORDER BY attendance_date DESC`
      ),
      client.query(
        `SELECT lr.id, lr.employee_id, lr.start_date, lr.end_date,
                lr.total_days, COALESCE(lr.is_half_day, false) AS is_half_day,
                lr.leave_duration,
                CASE WHEN lt.id IS NULL THEN NULL
                     ELSE jsonb_build_array(jsonb_build_object(
                       'id', lt.id, 'name', lt.name, 'code', lt.code
                     )) END AS leave_type
         FROM public.leave_requests lr
         LEFT JOIN public.leave_types lt ON lt.id = lr.leave_type_id
         WHERE lr.status = 'approved'`
      ),
      client.query(
        `SELECT setting_key, employee_id,
                count_approved_leaves_toward_weekly_minimum,
                updated_by, updated_at
         FROM public.attendance_settings`
      ),
      client.query(
        `SELECT hc.*,
                COALESCE(
                  jsonb_agg(
                    jsonb_build_object(
                      'id', h.id, 'calendar_id', h.calendar_id,
                      'holiday_date', h.holiday_date, 'title', h.title,
                      'is_optional', h.is_optional, 'is_working_day', h.is_working_day
                    ) ORDER BY h.holiday_date
                  ) FILTER (WHERE h.id IS NOT NULL),
                  '[]'::jsonb
                ) AS holidays
         FROM public.holiday_calendars hc
         LEFT JOIN public.holidays h
           ON h.calendar_id = hc.id
          AND h.holiday_type = 'regular'
          AND h.status = 'active'
         GROUP BY hc.id
         ORDER BY hc.calendar_year DESC, hc.name`
      ),
      client.query(
        `SELECT p.*,
                CASE WHEN hc.id IS NULL THEN NULL
                     ELSE to_jsonb(hc) || jsonb_build_object(
                       'holidays',
                       COALESCE((
                         SELECT jsonb_agg(jsonb_build_object(
                           'id', h.id, 'calendar_id', h.calendar_id,
                           'holiday_date', h.holiday_date, 'title', h.title,
                           'is_optional', h.is_optional, 'is_working_day', h.is_working_day
                         ) ORDER BY h.holiday_date)
                         FROM public.holidays h
                         WHERE h.calendar_id = hc.id
                           AND h.holiday_type = 'regular'
                           AND h.status = 'active'
                       ), '[]'::jsonb)
                     ) END AS calendar
         FROM public.projects p
         LEFT JOIN public.holiday_calendars hc ON hc.id = p.calendar_id
         ORDER BY p.name`
      ),
      client.query(
        `SELECT e.*,
                CASE WHEN d.id IS NULL THEN NULL
                     ELSE jsonb_build_object('id', d.id, 'name', d.name)
                END AS department,
                CASE WHEN p.id IS NULL THEN NULL
                     ELSE to_jsonb(p) || jsonb_build_object('calendar', p.calendar)
                END AS project
         FROM public.employees e
         LEFT JOIN public.departments d ON d.id = e.department_id
         LEFT JOIN (
           SELECT p.*,
                  CASE WHEN hc.id IS NULL THEN NULL
                       ELSE to_jsonb(hc) || jsonb_build_object(
                         'holidays',
                         COALESCE((
                           SELECT jsonb_agg(jsonb_build_object(
                             'id', h.id, 'calendar_id', h.calendar_id,
                             'holiday_date', h.holiday_date, 'title', h.title,
                             'is_optional', h.is_optional, 'is_working_day', h.is_working_day
                           ) ORDER BY h.holiday_date)
                           FROM public.holidays h
                           WHERE h.calendar_id = hc.id
                             AND h.holiday_type = 'regular'
                             AND h.status = 'active'
                         ), '[]'::jsonb)
                       ) END AS calendar
           FROM public.projects p
           LEFT JOIN public.holiday_calendars hc ON hc.id = p.calendar_id
         ) p ON p.id = e.project_id
         ORDER BY e.first_name, e.last_name`
      ),
    ]);

  const attendanceSettings = settingsResult.rows as AttendanceSetting[];
  return {
    logs: logsResult.rows as AttendanceLog[],
    approvedLeaves: leavesResult.rows as ApprovedAttendanceLeave[],
    attendanceSettings,
    globalAttendanceSetting:
      attendanceSettings.find((setting) => setting.setting_key === "global") ?? null,
    holidayCalendars: calendarsResult.rows as HolidayCalendar[],
    projects: projectsResult.rows as Project[],
    employees: employeesResult.rows as Employee[],
  };
}
