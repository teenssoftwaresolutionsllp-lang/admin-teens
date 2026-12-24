type Employee = {
  id: string;
  employee_id?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  joining_date?: string | null;
  exit_date?: string | null;
  project_id?: string | null;
  retained_calendar_id?: string | null;
  retained_shift_start_time?: string | null;
  retained_shift_end_time?: string | null;
  shift_type?: string | null;
};

type Holiday = {
  holiday_date: string;
  calendar_id: string | null;
  is_working_day: boolean | null;
  is_optional: boolean | null;
};

const keyDate = (value: unknown) => String(value ?? "").slice(0, 10);

function addDays(value: string, days: number): string {
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function weekday(value: string): number {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function mondayOf(value: string): string {
  return addDays(value, -((weekday(value) + 6) % 7));
}

function todayIndia(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${get("year")}-${get("month")}-${get("day")}`;
}

function inEmployment(employee: Employee, date: string): boolean {
  const joining = keyDate(employee.joining_date);
  const exit = keyDate(employee.exit_date);
  return (!joining || date >= joining) && (!exit || date <= exit);
}

function paidHoliday(holiday?: Holiday): boolean {
  return Boolean(
    holiday &&
    holiday.is_working_day !== true &&
    holiday.is_optional !== true
  );
}

function leaveCode(leave: any): string {
  const type = leave.leave_types;
  return String(type?.code ?? "").trim().toUpperCase();
}

function weeklyLeaveCredit(leave: any): number {
  if (!["CL", "SL", "ML", "PL"].includes(leaveCode(leave))) return 0;

  if (!leave.is_half_day) return 1;

  const start = keyDate(leave.start_date);
  const end = keyDate(leave.end_date);

  return start === end &&
    Number(leave.total_days) === 0.5 &&
    ["first_half", "second_half"].includes(leave.leave_duration)
    ? 0.5
    : 0;
}

function finalStatus(
  systemStatus: string,
  managerStatus: string | null,
  hasLeave: boolean,
  regularized: boolean
): "Leave" | "Regularized Present" | "Present" | "Half Day" | "Absent" | "Pending" {
  if (hasLeave) return "Leave";
  if (regularized) return "Regularized Present";

  const manager = managerStatus?.trim().toLowerCase();

  if (!manager || manager === "pending") return "Pending";
  if (systemStatus === "half_day") {
    return manager === "present" ? "Half Day" : "Absent";
  }
  if (systemStatus === "absent" && manager === "present") return "Present";
  if (systemStatus === "absent" && manager === "absent") return "Absent";
  if (systemStatus === "present" && manager === "present") return "Present";
  if (systemStatus === "present" && manager === "absent") return "Absent";

  return "Pending";
}

export async function getRdsAttendanceReadiness(
  client: any,
  employees: Employee[],
  monthStart: string,
  monthEnd: string
) {
  const empty = {
    pendingCount: 0,
    pendingAttendance: [] as any[],
    finalAttendanceLogs: [] as any[],
    approvedLeaveRequests: [] as any[],
    pendingDatesByEmployee: new Map<string, string[]>(),
    lopOptionsByEmployee: new Map<string, any>(),
  };

  if (!employees.length) return empty;

  const year = Number(monthStart.slice(0, 4));
  const month = Number(monthStart.slice(5, 7));
  const totalDays = new Date(year, month, 0).getDate();
  const today = todayIndia();
  const queryStart = addDays(monthStart, -6);
  const queryEnd = addDays(monthEnd, 6);
  const employeeIds = employees.map((employee) => employee.id);
  const projectIds = [...new Set(
    employees.map((employee) => employee.project_id).filter(Boolean)
  )];

  const [projectResult, calendarResult, attendanceResult, leaveResult,
    reportResult, settingsResult, holidayResult] = await Promise.all([
    projectIds.length
      ? client.query(
          `SELECT id, calendar_id FROM public.projects WHERE id = ANY($1::uuid[])`,
          [projectIds]
        )
      : Promise.resolve({ rows: [] }),
    client.query(
      `SELECT id, country_code, calendar_year, shift_type, document_status
       FROM public.holiday_calendars`
    ),
    client.query(
      `SELECT employee_id, attendance_date, status, is_regularized
       FROM public.attendance_logs
       WHERE employee_id = ANY($1::uuid[])
         AND attendance_date BETWEEN $2::date AND $3::date`,
      [employeeIds, queryStart, queryEnd]
    ),
    client.query(
      `SELECT lr.id, lr.employee_id, lr.start_date, lr.end_date,
              lr.total_days, lr.is_half_day, lr.leave_duration, lr.status,
              CASE WHEN lt.id IS NULL THEN NULL
                ELSE json_build_object(
                  'id', lt.id, 'name', lt.name, 'code', lt.code,
                  'is_paid', lt.is_paid
                )
              END AS leave_types
       FROM public.leave_requests lr
       LEFT JOIN public.leave_types lt ON lt.id = lr.leave_type_id
       WHERE lr.employee_id = ANY($1::uuid[])
         AND lr.status = 'approved'
         AND lr.start_date <= $2::date
         AND lr.end_date >= $3::date`,
      [employeeIds, queryEnd, queryStart]
    ),
    client.query(
      `SELECT attendance_date, employee_details, manager_employee_id, submitted_at
       FROM public.daily_attendance_reports
       WHERE status = 'submitted'
         AND attendance_date BETWEEN $1::date AND $2::date
       ORDER BY submitted_at DESC`,
      [queryStart, queryEnd]
    ),
    client.query(
      `SELECT setting_key, employee_id,
              count_approved_leaves_toward_weekly_minimum
       FROM public.attendance_settings`
    ),
    client.query(
      `SELECT holiday_date, calendar_id, is_working_day, is_optional
       FROM public.holidays
       WHERE holiday_date BETWEEN $1::date AND $2::date`,
      [queryStart, queryEnd]
    ),
  ]);

  const projects = new Map<string, string | null>(
    projectResult.rows.map((row: any) => [row.id, row.calendar_id ?? null])
  );
  const calendars = new Map<string, any>(
    calendarResult.rows.map((row: any) => [row.id, row])
  );

  const employeeCalendar = new Map<string, string>();

  for (const employee of employees) {
    let calendarId: string | null = null;

    if (employee.project_id) {
      if (!projects.has(employee.project_id)) {
        throw new Error(
          `Project ${employee.project_id} was not found while checking payroll attendance.`
        );
      }

      const projectCalendar = projects.get(employee.project_id);
      if (projectCalendar && calendars.has(projectCalendar)) {
        calendarId = projectCalendar;
      }
    }

    if (
      !calendarId &&
      employee.retained_calendar_id &&
      employee.retained_shift_start_time &&
      employee.retained_shift_end_time &&
      calendars.has(employee.retained_calendar_id)
    ) {
      calendarId = employee.retained_calendar_id;
    }

    if (!calendarId) {
      const shift = employee.shift_type === "night" ? "night" : "general";
      const fallback = calendarResult.rows.find(
        (calendar: any) =>
          calendar.country_code === "IN" &&
          Number(calendar.calendar_year) === year &&
          calendar.shift_type === shift
      );
      calendarId = fallback?.id ?? null;
    }

    const selected = calendarId ? calendars.get(calendarId) : null;

    if (!selected || selected.document_status !== "imported") {
      throw new Error(
        `Payroll attendance calendar is missing or not imported for employee ${employee.employee_id ?? employee.id}.`
      );
    }

    employeeCalendar.set(employee.id, selected.id);
  }

  const logs = new Map<string, any>();
  for (const log of attendanceResult.rows) {
    logs.set(`${log.employee_id}|${keyDate(log.attendance_date)}`, log);
  }

  const leavesByDate = new Map<string, any[]>();
  for (const leave of leaveResult.rows) {
    let date = keyDate(leave.start_date);
    const end = keyDate(leave.end_date);

    while (date <= end) {
      const key = `${leave.employee_id}|${date}`;
      const current = leavesByDate.get(key) ?? [];
      current.push(leave);
      leavesByDate.set(key, current);
      date = addDays(date, 1);
    }
  }

  const managers = new Map<string, any>();
  for (const report of reportResult.rows) {
    const date = keyDate(report.attendance_date);
    const details = Array.isArray(report.employee_details)
      ? report.employee_details
      : [];

    for (const detail of details) {
      if (!detail?.employeeUuid) continue;
      const key = `${detail.employeeUuid}|${date}`;
      if (!managers.has(key)) {
        managers.set(key, {
          status: detail.status ?? null,
          managerEmployeeId: report.manager_employee_id ?? null,
        });
      }
    }
  }

  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
  const globalSetting = settingsResult.rows.find(
    (setting: any) => setting.setting_key === "global"
  )?.count_approved_leaves_toward_weekly_minimum ?? false;
  const employeeSettings = new Map<string, boolean>();

  for (const setting of settingsResult.rows) {
    if (setting.employee_id) {
      employeeSettings.set(
        setting.employee_id,
        setting.count_approved_leaves_toward_weekly_minimum
      );
    }
  }

  const holidayByCalendar = new Map<string, Map<string, Holiday>>();
  for (const holiday of holidayResult.rows as Holiday[]) {
    if (!holiday.calendar_id) continue;
    const map = holidayByCalendar.get(holiday.calendar_id) ?? new Map();
    map.set(keyDate(holiday.holiday_date), holiday);
    holidayByCalendar.set(holiday.calendar_id, map);
  }

  const result = {
    ...empty,
    pendingAttendance: [] as any[],
    finalAttendanceLogs: [] as any[],
    approvedLeaveRequests: leaveResult.rows,
    pendingDatesByEmployee: new Map<string, string[]>(),
    lopOptionsByEmployee: new Map<string, any>(),
  };

  for (const employee of employees) {
    const calendarId = employeeCalendar.get(employee.id)!;
    const holidayMap = holidayByCalendar.get(calendarId) ?? new Map();
    const weeklyCache = new Map<string, number>();
    const countLeaves = employeeSettings.get(employee.id) ?? globalSetting;

    const weeklyCredit = (date: string): number => {
      const weekStart = mondayOf(date);
      if (weeklyCache.has(weekStart)) return weeklyCache.get(weekStart)!;

      let credit = 0;
      for (let offset = 0; offset < 7; offset++) {
        const weekDate = addDays(weekStart, offset);
        if (weekDate > today || !inEmployment(employee, weekDate)) continue;

        const day = weekday(weekDate);
        const holiday = holidayMap.get(weekDate);

        if (holiday && holiday.is_working_day !== true) continue;
        if ((day === 0 || day === 6) && holiday?.is_working_day !== true) continue;

        const key = `${employee.id}|${weekDate}`;
        const log = logs.get(key);
        const manager = managers.get(key);
        const system = String(log?.status ?? "absent").toLowerCase();
        const regularized =
          system === "present" && log?.is_regularized === true;
        const status = finalStatus(system, manager?.status ?? null, false, regularized);

        let daily = status === "Present" || status === "Regularized Present" ? 1 : 0;
        const approved = leavesByDate.get(key) ?? [];

        if (!daily && countLeaves && approved.length === 1) {
          daily = weeklyLeaveCredit(approved[0]);
        }

        credit += Math.min(daily, 1);
      }

      weeklyCache.set(weekStart, credit);
      return credit;
    };

    const workingDates: string[] = [];
    for (let day = 1; day <= totalDays; day++) {
      const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (date > today || !inEmployment(employee, date)) continue;

      const holiday = holidayMap.get(date);
      if (paidHoliday(holiday)) {
        workingDates.push(date);
        continue;
      }
      if (holiday && holiday.is_working_day !== true) continue;

      const dayOfWeek = weekday(date);
      const weekend = dayOfWeek === 0 || dayOfWeek === 6;
      const explicitlyWorking = weekend && holiday?.is_working_day === true;
      const weeklyMinimum = weekend && weeklyCredit(date) < 3;

      if (weekend && !explicitlyWorking && !weeklyMinimum) continue;
      workingDates.push(date);
    }

    const pendingDates: string[] = [];
    const workingSaturdays = workingDates
      .filter((date) => weekday(date) === 6)
      .map((date) => Number(date.slice(8, 10)));

    result.lopOptionsByEmployee.set(employee.id, {
      holidays: [...holidayMap.entries()].map(([date, holiday]) => ({
        holiday_date: date,
        is_working_day: holiday.is_working_day ?? undefined,
        is_optional: holiday.is_optional ?? undefined,
      })),
      workingSaturdays,
      workingDates,
    });

    for (const date of workingDates) {
      const key = `${employee.id}|${date}`;
      const holiday = holidayMap.get(date);

      if (paidHoliday(holiday)) {
        result.finalAttendanceLogs.push({
          employee_id: employee.id,
          attendance_date: date,
          status: "present",
        });
        continue;
      }

      const log = logs.get(key);
      const manager = managers.get(key);
      const approved = leavesByDate.get(key) ?? [];
      const system = String(log?.status ?? "absent").toLowerCase();
      const regularized = system === "present" && log?.is_regularized === true;
      const status = finalStatus(system, manager?.status ?? null, approved.length > 0, regularized);

      if (status === "Pending") {
        pendingDates.push(date);
        const managerEmployee = manager?.managerEmployeeId
          ? employeeById.get(manager.managerEmployeeId)
          : undefined;

        result.pendingAttendance.push({
          employeeUuid: employee.id,
          employeeId: employee.employee_id ?? employee.id,
          employeeName: `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim(),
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

      if (status === "Leave") continue;

      const payrollStatus =
        status === "Present" || status === "Regularized Present"
          ? "present"
          : status === "Half Day"
            ? "half_day"
            : status === "Absent"
              ? "absent"
              : null;

      if (payrollStatus) {
        result.finalAttendanceLogs.push({
          employee_id: employee.id,
          attendance_date: date,
          status: payrollStatus,
        });
      }
    }

    result.pendingDatesByEmployee.set(employee.id, pendingDates);
  }

  result.pendingCount = result.pendingAttendance.length;
  return result;
}
