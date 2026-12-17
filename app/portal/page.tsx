import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import ClockInWidget from "@/components/portal/ClockInWidget";
import Link from "next/link";
import Image from "next/image";
import {
  CalendarDays,
  CalendarCheck,
  CalendarPlus,
  Clock,
  FileText,
  UserRoundPen,
  Bell,
  PartyPopper,
  Calendar,
  ArrowRight,
  Sun,
} from "lucide-react";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function EmployeePortalPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken) {
    redirect("/login");
  }

  const claims = await verifyCognitoAccessToken(accessToken);

  if (!claims) {
    redirect("/login");
  }

  const employee = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const result = await client.query(
        `SELECT
           e.*,
           jsonb_build_object(
             'id', d.id,
             'name', d.name
           ) AS department,
           CASE
             WHEN p.id IS NULL THEN NULL
             ELSE jsonb_build_object(
               'id', p.id,
               'name', p.name,
               'client_country', p.client_country,
               'timezone', p.timezone,
               'calendar_id', p.calendar_id,
               'shift_start_time', p.shift_start_time,
               'shift_end_time', p.shift_end_time,
               'grace_period_minutes', p.grace_period_minutes,
               'half_day_cutoff_minutes', p.half_day_cutoff_minutes
             )
           END AS project
         FROM public.employees e
         LEFT JOIN public.departments d ON d.id = e.department_id
         LEFT JOIN public.projects p ON p.id = e.project_id
         WHERE e.user_id = $1
         LIMIT 1`,
        [actorId]
      );

      return result.rows[0] ?? null;
    }
  );

  if (!employee) {
    return (
      <div className="max-w-3xl mx-auto mt-10 rounded-xl border border-amber-200 bg-amber-50 p-6">
        <h2 className="text-lg font-bold text-amber-900">
          Employee Profile Not Linked
        </h2>
        <p className="mt-2 text-sm text-amber-800">
          Your login is not linked to an employee profile. Please contact HR
          to complete the account linking.
        </p>
      </div>
    );
  }

  const employeeId = employee.id;

  // --------------------------------------------------
// UPCOMING COMPANY EVENTS
// --------------------------------------------------

const eventsNow = new Date().toISOString();

type CompanyEventMedia = {
  id: string;
  event_id: string;
  image_url: string;
  alt_text?: string | null;
  sort_order?: number;
};

type CompanyEvent = {
  id: string;
  title: string;
  description?: string | null;
  event_date: string;
  end_date?: string | null;
  location?: string | null;
  media: CompanyEventMedia[];
};

const eventData = await withCognitoTransaction(
  accessToken,
  async (client) => {
    const eventsResult = await client.query(
      `SELECT id, title, description, event_date, end_date, location
       FROM public.company_events
       WHERE event_type = 'event'
         AND status = 'published'
         AND event_date IS NOT NULL
         AND event_date >= $1
         AND (expires_at IS NULL OR expires_at > $1)
       ORDER BY event_date ASC`,
      [eventsNow]
    );

    const eventIds = eventsResult.rows.map((event) => event.id);
    let mediaRows: CompanyEventMedia[] = [];

    if (eventIds.length > 0) {
      const mediaResult = await client.query(
        `SELECT id, event_id, image_url, alt_text, sort_order
         FROM public.company_event_media
         WHERE event_id = ANY($1::uuid[])
         ORDER BY sort_order ASC`,
        [eventIds]
      );
      mediaRows = mediaResult.rows;
    }

    return { events: eventsResult.rows, media: mediaRows };
  }
);

