import { createAdminClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";

type PayrollEmployee = {
  id: string;
  employee_id?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  joining_date?: string | null;
  exit_date?: string | null;
  project_id?: string | null;
  retained_project_id?: string | null;
  retained_calendar_id?: string | null;
  retained_shift_start_time?: string | null;
  retained_shift_end_time?: string | null;
  shift_type?: string | null;
};

type PendingAttendance = {
  employeeUuid: string;
  employeeId: string;
  employeeName: string;
  attendanceDate: string;
  managerStatus: string | null;
  managerEmployeeId: string | null;
  managerName: string | null;
  finalStatus: "Pending";
};

type AttendanceLogRow = {
  employee_id: string;
  attendance_date: string;
  status: string | null;
  is_regularized: boolean | null;
};

type LeaveRow = {
  employee_id: string;
  start_date: string;
  end_date: string;
  total_days: number;
  is_half_day: boolean;
  leave_duration: "first_half" | "second_half" | null;
  status: string;
  leave_type:
    | { id: string; name: string; code: string }
    | { id: string; name: string; code: string }[]
    | null;
};

type AttendanceSettingRow = {
  setting_key: string;
  employee_id: string | null;
  count_approved_leaves_toward_weekly_minimum: boolean;
};

type ManagerReportRow = {
  attendance_date: string;
  employee_details: Array<{
    employeeUuid?: string;
    status?: string | null;
  }> | null;
  manager_employee_id?: string | null;
  submitted_at: string;
};

type HolidayRow = {
  holiday_date: string;
  calendar_id: string | null;
  is_working_day: boolean | null;
  is_optional: boolean | null;
};

export type PayrollLopOptions = {
  holidays: Array<{
    holiday_date: string;
    is_working_day?: boolean;
    is_optional?: boolean;
  }>;
  workingSaturdays: number[];
  workingDates?: string[];
};

function dateKey(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addDate(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));

  value.setUTCDate(value.getUTCDate() + days);

  return dateKey(
    value.getUTCFullYear(),
    value.getUTCMonth() + 1,
    value.getUTCDate()
  );
}

function getWeekday(date: string): number {
  const [year, month, day] = date.split("-").map(Number);

  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function getMondayOfWeek(date: string): string {
  const weekday = getWeekday(date);
  const daysSinceMonday = (weekday + 6) % 7;

  return addDate(date, -daysSinceMonday);
}

function getTodayInIndia(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";

  return `${year}-${month}-${day}`;
}

function isDateInEmploymentPeriod(
  employee: PayrollEmployee,
  date: string
) {
  const joiningDate = employee.joining_date?.slice(0, 10);
  const exitDate = employee.exit_date?.slice(0, 10);

  if (joiningDate && date < joiningDate) return false;
  if (exitDate && date > exitDate) return false;

  return true;
}

function getFinalAttendanceStatus(
  systemStatus: string,
  managerStatus: string | null | undefined,
  hasApprovedLeave: boolean,
  isRegularizedPresent: boolean,
  hasClockInAndOut = false
):
  | "Leave"
  | "Regularized Present"
  | "Present"
  | "Half Day"
  | "Absent"
  | "Pending" {
  const manager = managerStatus?.trim().toLowerCase();

  if (hasApprovedLeave) {
    if (hasClockInAndOut && manager === "present") {
      return "Present";
    }
    return "Leave";
  }

  if (isRegularizedPresent) {
    return "Regularized Present";
  }

  if (!manager || manager === "pending") {
    return "Pending";
  }

  if (systemStatus === "half_day") {
    return manager === "present" ? "Half Day" : "Absent";
  }

  if (systemStatus === "absent" && manager === "present") {
    return "Present";
  }

  if (systemStatus === "absent" && manager === "absent") {
    return "Absent";
  }

  if (systemStatus === "present" && manager === "present") {
    return "Present";
  }

  if (systemStatus === "present" && manager === "absent") {
    return "Absent";
  }

  return "Pending";
}

async function fetchAllPages<T>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
  }>
): Promise<T[]> {
  const rows: T[] = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await fetchPage(
      from,
      from + pageSize - 1
    );

    if (error) {
      throw new Error(error.message);
    }

    const page = data ?? [];
    rows.push(...page);

    if (page.length < pageSize) break;

    from += pageSize;
  }

  return rows;
}

function getLeaveTypeCode(leave: LeaveRow): string {
  const leaveType = Array.isArray(leave.leave_type)
    ? leave.leave_type[0]
    : leave.leave_type;

  return String(leaveType?.code ?? "").trim().toUpperCase();
}

