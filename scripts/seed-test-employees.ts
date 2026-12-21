import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

config({ path: ".env" });

const SEED_MARKER = "hrms-test-employees-2026-12";
const EMPLOYEE_NOTE = `[TEST DATA: ${SEED_MARKER}]`;
const PROJECT_NOTE = `[TEST DATA: ${SEED_MARKER}]`;
const PASSWORD = process.env.DEMO_EMPLOYEE_PASSWORD;
const expectedProjectRef = process.env.ALLOW_TEST_SEED_FOR_PROJECT;
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey || !PASSWORD) {
  throw new Error(
    "Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and DEMO_EMPLOYEE_PASSWORD."
  );
}

const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
if (!expectedProjectRef || expectedProjectRef !== projectRef) {
  throw new Error(
    `Refusing to seed project ${projectRef}; ALLOW_TEST_SEED_FOR_PROJECT must match the confirmed test project.`
  );
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

type DemoEmployee = {
  firstName: string;
  lastName: string;
  department: string;
  designation: string;
  annualCtc: number;
};

const demoEmployees: DemoEmployee[] = [
  { firstName: "Aarav", lastName: "Menon", department: "Engineering", designation: "Software Engineer", annualCtc: 800000 },
  { firstName: "Diya", lastName: "Kulkarni", department: "Design", designation: "UX Designer", annualCtc: 1000000 },
  { firstName: "Kabir", lastName: "Sharma", department: "Engineering", designation: "QA Engineer", annualCtc: 1200000 },
  { firstName: "Meera", lastName: "Iyer", department: "IT", designation: "Systems Engineer", annualCtc: 1400000 },
  { firstName: "Rohan", lastName: "Desai", department: "Operations", designation: "Project Coordinator", annualCtc: 1600000 },
  { firstName: "Ananya", lastName: "Nair", department: "Finance", designation: "Business Analyst", annualCtc: 1800000 },
  { firstName: "Vivaan", lastName: "Kapoor", department: "Engineering", designation: "Senior Software Engineer", annualCtc: 2000000 },
  { firstName: "Ishita", lastName: "Rao", department: "Marketing", designation: "Marketing Analyst", annualCtc: 2200000 },
  { firstName: "Arjun", lastName: "Malhotra", department: "Sales", designation: "Account Manager", annualCtc: 2500000 },
  { firstName: "Kavya", lastName: "Reddy", department: "Engineering", designation: "Engineering Lead", annualCtc: 3000000 },
];

const projectNames = [
  "[DEMO] FinTech Platform",
  "[DEMO] Healthcare Claims",
  "[DEMO] Internal Engineering",
];

function assertNoError<T>(
  result: { data: T | null; error: { message: string } | null },
  operation: string
): T {
  if (result.error) {
    throw new Error(`${operation}: ${result.error.message}`);
  }
  if (result.data === null) {
    throw new Error(`${operation}: no data returned.`);
  }
  return result.data;
}

function asDateString(date: Date) {
  return date.toISOString().slice(0, 10);
}

function addDays(dateString: string, days: number) {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return asDateString(date);
}

function addMonths(dateString: string, months: number) {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return asDateString(date);
}

function getTodayInIndia() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function indiaTimestamp(date: string, hour: number, minute: number) {
  return new Date(
    `${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+05:30`
  ).toISOString();
}

function getWorkdays(startDate: string, endDate: string) {
  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T00:00:00.000Z`);
  const totalDays =
    Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
  return Array.from({ length: totalDays }, (_, index) =>
    addDays(startDate, index)
  ).filter((date) => {
    const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    return weekday !== 0 && weekday !== 6;
  });
}

function getWeekStarts(startDate: string, endDate: string) {
  const date = new Date(`${startDate}T00:00:00.000Z`);
  const weekday = date.getUTCDay();
  date.setUTCDate(date.getUTCDate() - ((weekday + 6) % 7));
  const weeks: string[] = [];

  while (asDateString(date) <= endDate) {
    weeks.push(asDateString(date));
    date.setUTCDate(date.getUTCDate() + 7);
  }

  return weeks;
}

function emailFor(employee: DemoEmployee) {
  return `${employee.firstName}.${employee.lastName[0]}@teenss.com`.toLowerCase();
}

async function listAllAuthUsers() {
  const users: Array<{
    id: string;
    email?: string;
    user_metadata?: Record<string, unknown>;
  }> = [];
  let page = 1;

  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error) throw new Error(`List auth users: ${error.message}`);

    users.push(...data.users);
    if (data.users.length < 1000) return users;
    page += 1;
  }
}

async function createOrReuseUsers(userIdsCreatedThisRun: string[]) {
  const existingUsers = await listAllAuthUsers();
  const usersByEmail = new Map(
    existingUsers
      .filter((user) => user.email)
      .map((user) => [user.email!.toLowerCase(), user])
  );
  const collision = demoEmployees
    .map(emailFor)
    .find((email) => {
      const existing = usersByEmail.get(email);
      return (
        existing &&
        existing.user_metadata?.hrms_test_seed !== SEED_MARKER
      );
    });
  if (collision) {
    throw new Error(
      `Refusing to modify existing non-demo auth account ${collision}.`
    );
  }

  const users: Array<{ id: string; email: string; fullName: string }> = [];

  for (const [index, person] of demoEmployees.entries()) {
    const email = emailFor(person);
    const fullName = `${person.firstName} ${person.lastName}`;
    const existing = usersByEmail.get(email);

    if (existing) {
      const { data, error } = await supabase.auth.admin.updateUserById(
        existing.id,
        {
          password: PASSWORD,
          email_confirm: true,
          user_metadata: {
            ...existing.user_metadata,
            full_name: fullName,
            hrms_test_seed: SEED_MARKER,
            is_test_data: true,
          },
        }
      );
      if (error || !data.user) {
        throw new Error(
          `Update demo auth account ${email}: ${error?.message ?? "No user returned."}`
        );
      }
      users.push({ id: data.user.id, email, fullName });
      continue;
    }

    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        hrms_test_seed: SEED_MARKER,
        is_test_data: true,
      },
    });
    if (error || !data.user) {
      throw new Error(
        `Create demo auth account ${email}: ${error?.message ?? "No user returned."}`
      );
    }
    userIdsCreatedThisRun.push(data.user.id);
    users.push({ id: data.user.id, email, fullName });

    console.log(`Created account ${index + 1}/${demoEmployees.length}: ${email}`);
  }

  return users;
}

async function createProjects(createdProjectIds: string[]) {
  const projects: Array<{ id: string; name: string }> = [];
  const startDate = addDays(getTodayInIndia(), -90);

  for (const [index, name] of projectNames.entries()) {
    const { data: existing, error: existingError } = await supabase
      .from("projects")
      .select("id, name, description")
      .eq("name", name)
      .maybeSingle();
    if (existingError) {
      throw new Error(`Check demo project ${name}: ${existingError.message}`);
    }

    if (existing && existing.description !== PROJECT_NOTE) {
      throw new Error(`Refusing to reuse non-demo project ${name}.`);
    }

    if (existing) {
      projects.push({ id: existing.id, name: existing.name });
      continue;
    }

    const { data: inserted, error: insertError } = await supabase
      .from("projects")
      .insert({
        name,
        description: PROJECT_NOTE,
        client_country: "India",
        timezone: "Asia/Kolkata",
        shift_start_time: "09:00",
        shift_end_time: "18:00",
        grace_period_minutes: 15,
        half_day_cutoff_minutes: 150,
        start_date: startDate,
        priority: index === 0 ? "high" : "medium",
        status: "active",
      })
      .select("id, name")
      .single();
    if (insertError || !inserted) {
      throw new Error(
        `Create demo project ${name}: ${insertError?.message ?? "No project returned."}`
      );
    }

    createdProjectIds.push(inserted.id);
    projects.push(inserted);
  }

  return projects;
}

async function insertOperationalData(
  client: SupabaseClient,
  employees: Array<{
    id: string;
    employee_id: string;
    user_id: string;
    email: string;
    first_name: string;
    last_name: string;
    joining_date: string;
    department_id: string;
    project_id: string;
    annualCtc: number;
    managerEmployeeId: string;
    managerUserId: string;
    secondaryProjectId: string;
  }>,
  projects: Array<{ id: string; name: string }>,
  leaveTypes: Array<{ id: string; name: string; annual_quota: number }>
) {
  const today = getTodayInIndia();
  const historyEndDate = addDays(getTodayInIndia(), -1);
  const startDate = addDays(historyEndDate, -90);
  const workdays = getWorkdays(startDate, historyEndDate);
  const weekStarts = getWeekStarts(startDate, historyEndDate);

  const allocations = employees.flatMap((employee) => {
    const primary = projects.find((project) => project.id === employee.project_id)!;
    const secondary = projects.find((project) => project.id === employee.secondaryProjectId)!;
    const joiningDate = employee.joining_date;

    return [
      {
        employee_id: employee.id,
        project_id: primary.id,
        project_name: primary.name,
        reporting_manager_id: employee.managerEmployeeId,
        allocation_pct: 60,
        start_date: joiningDate,
        status: "Active",
      },
      {
        employee_id: employee.id,
        project_id: secondary.id,
        project_name: secondary.name,
        reporting_manager_id: employee.managerEmployeeId,
        allocation_pct: 40,
        start_date: joiningDate,
        status: "Active",
      },
    ];
  });

  const approvedLeaveDates = new Map<string, string>();
  const approvedLeaveTypeByEmployee = new Map<string, string>();
  const leaveRequests = employees.map((employee, index) => {
    const status = [
      "approved",
      "pending_manager",
      "rejected",
      "approved",
      "pending",
      "approved",
      "rejected",
      "pending_manager",
      "approved",
      "pending",
    ][index];
    const leaveDate = workdays[(18 + index * 3) % workdays.length];
    if (status === "approved") {
      approvedLeaveDates.set(employee.id, leaveDate);
    }
    const type =
      index % 2 === 0
        ? leaveTypes.find((item) => item.name.toLowerCase().includes("casual"))
        : leaveTypes.find((item) => item.name.toLowerCase().includes("sick"));
    if (!type) throw new Error("Casual Leave and Sick Leave types are required.");
    if (status === "approved") {
      approvedLeaveTypeByEmployee.set(employee.id, type.id);
    }

    const reviewed = ["approved", "rejected"].includes(status);
    const reviewTimestamp = indiaTimestamp(leaveDate, 17, 0);

    return {
      employee_id: employee.id,
      leave_type_id: type.id,
      start_date: leaveDate,
      end_date: leaveDate,
      total_days: 1,
      is_half_day: false,
      reason: `Demo test leave request ${index + 1}.`,
      status,
      rejection_reason:
        status === "rejected" ? "Demo rejection reason for testing." : null,
      reviewed_by: reviewed ? employee.managerUserId : null,
      reviewed_at: reviewed ? reviewTimestamp : null,
      manager_reviewed_by: reviewed ? employee.managerUserId : null,
      manager_reviewed_at: reviewed ? reviewTimestamp : null,
      created_at: indiaTimestamp(addDays(leaveDate, -3), 9, 0),
    };
  });

  const leaveBalances = employees.flatMap((employee) =>
    leaveTypes
      .filter((type) =>
        ["casual leave", "sick leave"].includes(type.name.toLowerCase())
      )
      .map((type) => ({
        employee_id: employee.id,
        leave_type_id: type.id,
        year: Number(today.slice(0, 4)),
        allocated_days: type.annual_quota,
        used_days:
          approvedLeaveTypeByEmployee.get(employee.id) === type.id ? 1 : 0,
        balance_days:
          type.annual_quota -
          (approvedLeaveTypeByEmployee.get(employee.id) === type.id ? 1 : 0),
      }))
  );

  const absenceDates = new Map<string, string>();
  const attendanceLogs: Array<Record<string, unknown>> = [];
  const sessions: Array<Record<string, unknown>> = [];

  for (const [employeeIndex, employee] of employees.entries()) {
    let absenceIndex = (5 + employeeIndex * 4) % workdays.length;
    const approvedLeaveDate = approvedLeaveDates.get(employee.id);
    if (workdays[absenceIndex] === approvedLeaveDate) {
      absenceIndex = (absenceIndex + 1) % workdays.length;
    }
    const absenceDate = workdays[absenceIndex];
    absenceDates.set(employee.id, absenceDate);

    for (const [dayIndex, date] of workdays.entries()) {
      const onLeave = date === approvedLeaveDate;
      const absent = date === absenceDate;
      const halfDay = !onLeave && !absent && (dayIndex + employeeIndex) % 29 === 0;
      const checkInMinute = 42 + ((employeeIndex * 7 + dayIndex * 3) % 45);
      const checkIn = indiaTimestamp(
        date,
        8 + Math.floor(checkInMinute / 60),
        checkInMinute % 60
      );
      const logoutMinute = (employeeIndex * 11 + dayIndex * 5) % 75;
      const checkOut = indiaTimestamp(
        date,
        halfDay ? 13 : 17 + Math.floor((20 + logoutMinute) / 60),
        halfDay ? 15 : (20 + logoutMinute) % 60
      );
      const status = onLeave
        ? "on_leave"
        : absent
          ? "absent"
          : halfDay
            ? "half_day"
            : "present";

      attendanceLogs.push({
        employee_id: employee.id,
        attendance_date: date,
        check_in_time: absent || onLeave ? null : checkIn,
        session_check_in_time: absent || onLeave ? null : checkIn,
        check_out_time: absent || onLeave ? null : checkOut,
        total_hours: absent || onLeave ? 0 : halfDay ? 4.5 : 8,
        status,
        is_late: !absent && !onLeave && checkInMinute > 75,
        is_regularized: false,
        work_mode: (dayIndex + employeeIndex) % 4 === 0 ? "WFH" : "WFO",
        absence_reason: absent ? "Demo missed-punch scenario." : null,
        created_at: absent
          ? indiaTimestamp(date, 18, 30)
          : onLeave
            ? indiaTimestamp(date, 9, 0)
            : checkOut,
      });

      if (!absent && !onLeave) {
        sessions.push({
          user_id: employee.user_id,
          employee_id: employee.id,
          login_at: checkIn,
          logout_at: checkOut,
          source: "seeded",
          seed_key: `demo-session-${employee.employee_id}-${date}`,
          created_at: checkIn,
        });
      }
    }
  }

  const regularizations = employees.map((employee, index) => {
    const attendanceDate = absenceDates.get(employee.id)!;
    const status = ["pending", "approved", "rejected"][index % 3];
    const reviewed = status !== "pending";

    return {
      employee_id: employee.id,
      attendance_date: attendanceDate,
      proposed_check_in: "09:00",
      proposed_check_out: "18:00",
      reason: "Demo missed attendance punch correction request.",
      status,
      rejection_reason:
        status === "rejected" ? "Demo rejection reason for testing." : null,
      reviewed_by: reviewed ? employee.managerUserId : null,
      reviewed_at: reviewed
        ? indiaTimestamp(addDays(attendanceDate, 1), 17, 0)
        : null,
      submitted_by: employee.id,
      created_at: indiaTimestamp(addDays(attendanceDate, -1), 10, 0),
    };
  });

  const timesheets: Array<Record<string, unknown>> = [];
  const missedTickets: Array<Record<string, unknown>> = [];
  const pendingNotifications: Array<Record<string, unknown>> = [];

  for (const [employeeIndex, employee] of employees.entries()) {
    const absenceDate = absenceDates.get(employee.id)!;
    const attendanceTicketStatus = ["pending", "resolved", "rejected"][
      employeeIndex % 3
    ];
    const attendanceTicketReviewed =
      attendanceTicketStatus !== "pending";
    missedTickets.push({
      employee_id: employee.id,
      manager_id: employee.managerEmployeeId,
      attendance_date: absenceDate,
      ticket_type: "attendance_missing",
      recipient_type: "employee",
      attendance_hours: 8,
      timesheet_hours: 8,
      status: attendanceTicketStatus,
      reviewed_by: attendanceTicketReviewed ? employee.managerUserId : null,
      reviewed_at: attendanceTicketReviewed
        ? indiaTimestamp(addDays(absenceDate, 1), 16, 0)
        : null,
      rejection_reason:
        attendanceTicketStatus === "rejected"
          ? "Demo attendance ticket rejection reason."
          : null,
      created_at: indiaTimestamp(addDays(absenceDate, 1), 9, 15),
    });

    const missingWeekIndexes = new Set([
      2 + (employeeIndex % 3),
      Math.min(7 + (employeeIndex % 4), weekStarts.length - 2),
    ]);

    for (const [weekIndex, weekStart] of weekStarts.entries()) {
      if (missingWeekIndexes.has(weekIndex)) {
        const attendanceDate = addDays(weekStart, 4);
        const status = ["pending", "resolved", "rejected"][
          (employeeIndex + weekIndex) % 3
        ];
        const reviewed = status !== "pending";

        missedTickets.push({
          employee_id: employee.id,
          manager_id: employee.managerEmployeeId,
          attendance_date: attendanceDate,
          ticket_type: "timesheet_not_submitted",
          recipient_type: "employee",
          attendance_hours: 8,
          timesheet_hours: 0,
          status,
          reviewed_by: reviewed ? employee.managerUserId : null,
          reviewed_at: reviewed
            ? indiaTimestamp(addDays(attendanceDate, 1), 16, 0)
            : null,
          rejection_reason:
            status === "rejected"
              ? "Demo ticket rejection reason."
              : null,
          created_at: indiaTimestamp(attendanceDate, 18, 15),
        });

        if (status === "pending") {
          pendingNotifications.push({
            employee_id: employee.id,
            recipient_user_id: employee.user_id,
            title: "Demo: Timesheet Not Submitted",
            message: `Your test timesheet for week ${weekStart} is missing.`,
            type: "timesheet_not_submitted",
            is_read: false,
            created_at: indiaTimestamp(attendanceDate, 18, 15),
          });
        }
        continue;
      }

      const weekDates = Array.from({ length: 5 }, (_, day) =>
        addDays(weekStart, day)
      ).filter((date) => date >= startDate && date <= historyEndDate);
      const entryOneHours: Record<string, number> = {};
      const entryTwoHours: Record<string, number> = {};

      for (const date of weekDates) {
        if (date === approvedLeaveDates.get(employee.id)) continue;
        const baseHours = 4 + ((employeeIndex + weekIndex) % 3) * 0.5;
        entryOneHours[date] = baseHours;
        entryTwoHours[date] = 8 - baseHours;
      }

      const isCurrentWeek = weekStart === weekStarts[weekStarts.length - 1];
      const cycleStatus = ["approved", "submitted", "rejected", "draft"][
        (employeeIndex + weekIndex) % 4
      ];
      const status = isCurrentWeek ? "draft" : cycleStatus;
      const submittedDates =
        status === "draft" ? [] : Object.keys(entryOneHours);
      const statusByWeek = {
        [weekStart]: status === "draft" ? "draft" : "submitted",
      };
      const entries = [
        {
          id: `demo-${employee.employee_id}-${weekStart}-a`,
          task: "Feature implementation and review",
          projectId: employee.project_id,
          billable: true,
          hours: entryOneHours,
          statusByWeek,
        },
        {
          id: `demo-${employee.employee_id}-${weekStart}-b`,
          task: "Testing, documentation, and team sync",
          projectId: employee.secondaryProjectId,
          billable: weekIndex % 2 === 0,
          hours: entryTwoHours,
          statusByWeek,
        },
      ];
      const submittedAt = indiaTimestamp(
        weekDates[weekDates.length - 1] ?? weekStart,
        18,
        0
      );

      timesheets.push({
        employee_id: employee.id,
        week_start_date: weekStart,
        timesheet_data: {
          version: 2,
          entries,
          comments: {},
          submittedDates,
        },
        status,
        submitted_at: status === "draft" ? null : submittedAt,
        reviewed_by:
          ["approved", "rejected"].includes(status)
            ? employee.managerUserId
            : null,
        manager_comments:
          status === "rejected"
            ? "Demo review feedback for testing."
            : null,
        created_at: indiaTimestamp(weekStart, 9, 0),
        updated_at: submittedAt,
      });
    }
  }

  const insertBatch = async (
    table: string,
    rows: Array<Record<string, unknown>>
  ) => {
    if (rows.length === 0) return;
    const { error } = await client.from(table).insert(rows);
    if (error) throw new Error(`Insert ${table}: ${error.message}`);
  };

  await insertBatch("allocation_history", allocations);
  await insertBatch("employee_leave_balances", leaveBalances);
  await insertBatch("leave_requests", leaveRequests);
  await insertBatch("attendance_logs", attendanceLogs);
  await insertBatch("employee_sessions", sessions);
  await insertBatch("attendance_regularizations", regularizations);
  await insertBatch("employee_timesheets", timesheets);
  await insertBatch("attendance_timesheet_tickets", missedTickets);
  await insertBatch("notifications", pendingNotifications);

  return {
    workdays: workdays.length,
    sessions: sessions.length,
    attendanceLogs: attendanceLogs.length,
    timesheets: timesheets.length,
    missedTickets: missedTickets.length,
    leaveRequests: leaveRequests.length,
    regularizations: regularizations.length,
  };
}

async function cleanup(
  client: SupabaseClient,
  createdUserIds: string[],
  createdProjectIds: string[]
) {
  const { data: demoEmployeeRows, error: employeeLookupError } = await client
    .from("employees")
    .select("id")
    .eq("notes", EMPLOYEE_NOTE);

  if (employeeLookupError) {
    console.error("Seed cleanup employee lookup failed:", employeeLookupError);
  } else {
    const ids = (demoEmployeeRows ?? []).map((employee) => employee.id);
    if (ids.length > 0) {
      const childTables = [
        "attendance_timesheet_tickets",
        "attendance_regularizations",
        "employee_timesheets",
        "attendance_logs",
        "leave_requests",
        "employee_leave_balances",
        "allocation_history",
        "notifications",
      ];
      for (const table of childTables) {
        const result = await client.from(table).delete().in("employee_id", ids);
        if (result.error) {
          console.error(`Seed cleanup ${table} failed:`, result.error);
        }
      }
      const sessions = await client
        .from("employee_sessions")
        .delete()
        .eq("source", "seeded")
        .in("employee_id", ids);
      if (sessions.error) {
        console.error("Seed cleanup sessions failed:", sessions.error);
      }
    }

    for (const projectId of createdProjectIds) {
      const ownerReset = await client
        .from("projects")
        .update({ created_by_employee_id: null })
        .eq("id", projectId);
      if (ownerReset.error) {
        console.error("Seed cleanup project owner reset failed:", ownerReset.error);
      }
    }

    const employeeDelete = await client
      .from("employees")
      .delete()
      .eq("notes", EMPLOYEE_NOTE);
    if (employeeDelete.error) {
      console.error("Seed cleanup employees failed:", employeeDelete.error);
    }
  }

  for (const projectId of createdProjectIds) {
    const result = await client.from("projects").delete().eq("id", projectId);
    if (result.error) console.error("Seed cleanup project failed:", result.error);
  }

  for (const userId of createdUserIds) {
    const { error } = await client.auth.admin.deleteUser(userId);
    if (error) console.error("Seed cleanup auth account failed:", error.message);
  }
}

async function main() {
  const emails = demoEmployees.map(emailFor);
  const existingEmployeeIds = assertNoError(
    await supabase
      .from("employees")
      .select("employee_id")
      .like("employee_id", "TN%"),
    "Load existing employee IDs"
  );
  const highestEmployeeNumber = Math.max(
    5000,
    ...existingEmployeeIds
      .map((employee) => employee.employee_id.match(/^TN(\d+)$/))
      .filter((match): match is RegExpMatchArray => match !== null)
      .map((match) => Number(match[1]))
  );
  const employeeNumbers = demoEmployees.map(
    (_, index) => `TN${highestEmployeeNumber + index + 1}`
  );
  const existingEmployeesByEmail = assertNoError(
    await supabase
      .from("employees")
      .select("id, email, employee_id, notes")
      .in("email", emails),
    "Check demo employee emails"
  );
  const existingEmployeesByNumber = assertNoError(
    await supabase
      .from("employees")
      .select("id, email, employee_id, notes")
      .in("employee_id", employeeNumbers),
    "Check demo employee numbers"
  );

  if (
    existingEmployeesByEmail.length > 0 ||
    existingEmployeesByNumber.length > 0
  ) {
    throw new Error(
      "Demo employee records already exist. Refusing to duplicate or overwrite them."
    );
  }

  const nameCollisions = assertNoError(
    await supabase
      .from("projects")
      .select("id, name, description")
      .in("name", projectNames),
    "Check demo project names"
  );
  const foreignProjectCollision = nameCollisions.find(
    (project) => project.description !== PROJECT_NOTE
  );
  if (foreignProjectCollision) {
    throw new Error(
      `Refusing to overwrite existing project ${foreignProjectCollision.name}.`
    );
  }

  const departments = assertNoError(
    await supabase.from("departments").select("id, name"),
    "Load departments"
  );
  const departmentByName = new Map(
    departments.map((department) => [department.name, department.id])
  );
  for (const person of demoEmployees) {
    if (!departmentByName.has(person.department)) {
      throw new Error(`Required department not found: ${person.department}.`);
    }
  }

  const leaveTypes = assertNoError(
    await supabase
      .from("leave_types")
      .select("id, name, annual_quota")
      .eq("is_active", true),
    "Load active leave types"
  );
  if (
    !leaveTypes.some((type) => type.name.toLowerCase().includes("casual")) ||
    !leaveTypes.some((type) => type.name.toLowerCase().includes("sick"))
  ) {
    throw new Error("Active Casual Leave and Sick Leave types are required.");
  }

  const userIdsCreatedThisRun: string[] = [];
  const createdProjectIds: string[] = [];

  try {
    const users = await createOrReuseUsers(userIdsCreatedThisRun);
    const profiles = users.map((user) => ({
      id: user.id,
      email: user.email,
      full_name: user.fullName,
      role: "employee",
      must_change_password: false,
    }));
    const profileResult = await supabase
      .from("profiles")
      .upsert(profiles, { onConflict: "id" });
    if (profileResult.error) {
      throw new Error(`Upsert demo profiles: ${profileResult.error.message}`);
    }

    const projects = await createProjects(createdProjectIds);

    const today = getTodayInIndia();
    const employeesToInsert = demoEmployees.map((person, index) => {
      const joiningDate = addDays(
        addMonths(today, -(5 + (index % 2))),
        index * 2
      );
      const confirmationDate = addMonths(joiningDate, 3);
      const primaryProject = projects[index % projects.length];

      return {
        user_id: users[index].id,
        employee_id: employeeNumbers[index],
        first_name: person.firstName,
        last_name: person.lastName,
        email: users[index].email,
        phone: `+91990000${String(index + 1).padStart(4, "0")}`,
        gender: index % 2 === 0 ? "male" : "female",
        marital_status: index % 3 === 0 ? "married" : "single",
        department_id: departmentByName.get(person.department),
        project_id: primaryProject.id,
        designation: person.designation,
        employment_type: "full-time",
        joining_date: joiningDate,
        appointment_date: joiningDate,
        probation_duration: 3,
        probation_end_date: confirmationDate,
        confirmation_date: confirmationDate,
        reporting_manager: index < 5 ? "Aarav Menon" : "Kabir Sharma",
        work_location: "Hyderabad",
        salary: Number((person.annualCtc / 12).toFixed(2)),
        status: "active",
        experience_level: "experienced",
        total_experience_years: 1,
        total_experience_months: 12,
        shift_type: "general",
        is_reporting_manager: [0, 2, 4].includes(index),
        is_manager: [0, 2, 5].includes(index),
        is_bench_manager: [1, 3].includes(index),
        is_tl: [4, 7].includes(index),
        is_hr: false,
        is_payroll_hr: false,
        is_onboarding_hr: false,
        is_recruitment_hr: false,
        is_attendance_hr: false,
        hr_role_scopes: {},
        pf_eligible: true,
        esi_eligible: false,
        pt_eligible: true,
        tds_eligible: true,
        notes: EMPLOYEE_NOTE,
      };
    });

    const insertedEmployees = assertNoError(
      await supabase
        .from("employees")
        .insert(employeesToInsert)
        .select("id, employee_id, email, first_name, last_name, joining_date, department_id, project_id, user_id"),
      "Insert demo employees"
    );
    const employeeByNumber = new Map(
      insertedEmployees.map((employee) => [
        employee.employee_id,
        employee,
      ])
    );
    const byNumber = (number: number) =>
      employeeByNumber.get(employeeNumbers[number])!;

    const assignments = insertedEmployees.map((employee) => {
      const employeeIndex = employeeNumbers.indexOf(employee.employee_id);
      const manager = byNumber(employeeIndex < 5 ? 0 : 2);
      const primaryProject = projects[employeeIndex % projects.length];
      const secondaryProject = projects[(employeeIndex + 1) % projects.length];
      return {
        ...employee,
        annualCtc: demoEmployees[employeeIndex].annualCtc,
        managerEmployeeId: manager.id,
        managerUserId: manager.user_id,
        secondaryProjectId: secondaryProject.id,
        project_id: primaryProject.id,
      };
    });

    for (const employee of assignments) {
      const employeeIndex = employeeNumbers.indexOf(employee.employee_id);
      const manager = employeeIndex < 5 ? byNumber(0) : byNumber(2);
      const update = await supabase
        .from("employees")
        .update({
          reporting_manager_id: employee.id === manager.id ? null : manager.id,
          reporting_manager:
            `${manager.first_name} ${manager.last_name}`,
        })
        .eq("id", employee.id);
      if (update.error) {
        throw new Error(
          `Set reporting manager for ${employee.employee_id}: ${update.error.message}`
        );
      }
    }

    for (const project of projects) {
      const manager = byNumber(0);
      const update = await supabase
        .from("projects")
        .update({ created_by_employee_id: manager.id })
        .eq("id", project.id);
      if (update.error) {
        throw new Error(
          `Assign demo project owner: ${update.error.message}`
        );
      }
    }

    const counts = await insertOperationalData(
      supabase,
      assignments,
      projects,
      leaveTypes
    );

    console.log("Created fictional test employees and activity.");
    console.log(`Project ref: ${projectRef}`);
    console.log(`Employees: ${insertedEmployees.length}`);
    console.log(`Dedicated projects: ${projects.length}`);
    console.log(`Workdays in 90-day window: ${counts.workdays}`);
    console.log(`Attendance rows: ${counts.attendanceLogs}`);
    console.log(`Login/logout sessions: ${counts.sessions}`);
    console.log(`Timesheet rows: ${counts.timesheets}`);
    console.log(`Missed-timesheet tickets: ${counts.missedTickets}`);
    console.log(`Leave applications: ${counts.leaveRequests}`);
    console.log(`Attendance regularization requests: ${counts.regularizations}`);
    console.log(`All accounts use the supplied test password.`);
    console.log("Employee login emails:");
    users.forEach((user) => console.log(`  ${user.email}`));
  } catch (error) {
    console.error("Demo data creation failed; cleaning up test-only rows.");
    await cleanup(supabase, userIdsCreatedThisRun, createdProjectIds);
    throw error;
  }
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Test data seeding failed."
  );
  process.exitCode = 1;
});