const upcomingEvents: CompanyEvent[] = eventData.events.map((event) => ({
  ...event,
  media: eventData.media.filter((photo) => photo.event_id === event.id),
}));

  const now = new Date();

  const effectiveShift = (() => {
    if (employee.project_id) {
      if (!employee.project) {
        throw new Error(
          "Employee has a project assignment, but the project could not be found."
        );
      }

      return {
        startTime: employee.project.shift_start_time,
        endTime: employee.project.shift_end_time,
        timezone: employee.project.timezone || "Asia/Kolkata",
      };
    }

    if (
      employee.retained_shift_start_time &&
      employee.retained_shift_end_time
    ) {
      return {
        startTime: employee.retained_shift_start_time,
        endTime: employee.retained_shift_end_time,
        timezone: "Asia/Kolkata",
      };
    }

    if (employee.shift_type === "night") {
      return {
        startTime: "18:30",
        endTime: "03:30",
        timezone: "Asia/Kolkata",
      };
    }

    return {
      startTime: "09:00",
      endTime: "18:00",
      timezone: "Asia/Kolkata",
    };
  })();

  const localParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: effectiveShift.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const localPart = (type: string) =>
    localParts.find((part) => part.type === type)?.value ?? "";

  const localDateKey =
    `${localPart("year")}-${localPart("month")}-${localPart("day")}`;

  const currentYear = Number(localPart("year"));
  const currentMonthKey = localDateKey.slice(0, 7);

  // --------------------------------------------------
  // TIMESHEET REMINDER FROM REPORTING MANAGER
  // --------------------------------------------------

  // Calculate Monday of the current week in the employee's shift timezone.
  const weekDate = new Date(`${localDateKey}T00:00:00.000Z`);
  const daysSinceMonday = (weekDate.getUTCDay() + 6) % 7;
  weekDate.setUTCDate(weekDate.getUTCDate() - daysSinceMonday);
  const currentWeekStart = weekDate.toISOString().slice(0, 10);

  const timesheetReminderData = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const reminderResult = await client.query(
        `SELECT id, title, message, type, created_at
         FROM public.notifications
         WHERE recipient_user_id = $1
           AND type = 'timesheet_not_submitted'
         ORDER BY created_at DESC
         LIMIT 1`,
        [actorId]
      );

      const timesheetResult = await client.query(
        `SELECT id, status
         FROM public.employee_timesheets
         WHERE employee_id = $1
           AND week_start_date = $2::date
         LIMIT 1`,
        [employeeId, currentWeekStart]
      );

      return {
        reminder: reminderResult.rows[0] ?? null,
        timesheet: timesheetResult.rows[0] ?? null,
      };
    }
  );

  const isTimesheetSubmitted =
    String(timesheetReminderData.timesheet?.status ?? "").toLowerCase() ===
    "submitted";

  const showTimesheetReminder =
    Boolean(timesheetReminderData.reminder) && !isTimesheetSubmitted;

  const monthStart = new Date(
    `${currentMonthKey}-01T00:00:00.000Z`
  );

  const nextMonthDate = new Date(monthStart);
  nextMonthDate.setUTCMonth(nextMonthDate.getUTCMonth() + 1);
  const nextMonthStart = nextMonthDate;

  const localMinutes =
    Number(localPart("hour")) * 60 + Number(localPart("minute"));

  const shiftStartMinutes =
    Number(String(effectiveShift.startTime).slice(0, 2)) * 60 +
    Number(String(effectiveShift.startTime).slice(3, 5));

  const shiftEndMinutes =
    Number(String(effectiveShift.endTime).slice(0, 2)) * 60 +
    Number(String(effectiveShift.endTime).slice(3, 5));

  const isOvernightShift = shiftEndMinutes <= shiftStartMinutes;

  const previousDate = new Date(`${localDateKey}T00:00:00.000Z`);
  previousDate.setUTCDate(previousDate.getUTCDate() - 1);

  const previousDateKey = previousDate.toISOString().slice(0, 10);

  const attendanceDate =
    isOvernightShift && localMinutes < shiftEndMinutes
      ? previousDateKey
      : localDateKey;

  const previousAttendanceDate = (() => {
    const date = new Date(`${attendanceDate}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() - 1);
    return date.toISOString().slice(0, 10);
  })();

  const dashboardData = await withCognitoTransaction(
    accessToken,
    async (client) => {
      const [
        todayResult,
        attendanceResult,
        leaveResult,
        leaveTypeResult,
        payslipResult,
      ] = await Promise.all([
        client.query(
          `SELECT *
           FROM public.attendance_logs
           WHERE employee_id = $1
             AND attendance_date IN ($2::date, $3::date)
           ORDER BY attendance_date DESC`,
          [employeeId, attendanceDate, previousAttendanceDate]
        ),
        client.query(
          `SELECT *
           FROM public.attendance_logs
           WHERE employee_id = $1
             AND attendance_date >= $2::date
             AND attendance_date < $3::date
           ORDER BY attendance_date DESC`,
          [
            employeeId,
            monthStart.toISOString().slice(0, 10),
            nextMonthStart.toISOString().slice(0, 10),
          ]
        ),
        client.query(
          `SELECT *
           FROM public.leave_requests
           WHERE employee_id = $1
           ORDER BY created_at DESC`,
          [employeeId]
        ),
        client.query(
          `SELECT *
           FROM public.leave_types
           WHERE is_active = true
             AND code IN ('CL', 'SL', 'EL', 'ML', 'PL')
           ORDER BY code`
        ),
        client.query(
          `SELECT *
           FROM public.payslips
           WHERE employee_id = $1
           ORDER BY payroll_year DESC, payroll_month DESC`,
          [employeeId]
        ),
      ]);

      const todayLog = todayResult.rows.find(
        (item) => String(item.attendance_date).slice(0, 10) === attendanceDate
      );

      const previousActiveLog = todayResult.rows.find(
        (item) =>
          String(item.attendance_date).slice(0, 10) === previousAttendanceDate &&
          item.check_in_time &&
          !item.check_out_time
      );

      return {
        todayAttendance: todayLog ?? previousActiveLog ?? null,
        attendanceLogs: attendanceResult.rows,
        leaveRequests: leaveResult.rows,
        leaveTypes: leaveTypeResult.rows,
        payslips: payslipResult.rows,
      };
    }
  );

  const todayAttendance = dashboardData.todayAttendance;
  const attendanceLogs = dashboardData.attendanceLogs;
  const leaveRequests = dashboardData.leaveRequests;
  const leaveTypes = dashboardData.leaveTypes;
  const payslips = dashboardData.payslips;

  // Calculate leave balances in memory. Do not write to RDS here.
  const joiningDateValue = employee.joining_date;
  const joiningDateString =
    joiningDateValue instanceof Date
      ? joiningDateValue.toISOString().slice(0, 10)
      : String(joiningDateValue ?? "").split("T")[0];

  if (!/^\d{4}-\d{2}-\d{2}$/.test(joiningDateString)) {
    throw new Error("Employee joining date is missing or invalid.");
  }

  const joiningDate = new Date(`${joiningDateString}T00:00:00Z`);

  if (Number.isNaN(joiningDate.getTime())) {
    throw new Error("Employee joining date is missing or invalid.");
  }

  const joiningYear = joiningDate.getUTCFullYear();
  const joiningMonth = joiningDate.getUTCMonth();
  const joiningDay = joiningDate.getUTCDate();

  const approvedLeaveRequests = leaveRequests.filter(
    (request: { status?: string }) =>
      String(request.status ?? "").toLowerCase() === "approved"
  );

  const getYearlyUsedDays = (
    leaveTypeId: string,
    selectedYear: number
  ): number => {
    const yearStart = Date.UTC(selectedYear, 0, 1);
    const yearEnd = Date.UTC(selectedYear, 11, 31);
    let totalUsedDays = 0;

    for (const request of approvedLeaveRequests) {
      if (request.leave_type_id !== leaveTypeId) continue;

      const startDateString = String(request.start_date ?? "").slice(0, 10);
      const endDateString = String(request.end_date ?? "").slice(0, 10);

      const requestStart = Date.parse(`${startDateString}T00:00:00Z`);
      const requestEnd = Date.parse(`${endDateString}T00:00:00Z`);

      if (
        !Number.isFinite(requestStart) ||
        !Number.isFinite(requestEnd) ||
        requestEnd < requestStart
      ) {
        continue;
      }

      const overlapStart = Math.max(requestStart, yearStart);
      const overlapEnd = Math.min(requestEnd, yearEnd);

      if (overlapStart > overlapEnd) continue;

      const totalCalendarDays =
        Math.round((requestEnd - requestStart) / 86400000) + 1;
      const overlappingDays =
        Math.round((overlapEnd - overlapStart) / 86400000) + 1;
      const requestedDays = Number(request.total_days ?? 0);

      if (requestedDays <= 0 || totalCalendarDays <= 0) continue;

      totalUsedDays +=
        (requestedDays * overlappingDays) / totalCalendarDays;
    }

    return totalUsedDays;
  };

  const getAnnualCredits = (
    code: string,
    selectedYear: number
  ): number => {
    if (selectedYear < joiningYear) return 0;
    if (selectedYear > joiningYear) return 12;

    let joiningMonthCredits = 0;

    if (joiningDay <= 15) {
      joiningMonthCredits = 1;
    } else if (joiningDay <= 25 && code === "CL") {
      joiningMonthCredits = 1;
    }

    return joiningMonthCredits + (11 - joiningMonth);
  };

  const leaveBalances =
    currentYear < joiningYear
      ? []
      : leaveTypes.map((leaveType: {
          id: string;
          code: string;
          annual_quota?: number | null;
        }) => {
          const code = String(leaveType.code).toUpperCase();
          const usedDays = getYearlyUsedDays(leaveType.id, currentYear);

          let allocatedDays = 0;

          if (code === "CL") {
            let carryForward = 0;

            for (
              let selectedYear = joiningYear;
              selectedYear < currentYear;
              selectedYear++
            ) {
              const previousAllocation =
                getAnnualCredits("CL", selectedYear) + carryForward;
              const previousUsed = getYearlyUsedDays(
                leaveType.id,
                selectedYear
              );
              const previousBalance = Math.max(
                0,
                previousAllocation - previousUsed
              );

              carryForward = Number((previousBalance * 0.5).toFixed(2));
            }

            allocatedDays =
              getAnnualCredits("CL", currentYear) + carryForward;
          } else if (code === "SL") {
            allocatedDays = getAnnualCredits("SL", currentYear);
          } else if (["EL", "ML", "PL"].includes(code)) {
            allocatedDays = Math.max(
              0,
              Number(leaveType.annual_quota ?? 0)
            );
          }

          const balanceDays = Math.max(0, allocatedDays - usedDays);

          return {
            employee_id: employeeId,
            leave_type_id: leaveType.id,
            year: currentYear,
            allocated_days: Number(allocatedDays.toFixed(2)),
            used_days: Number(usedDays.toFixed(2)),
            balance_days: Number(balanceDays.toFixed(2)),
            leave_type: leaveType,
          };
        });
  const latestPayslip = payslips[0] ?? null;
  const project = employee.project ?? null;

  // --------------------------------------------------
  // SHIFT-WISE UPCOMING HOLIDAYS
  // --------------------------------------------------

  type HolidayItem = {
    id: string;
    title: string;
    holiday_date: string;
    calendar_id?: string;
  };

  type HolidayCalendar = {
    id: string;
    country_name?: string;
    timezone?: string;
    shift_type?: string;
    calendar_year?: number;
    holidays?: HolidayItem[];
  };

  let holidays: HolidayItem[] = [];

  const holidayCalendars = (await withCognitoTransaction(
    accessToken,
    async (client) => {
      const result = await client.query(
        `SELECT
           hc.id,
           hc.country_name,
           hc.timezone,
           hc.shift_type,
           hc.calendar_year,
           COALESCE(
             json_agg(
               json_build_object(
                 'id', h.id,
                 'title', h.title,
                 'holiday_date', h.holiday_date,
                 'calendar_id', h.calendar_id
               )
               ORDER BY h.holiday_date
             ) FILTER (WHERE h.id IS NOT NULL),
             '[]'::json
           ) AS holidays
         FROM public.holiday_calendars hc
         LEFT JOIN public.holidays h ON h.calendar_id = hc.id
         GROUP BY hc.id
         ORDER BY hc.country_name, hc.calendar_year, hc.shift_type`
      );
      return result.rows as HolidayCalendar[];
    }
  ));

  // Normalize shift names before comparing.
  const normalizeShift = (value: unknown): string => {
    return String(value ?? "")
      .trim()
      .toLowerCase()
      .replace(/[_-]/g, " ")
      .replace(/\s+/g, " ");
  };

  // Get employee's assigned shift.
  const employeeData = employee as unknown as Record<string, unknown>;
  const projectData = project as unknown as Record<string, unknown> | null;

  const employeeShift =
    employeeData?.shift_type ??
    employeeData?.assigned_shift ??
    (employeeData?.shift as Record<string, unknown> | undefined)?.shift_type ??
    (employeeData?.shift as Record<string, unknown> | undefined)?.name ??
    employeeData?.shift ??
    projectData?.shift_type ??
    projectData?.shift_name ??
    "";

  const employeeShiftName = normalizeShift(String(employeeShift ?? ""));

  // Find the holiday calendar assigned to this shift.
  const holidayCalendar = employeeShiftName
    ? holidayCalendars.find((calendar) => {
        return (
          normalizeShift(calendar.shift_type) === employeeShiftName
        );
      })
    : null;

  // Get today's date using the matched calendar timezone.
  const holidayTimezone =
    holidayCalendar?.timezone || "Asia/Kolkata";

  const todayParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: holidayTimezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const todayDate = todayParts;

  // Get all upcoming holidays for the employee's shift.
  if (holidayCalendar) {
    holidays = (holidayCalendar.holidays || [])
      .filter((holiday) => {
        if (!holiday.holiday_date) return false;

        const holidayDate = String(holiday.holiday_date).split("T")[0];

        return holidayDate >= todayDate;
      })
      .sort((a, b) =>
        String(a.holiday_date).localeCompare(String(b.holiday_date))
      );
  }

  // --------------------------------------------------
  // DATE FORMATTING
  // --------------------------------------------------

  const formatHolidayDate = (dateStr: string) => {
    const date = new Date(`${dateStr}T00:00:00Z`);

    return date.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  };

  const formatEventDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleString("en-IN", {
      day: "2-digit",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZone: "Asia/Kolkata",
    });
  };

  const formatHolidayDay = (dateStr: string) => {
    const date = new Date(`${dateStr}T00:00:00Z`);

    return date.toLocaleDateString("en-IN", {
      weekday: "long",
      timeZone: "UTC",
    });
  };

  // --------------------------------------------------
  // ATTENDANCE AND LEAVE STATISTICS
  // --------------------------------------------------

  const presentThisMonth = attendanceLogs.filter((item: { attendance_date?: string; date?: string; created_at?: string; status?: string }) => {
    const rawDate =
      item.attendance_date || item.date || item.created_at;

    if (!rawDate) return false;

    const attendanceMonth = String(rawDate).slice(0, 7);

    return (
      attendanceMonth === currentMonthKey &&
      ["present", "half_day"].includes(
        String(item.status || "").toLowerCase()
      )
    );
  }).length;

  const remainingLeaves = leaveBalances
    .filter((item) =>
      ["CL", "SL"].includes(
        String(item.leave_type?.code ?? "").trim().toUpperCase()
      )
    )
    .reduce((total, item) => {
      const availableDays = Number(item.balance_days) || 0;
      const annualAllocation = Number(item.allocated_days) || 0;

      return total + Math.min(availableDays, annualAllocation);
    }, 0);

  const pendingRequests = leaveRequests.filter((item: { status?: string }) =>
    ["pending", "submitted", "under_review"].includes(
      String(item.status || "").toLowerCase()
    )
  ).length;

  // --------------------------------------------------
  // PROJECT SHIFT DETAILS
  // --------------------------------------------------

  const shiftStart = project?.shift_start_time || "09:00";
  const shiftEnd = project?.shift_end_time || "18:00";

  const formatShiftTime = (time: string) => {
    if (!time) return "--";

    const [hours, minutes] = time.split(":");
    const hour = Number(hours);

    if (Number.isNaN(hour)) return time;

    const period = hour >= 12 ? "PM" : "AM";
    const formattedHour = hour % 12 || 12;

    return `${String(formattedHour).padStart(2, "0")}:${minutes || "00"} ${period}`;
  };

  const gracePeriod = Number(
    projectData?.grace_period_minutes ??
    projectData?.grace_period ??
    30
  );

  const cardClass =
    "rounded-2xl border border-slate-100 bg-white shadow-[0_3px_14px_rgba(15,23,42,0.04)]";

  const actionClass =
    "group flex min-h-[105px] flex-col items-center justify-center gap-3 rounded-xl border border-slate-100 bg-slate-50/50 p-3 text-center transition-all duration-200 hover:-translate-y-1 hover:bg-white hover:shadow-md";

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-6">

      {/* Compact Welcome */}
      <div className="flex items-center justify-between rounded-2xl border border-indigo-100 bg-[#f5f5ff] px-5 py-3.5">
        <div>
          <h1 className="text-lg font-bold text-slate-800">
            Good Morning, {employee?.first_name || "Employee"}!
          </h1>

          <p className="mt-1 text-xs text-slate-500">
            Welcome back! Here&apos;s your overview for today.
          </p>

          <p className="mt-1 text-[11px] text-indigo-500">
            {employee?.designation || "Employee"}
            {employee?.employee_id
              ? ` • ID: ${employee.employee_id}`
              : ""}
          </p>
        </div>

        <div className="rounded-xl bg-white p-3 text-indigo-500 shadow-sm">
          <Sun className="h-6 w-6" />
        </div>
      </div>

      {/* Timesheet Reminder from Reporting Manager */}
      {showTimesheetReminder && timesheetReminderData.reminder && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
          <div className="rounded-lg bg-red-100 p-2 text-red-600">
            <Bell className="h-5 w-5" />
          </div>

          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-red-800">
              {timesheetReminderData.reminder.title || "Timesheet Reminder"}
            </h2>
            <p className="mt-1 text-sm text-red-700">
              {timesheetReminderData.reminder.message}
            </p>
          </div>

          <Link
            href="/portal/timesheets"
            className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-red-700 hover:text-red-900"
          >
            Submit <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">

        {/* Present */}
        <div className={`${cardClass} overflow-hidden`}>
          <div className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Present This Month
              </p>
              <p className="mt-2 text-3xl font-bold text-slate-800">
                {presentThisMonth}
              </p>
              <p className="mt-1 text-[11px] text-emerald-600">
                Attendance days
              </p>
            </div>

            <div className="rounded-2xl bg-[#e8f8ef] p-3 text-emerald-600">
              <CalendarCheck className="h-6 w-6" />
            </div>
          </div>
          <div className="h-1 bg-emerald-100" />
        </div>

        {/* Holidays */}
        <div className={`${cardClass} overflow-hidden`}>
          <div className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Upcoming Holidays
              </p>
              <p className="mt-2 text-3xl font-bold text-slate-800">
                {holidays.length}
              </p>
              <p className="mt-1 text-[11px] text-violet-600">
                Upcoming dates
              </p>
            </div>

            <div className="rounded-2xl bg-[#f2edff] p-3 text-violet-600">
              <CalendarDays className="h-6 w-6" />
            </div>
          </div>
          <div className="h-1 bg-violet-100" />
        </div>

        {/* Leaves */}
        <div className={`${cardClass} overflow-hidden`}>
          <div className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Remaining Leaves
              </p>
              <p className="mt-2 text-3xl font-bold text-slate-800">
                {remainingLeaves}
              </p>
              <p className="mt-1 text-[11px] text-sky-600">
                Available balance
              </p>
            </div>

            <div className="rounded-2xl bg-[#eaf5ff] p-3 text-sky-600">
              <Calendar className="h-6 w-6" />
            </div>
          </div>
          <div className="h-1 bg-sky-100" />
        </div>

        {/* Requests */}
        <div className={`${cardClass} overflow-hidden`}>
          <div className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Pending Requests
              </p>
              <p className="mt-2 text-3xl font-bold text-slate-800">
                {pendingRequests}
              </p>
              <p className="mt-1 text-[11px] text-orange-600">
                Awaiting approval
              </p>
            </div>

            <div className="rounded-2xl bg-[#fff3e6] p-3 text-orange-500">
              <Bell className="h-6 w-6" />
            </div>
          </div>
          <div className="h-1 bg-orange-100" />
        </div>
      </div>

      {/* Attendance, Schedule and Quick Actions */}
      <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-3">

        {/* Today's Attendance */}
        <section className={cardClass}>
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
            <div>
              <h2 className="text-sm font-bold text-slate-800">
                Today&apos;s Attendance
              </h2>
              <p className="mt-1 text-[11px] text-slate-400">
                Daily login and logout
              </p>
            </div>

            <div className="rounded-xl bg-[#e8f8ef] p-2.5 text-emerald-600">
              <Clock className="h-5 w-5" />
            </div>
          </div>

          <div className="p-4">
            {employeeId ? (
              <ClockInWidget
                employeeId={employeeId}
                attendanceTimezone={effectiveShift.timezone}
                initialLog={todayAttendance}
                project={project}
                compact
              />
            ) : (
              <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-700">
                Employee account is not linked. Please contact HR.
              </p>
            )}
          </div>
        </section>

        {/* Work Schedule */}
        <section className={cardClass}>
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
            <div>
              <h2 className="text-sm font-bold text-slate-800">
                Work Schedule
              </h2>
              <p className="mt-1 text-[11px] text-slate-400">
                Your assigned working hours
              </p>
            </div>

            <div className="rounded-xl bg-[#eaf5ff] p-2.5 text-sky-600">
              <CalendarDays className="h-5 w-5" />
            </div>
          </div>

          <div className="space-y-4 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500">
                Working Days
              </span>
              <span className="rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-600">
                Monday – Friday
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500">
                Login Time
              </span>
              <span className="text-xs font-semibold text-emerald-600">
                {formatShiftTime(shiftStart)}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500">
                Logout Time
              </span>
              <span className="text-xs font-semibold text-rose-500">
                {formatShiftTime(shiftEnd)}
              </span>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              <span className="text-xs text-slate-500">
                Grace Period
              </span>
              <span className="rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-600">
                {gracePeriod} Minutes
              </span>
            </div>
          </div>
        </section>

        {/* Quick Actions */}
        <section className={cardClass}>
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
            <div>
              <h2 className="text-sm font-bold text-slate-800">
                Quick Actions
              </h2>
              <p className="mt-1 text-[11px] text-slate-400">
                Quickly access your services
              </p>
            </div>

            <div className="rounded-xl bg-[#f2edff] p-2.5 text-violet-600">
              <ArrowRight className="h-5 w-5" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 p-4">
            <Link href="/portal/leaves" className={actionClass}>
              <span className="rounded-xl bg-[#e8f8ef] p-3 text-emerald-600 group-hover:bg-emerald-100">
                <CalendarPlus className="h-5 w-5" />
              </span>
              <span className="text-xs font-semibold text-slate-600">
                Apply Leave
              </span>
            </Link>

            <Link href="/portal/payslips" className={actionClass}>
              <span className="rounded-xl bg-[#fff0f0] p-3 text-rose-500 group-hover:bg-rose-100">
                <FileText className="h-5 w-5" />
              </span>
              <span className="text-xs font-semibold text-slate-600">
                View Payslip
              </span>
            </Link>

            <Link href="/portal/profile" className={actionClass}>
              <span className="rounded-xl bg-[#eaf5ff] p-3 text-sky-600 group-hover:bg-sky-100">
                <UserRoundPen className="h-5 w-5" />
              </span>
              <span className="text-xs font-semibold text-slate-600">
                Update Profile
              </span>
            </Link>

            <Link href="/portal/attendance" className={actionClass}>
              <span className="rounded-xl bg-[#e8f8f5] p-3 text-teal-600 group-hover:bg-teal-100">
                <CalendarCheck className="h-5 w-5" />
              </span>
              <span className="text-xs font-semibold text-slate-600">
                Attendance
              </span>
            </Link>
          </div>
        </section>
      </div>

      {/* Upcoming Company Events */}
      <section className={cardClass}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-sm font-bold text-slate-800">
              Upcoming Company Events
            </h2>
            <p className="mt-1 text-[11px] text-slate-400">
              Company events and event photos
            </p>
          </div>

          <div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-600">
            <PartyPopper className="h-5 w-5" />
          </div>
        </div>

        {upcomingEvents.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
            {upcomingEvents.map((event) => (
              <article
                key={event.id}
                className="overflow-hidden rounded-xl border border-slate-100 bg-white"
              >
                {event.media.length > 0 && (
                  <div className="grid grid-cols-2 gap-1 bg-slate-100">
                    {event.media.slice(0, 4).map((photo) => (
                      <div
                        key={photo.id}
                        className="relative h-36 overflow-hidden"
                      >
                        <Image
                          src={photo.image_url}
                          alt={photo.alt_text || event.title}
                          fill
                          unoptimized
                          sizes="(max-width: 768px) 100vw, 50vw"
                          className="object-cover transition-transform duration-300 hover:scale-105"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2 p-4">
                  <h3 className="text-sm font-bold text-slate-800">
                    {event.title}
                  </h3>

                  <p className="text-xs font-medium text-indigo-600">
                    <Clock className="mr-1 inline h-3.5 w-3.5" />
                    {formatEventDate(event.event_date)}
                  </p>

                  {event.location && (
                    <p className="text-xs text-slate-500">
                      <CalendarDays className="mr-1 inline h-3.5 w-3.5" />
                      {event.location}
                    </p>
                  )}

                  {event.description && (
                    <p className="whitespace-pre-wrap text-xs leading-5 text-slate-600">
                      {event.description}
                    </p>
                  )}

                  {event.media.length > 4 && (
                    <p className="text-[11px] font-medium text-indigo-600">
                      +{event.media.length - 4} more photos
                    </p>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="px-5 py-10 text-center">
            <PartyPopper className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-600">
              No Upcoming Company Events
            </p>
            <p className="mt-1 text-xs text-slate-400">
              New company events will appear here when published.
            </p>
          </div>
        )}
      </section>

      {/* Upcoming Holiday */}
      <section className="rounded-2xl border border-[#eee8ff] bg-[#faf8ff] px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">

          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-white p-3 text-violet-500 shadow-sm">
              <PartyPopper className="h-5 w-5" />
            </div>

            <div>
              <h2 className="text-sm font-bold text-slate-800">
                Upcoming Holiday
              </h2>

              <p className="text-[11px] text-slate-400">
                {holidayCalendar?.country_name ||
                  project?.client_country ||
                  "Holiday calendar"}
                {" • "}
                {holidayCalendar?.shift_type || "Assigned shift"}
              </p>
            </div>
          </div>

          {holidays.length > 0 ? (
            <div className="flex flex-wrap items-center gap-3">

              {/* Nearest Holiday */}
              <div className="rounded-xl border border-[#eee8ff] bg-white px-4 py-3">
                <p className="text-xs font-bold text-violet-600">
                  {holidays[0].title}
                </p>

                <p className="mt-1 text-[11px] text-slate-500">
                  {formatHolidayDate(holidays[0].holiday_date)}
                  {" • "}
                  {formatHolidayDay(holidays[0].holiday_date)}
                </p>
              </div>

              {/* Remaining Holidays */}
              {holidays.length > 1 && (
                <div className="rounded-xl border border-[#eee8ff] bg-white px-4 py-3">
                  <p className="text-xs font-bold text-slate-700">
                    +{holidays.length - 1} More
                  </p>

                  <p className="mt-1 text-[11px] text-slate-500">
                    Upcoming holidays
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-[#eee8ff] bg-white px-5 py-3">
              <p className="text-xs font-semibold text-slate-500">
                No Upcoming Holidays
              </p>

              <p className="mt-1 text-[11px] text-slate-400">
                {!employeeShiftName
                  ? "Employee shift is not assigned"
                  : !holidayCalendar
                    ? "No holiday calendar found for your shift"
                    : "No holidays scheduled currently"}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Latest Payslip Snapshot */}
      <section className="flex flex-col justify-between gap-6 rounded-xl bg-gradient-to-r from-slate-900 to-indigo-950 p-6 text-white shadow-md md:flex-row md:items-center">
        <div className="flex items-center gap-4">
          <div className="shrink-0 rounded-xl bg-white/10 p-3">
            <FileText className="h-7 w-7 text-indigo-300" />
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-white">
                Latest Payslip: {latestPayslip?.month_name || "No payslip"}{" "}
                {latestPayslip?.payroll_year || ""}
              </h2>

              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                {latestPayslip?.payment_status || "No Payslip"}
              </span>
            </div>

            <p className="mt-1 text-xs text-slate-300">
              Monthly CTC:{" "}
              {latestPayslip
                ? `₹${Number(latestPayslip.gross_salary ?? 0).toLocaleString("en-IN")}`
                : "Not available"}

              {latestPayslip && latestPayslip.lop_days > 0 && (
                <span className="ml-1 font-semibold text-amber-300">
                  &bull; {latestPayslip.lop_days} day(s) LOP deduction (-₹
                  {Number(latestPayslip.lop_deduction ?? 0).toLocaleString("en-IN")})
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-6 md:justify-end">
          <div className="text-right">
            <span className="block text-xs text-slate-400">
              Take-Home Net Salary
            </span>

            <span className="font-mono text-2xl font-bold text-emerald-400">
              {latestPayslip
                ? `₹${Number(latestPayslip.net_salary ?? 0).toLocaleString("en-IN")}`
                : "Not available"}
            </span>
          </div>

          <Link
            href="/portal/payslips"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-4 py-2.5 text-xs font-semibold text-slate-900 shadow-sm transition-colors hover:bg-slate-100"
          >
            <span>View &amp; Download</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </div>
  );
}