function isEligibleWeeklyLeave(leave: LeaveRow): boolean {
  return ["CL", "SL", "ML", "PL"].includes(
    getLeaveTypeCode(leave)
  );
}

function getApprovedLeaveCredit(leave: LeaveRow): number {
  if (!isEligibleWeeklyLeave(leave)) return 0;

  if (!leave.is_half_day) {
    return 1;
  }

  const startDate = String(leave.start_date).slice(0, 10);
  const endDate = String(leave.end_date).slice(0, 10);

  const validHalfDay =
    startDate === endDate &&
    Number(leave.total_days) === 0.5 &&
    (leave.leave_duration === "first_half" ||
      leave.leave_duration === "second_half");

  return validHalfDay ? 0.5 : 0;
}

// A non-optional calendar holiday that is not a working day
// is paid as one Present day in payroll.
function isPaidHoliday(holiday: HolidayRow | undefined): boolean {
  return Boolean(
    holiday &&
      holiday.is_working_day !== true &&
      holiday.is_optional !== true
  );
}

export async function getPendingFinalAttendanceForPayroll({
  employees,
  monthStart,
  monthEnd,
}: {
  employees: PayrollEmployee[];
  monthStart: string;
  monthEnd: string;
}): Promise<{
  pendingCount: number;
  pendingAttendance: PendingAttendance[];
  finalAttendanceLogs: Array<{
    employee_id: string;
    attendance_date: string;
    status: string;
  }>;
  lopOptionsByEmployee: Map<string, PayrollLopOptions>;
}> {
  if (employees.length === 0) {
    return {
      pendingCount: 0,
      pendingAttendance: [],
      finalAttendanceLogs: [],
      lopOptionsByEmployee: new Map(),
    };
  }

  const admin = await createAdminClient();

  const employeeIds = employees.map((employee) => employee.id);

  const year = Number(monthStart.slice(0, 4));
  const month = Number(monthStart.slice(5, 7));
  const totalDays = new Date(year, month, 0).getDate();

  const today = getTodayInIndia();

  // Include surrounding dates because weekly minimums use
  // complete Monday-Sunday weeks, including month boundaries.
  const queryStart = addDate(monthStart, -6);
  const queryEnd = addDate(monthEnd, 6);

  // ---------------------------------------------------------
  // Resolve each employee's holiday calendar.
  // Project > complete retained settings > India fallback.
  // ---------------------------------------------------------

  const projectIds = [
    ...new Set(
      employees
        .map((employee) => employee.project_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];

  const projectMap = new Map<string, string | null>();

  if (projectIds.length > 0) {
    const { data: projects, error } = await admin
      .from("projects")
      .select("id, calendar_id")
      .in("id", projectIds);

    if (error) {
      throw new Error(
        `Could not load project calendars: ${error.message}`
      );
    }

    for (const project of projects ?? []) {
      projectMap.set(project.id, project.calendar_id ?? null);
    }

    for (const projectId of projectIds) {
      if (!projectMap.has(projectId)) {
        throw new Error(
          `Project ${projectId} was not found while checking payroll attendance.`
        );
      }
    }
  }

  const holidayCalendars = await DataStore.getHolidayCalendars();

  const calendarById = new Map(
    holidayCalendars.map((calendar) => [calendar.id, calendar])
  );

  const employeeCalendarMap = new Map<string, string>();

  for (const employee of employees) {
    let calendarId: string | null = null;

    // 1. Project calendar.
    if (employee.project_id) {
      const projectCalendarId =
        projectMap.get(employee.project_id) ?? null;

      if (
        projectCalendarId &&
        calendarById.has(projectCalendarId)
      ) {
        calendarId = projectCalendarId;
      }
    }

    // 2. Retained calendar, only with complete retained shift settings.
    if (
      !calendarId &&
      employee.retained_calendar_id &&
      employee.retained_shift_start_time &&
      employee.retained_shift_end_time &&
      calendarById.has(employee.retained_calendar_id)
    ) {
      calendarId = employee.retained_calendar_id;
    }

    // 3. Normal India General/Night fallback.
    if (!calendarId) {
      const shiftType =
        employee.shift_type === "night" ? "night" : "general";

      const normalCalendar = holidayCalendars.find(
        (calendar) =>
          calendar.country_code === "IN" &&
          Number(calendar.calendar_year) === year &&
          calendar.shift_type === shiftType
      );

      calendarId = normalCalendar?.id ?? null;
    }

    const selectedCalendar = calendarId
      ? calendarById.get(calendarId)
      : null;

    if (
      !selectedCalendar ||
      selectedCalendar.document_status !== "imported"
    ) {
      throw new Error(
        `Payroll attendance calendar is missing or not imported for employee ${employee.employee_id ?? employee.id}.`
      );
    }

    employeeCalendarMap.set(employee.id, selectedCalendar.id);
  }

  // ---------------------------------------------------------
  // Load attendance logs, approved leaves and manager reports.
  // ---------------------------------------------------------

  const attendanceLogs = await fetchAllPages<AttendanceLogRow>(
    (from, to) =>
      admin
        .from("attendance_logs")
        .select("employee_id, attendance_date, status, is_regularized")
        .in("employee_id", employeeIds)
        .gte("attendance_date", queryStart)
        .lte("attendance_date", queryEnd)
        .range(from, to)
  );

  const approvedLeaves = await fetchAllPages<LeaveRow>(
    (from, to) =>
      admin
        .from("leave_requests")
        .select(`
          employee_id,
          start_date,
          end_date,
          total_days,
          is_half_day,
          leave_duration,
          status,
          leave_type:leave_types (id, name, code)
        `)
        .in("employee_id", employeeIds)
        .eq("status", "approved")
        .lte("start_date", queryEnd)
        .gte("end_date", queryStart)
        .range(from, to)
  );

  const managerReports = await fetchAllPages<ManagerReportRow>(
    (from, to) =>
      admin
        .from("daily_attendance_reports")
        .select(
          "attendance_date, employee_details, manager_employee_id, submitted_at"
        )
        .eq("status", "submitted")
        .gte("attendance_date", queryStart)
        .lte("attendance_date", queryEnd)
        .order("submitted_at", { ascending: false })
        .range(from, to)
  );

  // ---------------------------------------------------------
  // Load attendance settings.
  // Employee setting overrides the global setting.
  // Global default is false.
  // ---------------------------------------------------------

  const { data: attendanceSettings, error: settingsError } =
    await admin
      .from("attendance_settings")
      .select(
        "setting_key, employee_id, count_approved_leaves_toward_weekly_minimum"
      );

  if (settingsError) {
    throw new Error(
      `Could not load attendance settings: ${settingsError.message}`
    );
  }

  const globalSetting =
    (attendanceSettings ?? []).find(
      (setting) => setting.setting_key === "global"
    )?.count_approved_leaves_toward_weekly_minimum ?? false;

  const employeeSettingMap = new Map<string, boolean>();

  for (const setting of attendanceSettings ?? []) {
    if (setting.employee_id) {
      employeeSettingMap.set(
        setting.employee_id,
        setting.count_approved_leaves_toward_weekly_minimum
      );
    }
  }

  const shouldCountApprovedLeaves = (employeeId: string) =>
    employeeSettingMap.get(employeeId) ?? globalSetting;

  // ---------------------------------------------------------
  // Load holidays for the extended range.
  // ---------------------------------------------------------

  const holidays = await fetchAllPages<HolidayRow>(
    (from, to) =>
      admin
        .from("holidays")
        .select(
          "holiday_date, calendar_id, is_working_day, is_optional"
        )
        .gte("holiday_date", queryStart)
        .lte("holiday_date", queryEnd)
        .range(from, to)
  );

  // ---------------------------------------------------------
  // Build attendance lookup maps.
  // ---------------------------------------------------------

  const logMap = new Map<string, AttendanceLogRow>();

  for (const log of attendanceLogs) {
    logMap.set(
      `${log.employee_id}|${String(log.attendance_date).slice(0, 10)}`,
      log
    );
  }

  const approvedLeavesByEmployeeDate = new Map<
    string,
    LeaveRow[]
  >();

  for (const leave of approvedLeaves) {
    let date = String(leave.start_date).slice(0, 10);
    const endDate = String(leave.end_date).slice(0, 10);

    while (date <= endDate) {
      const key = `${leave.employee_id}|${date}`;
      const existing = approvedLeavesByEmployeeDate.get(key) ?? [];

      existing.push(leave);
      approvedLeavesByEmployeeDate.set(key, existing);

      date = addDate(date, 1);
    }
  }

  // Reports arrive newest first. Keep the latest submitted
  // status for each employee and attendance date.
  const managerMap = new Map<
    string,
    {
      status: string | null;
      managerEmployeeId: string | null;
    }
  >();

  for (const report of managerReports) {
    const reportDate = String(report.attendance_date).slice(0, 10);

    for (const detail of report.employee_details ?? []) {
      if (!detail.employeeUuid) continue;

      const key = `${detail.employeeUuid}|${reportDate}`;

      if (!managerMap.has(key)) {
        managerMap.set(key, {
          status: detail.status ?? null,
          managerEmployeeId: report.manager_employee_id ?? null,
        });
      }
    }
  }

  const employeeById = new Map(
    employees.map((employee) => [employee.id, employee])
  );

  // ---------------------------------------------------------
  // Build holiday lookup for each employee's selected calendar.
  // ---------------------------------------------------------

  const holidaysByCalendar = new Map<string, HolidayRow[]>();

  for (const holiday of holidays) {
    if (!holiday.calendar_id) continue;

    const rows = holidaysByCalendar.get(holiday.calendar_id) ?? [];
    rows.push(holiday);
    holidaysByCalendar.set(holiday.calendar_id, rows);
  }

  const pendingAttendance: PendingAttendance[] = [];

  const finalAttendanceLogs: Array<{
    employee_id: string;
    attendance_date: string;
    status: string;
  }> = [];

  const lopOptionsByEmployee = new Map<
    string,
    PayrollLopOptions
  >();

  // ---------------------------------------------------------
  // Calculate Attendance Reports weekly credits and working dates.
  //
  // Weekly credit:
  // - Monday to Sunday.
  // - Final Present = 1.
  // - Half Day = 0.
  // - Eligible approved leave = 1 or 0.5, only when setting enabled.
  // - Daily credit capped at 1.
  // - Ordinary weekends are working if weekly credit < 3.
  // - Explicit working weekends remain working.
  // - Non-working holidays do not contribute to weekly credit.
  //
  // Payroll:
  // - Non-optional non-working holidays count as Present.
  // - Those holidays are included in workingDates.
  // - They are not counted as pending or LOP.
  // ---------------------------------------------------------

  for (const employee of employees) {
    const calendarId = employeeCalendarMap.get(employee.id)!;

    const employeeHolidays =
      holidaysByCalendar.get(calendarId) ?? [];

    const employeeHolidayOptions = employeeHolidays.map(
      (holiday) => ({
        holiday_date: String(holiday.holiday_date).slice(0, 10),
        is_working_day: holiday.is_working_day ?? undefined,
        is_optional: holiday.is_optional ?? undefined,
      })
    );

    const holidayByDate = new Map(
      employeeHolidays.map((holiday) => [
        String(holiday.holiday_date).slice(0, 10),
        holiday,
      ])
    );

    const weeklyCreditCache = new Map<string, number>();

    const getWeeklyEligibleDays = (date: string): number => {
      const weekStart = getMondayOfWeek(date);

      const cached = weeklyCreditCache.get(weekStart);
      if (cached !== undefined) return cached;

      let eligibleDays = 0;

      for (let offset = 0; offset < 7; offset++) {
        const weekDate = addDate(weekStart, offset);

        if (weekDate > today) continue;

        if (!isDateInEmploymentPeriod(employee, weekDate)) {
          continue;
        }

        const weekday = getWeekday(weekDate);
        const holiday = holidayByDate.get(weekDate);

        // Non-working holidays do not contribute to weekly credit.
        if (holiday && holiday.is_working_day !== true) {
          continue;
        }

        // Ordinary Saturday/Sunday dates do not contribute.
        // Explicitly configured working weekends can contribute.
        const isWeekend = weekday === 0 || weekday === 6;
        const explicitlyWorkingWeekend =
          isWeekend && holiday?.is_working_day === true;

        if (isWeekend && !explicitlyWorkingWeekend) {
          continue;
        }

        const key = `${employee.id}|${weekDate}`;
        const log = logMap.get(key);
        const manager = managerMap.get(key);

        const isRegularizedPresent =
          String(log?.status ?? "").toLowerCase() === "present" &&
          log?.is_regularized === true;

        const systemStatus = String(
          log?.status ?? "absent"
        ).toLowerCase();

        const finalStatus = getFinalAttendanceStatus(
          systemStatus,
          manager?.status,
          false,
          isRegularizedPresent
        );

        let dailyCredit = 0;

        if (
          finalStatus === "Present" ||
          finalStatus === "Regularized Present"
        ) {
          dailyCredit = 1;
        } else if (shouldCountApprovedLeaves(employee.id)) {
          const leaves =
            approvedLeavesByEmployeeDate.get(key) ?? [];

          if (leaves.length === 1) {
            dailyCredit = getApprovedLeaveCredit(leaves[0]);
          }
        }

        eligibleDays += Math.min(dailyCredit, 1);
      }

      weeklyCreditCache.set(weekStart, eligibleDays);

      return eligibleDays;
    };

    // Determine every payroll working date in the month.
    const workingDates: string[] = [];

    for (let day = 1; day <= totalDays; day++) {
      const date = dateKey(year, month, day);

      if (date > today) continue;

      if (!isDateInEmploymentPeriod(employee, date)) {
        continue;
      }

      const weekday = getWeekday(date);
      const holiday = holidayByDate.get(date);

      // Paid calendar holidays count as payroll working dates.
      // They are handled as Present below, not as Pending.
      if (isPaidHoliday(holiday)) {
        workingDates.push(date);
        continue;
      }

      // Other non-working holidays remain excluded.
      if (holiday && holiday.is_working_day !== true) {
        continue;
      }

      const isWeekend = weekday === 0 || weekday === 6;

      const explicitlyWorkingWeekend =
        isWeekend && holiday?.is_working_day === true;

      const weeklyMinimumWeekend =
        isWeekend && getWeeklyEligibleDays(date) < 3;

      if (
        isWeekend &&
        !explicitlyWorkingWeekend &&
        !weeklyMinimumWeekend
      ) {
        continue;
      }

      workingDates.push(date);
    }

    const workingSaturdays = workingDates
      .filter((date) => getWeekday(date) === 6)
      .map((date) => Number(date.slice(8, 10)));

    lopOptionsByEmployee.set(employee.id, {
      holidays: employeeHolidayOptions,
      workingSaturdays,
      workingDates,
    });

    // -------------------------------------------------------
    // Finalize attendance only on calculated working dates.
    // Paid holidays are automatically Present.
    // Pending ordinary working days remain separate and never
    // convert to LOP until manager attendance is finalized.
    // -------------------------------------------------------

    for (const date of workingDates) {
      const key = `${employee.id}|${date}`;

      const log = logMap.get(key);
      const manager = managerMap.get(key);

      const holiday = holidayByDate.get(date);

      // Paid holidays are Present regardless of attendance logs
      // or manager submission.
      if (isPaidHoliday(holiday)) {
        finalAttendanceLogs.push({
          employee_id: employee.id,
          attendance_date: date,
          status: "present",
        });

        continue;
      }

      const approvedLeaves =
        approvedLeavesByEmployeeDate.get(key) ?? [];

      const hasApprovedLeave = approvedLeaves.length > 0;

      const isRegularizedPresent =
        String(log?.status ?? "").toLowerCase() === "present" &&
        log?.is_regularized === true;

      const systemStatus = String(
        log?.status ?? "absent"
      ).toLowerCase();

      const hasClockInAndOut = Boolean(
        (log as { check_in_time?: string | null } | undefined)?.check_in_time &&
          (log as { check_out_time?: string | null } | undefined)?.check_out_time
      );

      const finalStatus = getFinalAttendanceStatus(
        systemStatus,
        manager?.status,
        hasApprovedLeave,
        isRegularizedPresent,
        hasClockInAndOut
      );

      if (finalStatus === "Pending") {
        const managerEmployee = manager?.managerEmployeeId
          ? employeeById.get(manager.managerEmployeeId)
          : undefined;

        pendingAttendance.push({
          employeeUuid: employee.id,
          employeeId: employee.employee_id ?? employee.id,
          employeeName:
            `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim(),
          attendanceDate: date,
          managerStatus: manager?.status ?? null,
          managerEmployeeId: manager?.managerEmployeeId ?? null,
          managerName: managerEmployee
            ? `${managerEmployee.first_name ?? ""} ${managerEmployee.last_name ?? ""}`.trim()
            : null,
          finalStatus: "Pending",
        });

        continue;
      }

      // Approved leave is handled by the existing leave calculation.
      if (finalStatus === "Leave") {
        continue;
      }

      let payrollStatus: string;

      switch (finalStatus) {
        case "Regularized Present":
        case "Present":
          payrollStatus = "present";
          break;

        case "Half Day":
          payrollStatus = "half_day";
          break;

        case "Absent":
          payrollStatus = "absent";
          break;

        default:
          continue;
      }

      finalAttendanceLogs.push({
        employee_id: employee.id,
        attendance_date: date,
        status: payrollStatus,
      });
    }
  }

  return {
    pendingCount: pendingAttendance.length,
    pendingAttendance,
    finalAttendanceLogs,
    lopOptionsByEmployee,
  };
}