import { NextResponse } from "next/server";
import { createAdminClient, createClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";

// =========================================================
// HELPERS
// =========================================================

function getMonthDates(
  year: number,
  month: number
) {
  const monthStart =
    `${year}-${String(month).padStart(2, "0")}-01`;

  const daysInMonth =
    new Date(year, month, 0).getDate();

  const monthEnd =
    `${year}-${String(month).padStart(2, "0")}-${String(
      daysInMonth
    ).padStart(2, "0")}`;

  return {
    monthStart,
    monthEnd,
    daysInMonth,
  };
}

// =========================================================
// RESOLVE EMPLOYEE CALENDAR
// =========================================================


async function checkPayrollAccess() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      ok: false as const,
      status: 401,
      error: "Unauthorized",
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    throw new Error(`Failed to load profile: ${profileError.message}`);
  }

  if (profile?.role === "ceo" || profile?.role === "hr") {
    return { ok: true as const, user };
  }

  const admin = await createAdminClient();

  const { data: employee, error: employeeError } = await admin
    .from("employees")
    .select("is_payroll_hr")
    .eq("user_id", user.id)
    .maybeSingle();

  if (employeeError) {
    throw new Error(`Failed to load employee permissions: ${employeeError.message}`);
  }

  if (employee?.is_payroll_hr === true) {
    return { ok: true as const, user };
  }

  return {
    ok: false as const,
    status: 403,
    error: "Forbidden: Payroll HR or CEO access required",
  };
}

async function getEmployeeCalendarId(
  employeeId: string,
  calendarYear: number
): Promise<string | null> {
  const supabase = await createAdminClient();

  const { data: employee, error: employeeError } = await supabase
    .from("employees")
    .select("id, project_id, retained_calendar_id, shift_type")
    .eq("id", employeeId)
    .maybeSingle();

  if (employeeError) {
    throw new Error(
      `Failed to load employee: ${employeeError.message}`
    );
  }

  if (!employee) {
    throw new Error("Employee not found");
  }

  // Priority 1: Assigned project's calendar.
  if (employee.project_id) {
    const { data: project, error: projectError } = await supabase
      .from("projects")
      .select("calendar_id")
      .eq("id", employee.project_id)
      .maybeSingle();

    if (projectError) {
      throw new Error(
        `Failed to load project calendar: ${projectError.message}`
      );
    }

    return project?.calendar_id || null;
  }

  // Priority 2: Retained project calendar for bench employees.
  if (employee.retained_calendar_id) {
    return employee.retained_calendar_id;
  }

  // Priority 3: India calendar matching employee-level shift.
  const shiftType =
    employee.shift_type === "night" ? "night" : "general";

  const { data: calendar, error: calendarError } = await supabase
    .from("holiday_calendars")
    .select("id")
    .eq("country_code", "IN")
    .eq("shift_type", shiftType)
    .eq("calendar_year", calendarYear)
    .maybeSingle();

  if (calendarError) {
    throw new Error(
      `Failed to load default India calendar: ${calendarError.message}`
    );
  }

  return calendar?.id || null;
}


// =========================================================
// GET
//
// GET /api/payroll/calendar
// ?employeeId=xxx&month=10&year=2026
// =========================================================

export async function GET(
  request: Request
) {
  try {
    // -------------------------------------------------------
    // AUTHENTICATION
    // -------------------------------------------------------

    const access = await checkPayrollAccess();

    if (!access.ok) {
      return NextResponse.json(
        { error: access.error },
        { status: access.status }
      );
    }

    // -------------------------------------------------------
    // QUERY PARAMETERS
    // -------------------------------------------------------

    const { searchParams } =
      new URL(request.url);

    const employeeId =
      searchParams.get(
        "employeeId"
      );

    const month =
      Number(
        searchParams.get("month")
      );

    const year =
      Number(
        searchParams.get("year")
      );

    if (!employeeId) {
      return NextResponse.json(
        {
          error:
            "Employee ID is required",
        },
        {
          status: 400,
        }
      );
    }

    if (
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12
    ) {
      return NextResponse.json(
        {
          error:
            "Invalid month",
        },
        {
          status: 400,
        }
      );
    }

    if (
      !Number.isInteger(year) ||
      year < 2000 ||
      year > 2100
    ) {
      return NextResponse.json(
        {
          error:
            "Invalid year",
        },
        {
          status: 400,
        }
      );
    }

    // -------------------------------------------------------
    // GET EMPLOYEE CALENDAR
    // -------------------------------------------------------

    const calendarId =
      await getEmployeeCalendarId(
        employeeId,
        year
      );

    // -------------------------------------------------------
    // DATE RANGE
    // -------------------------------------------------------

    const {
      monthStart,
      monthEnd,
      daysInMonth,
    } = getMonthDates(
      year,
      month
    );

    const adminSupabase =
      await createAdminClient();

    // -------------------------------------------------------
    // LOAD HOLIDAYS
    // -------------------------------------------------------

    let holidayQuery =
      adminSupabase
        .from("holidays")
        .select(`
          id,
          calendar_id,
          holiday_date,
          title,
          is_optional,
          is_working_day
        `)
        .gte(
          "holiday_date",
          monthStart
        )
        .lte(
          "holiday_date",
          monthEnd
        );

    if (calendarId) {
      holidayQuery =
        holidayQuery.eq(
          "calendar_id",
          calendarId
        );
    } else {
      holidayQuery =
        holidayQuery.is(
          "calendar_id",
          null
        );
    }

    const {
      data: holidays,
      error: holidayError,
    } = await holidayQuery.order(
      "holiday_date",
      {
        ascending: true,
      }
    );

    if (holidayError) {
      throw new Error(
        `Failed to load holidays: ${holidayError.message}`
      );
    }

    // -------------------------------------------------------
    // WORKING SATURDAYS
    // -------------------------------------------------------

    const workingSaturdays =
      await DataStore.getWorkingSaturdays(
        year,
        month,
        calendarId
      );

    // -------------------------------------------------------
    // BUILD CALENDAR DAYS
    // -------------------------------------------------------

    const days = [];

    for (
      let day = 1;
      day <= daysInMonth;
      day++
    ) {
      const date =
        `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

      const currentDate =
        new Date(
          `${date}T00:00:00`
        );

      const dayOfWeek =
        currentDate.getDay();

      const holidaysForDate =
        (holidays || []).filter(
          (holiday: { holiday_date?: string | null }) =>
            String(
              holiday.holiday_date
            ).slice(0, 10) === date
        );

      const isSunday =
        dayOfWeek === 0;

      const isSaturday =
        dayOfWeek === 6;

      const isWorkingSaturday =
        isSaturday &&
        workingSaturdays.includes(
          day
        );

      const isNormalHoliday =
        holidaysForDate.some(
          (holiday: { is_working_day?: boolean | null; is_optional?: boolean | null }) =>
            holiday.is_working_day !==
              true &&
            holiday.is_optional !==
              true
        );

      let isWorkingDay = true;

      // Sunday
      if (isSunday) {
        isWorkingDay = false;
      }

      // Saturday
      if (
        isSaturday &&
        !isWorkingSaturday
      ) {
        isWorkingDay = false;
      }

      // Company holiday
      if (isNormalHoliday) {
        isWorkingDay = false;
      }

      // Working Saturday override
      if (
        isWorkingSaturday
      ) {
        isWorkingDay = true;
      }

      days.push({
        date,
        day,
        dayName:
          currentDate.toLocaleDateString(
            "en-US",
            {
              weekday: "short",
            }
          ),
        dayOfWeek,
        isSunday,
        isSaturday,
        isWorkingSaturday,
        isWorkingDay,
        holidays:
          holidaysForDate,
      });
    }

    // -------------------------------------------------------
    // SUMMARY
    // -------------------------------------------------------

    const workingDays =
      days.filter(
        (day) =>
          day.isWorkingDay
      ).length;

    const holidaysCount =
      days.filter(
        (day) =>
          !day.isWorkingDay
      ).length;

    return NextResponse.json({
      success: true,

      employeeId,

      calendarId,

      month,

      year,

      monthStart,

      monthEnd,

      daysInMonth,

      workingDays,

      holidaysCount,

      workingSaturdays,

      holidays:
        holidays || [],

      days,
    });
  } catch (error: unknown) {
    console.error(
      "Payroll calendar GET error:",
      error
    );

    const message =
      error instanceof Error
        ? error.message
        : "Failed to load payroll calendar";

    return NextResponse.json(
      {
        error: message,
      },
      {
        status: 500,
      }
    );
  }
}

// =========================================================
// POST
//
// POST /api/payroll/calendar
//
// {
//   employeeId: "...",
//   date: "2026-10-10",
//   enabled: true
// }
// =========================================================

export async function POST(
  request: Request
) {
  try {
    // -------------------------------------------------------
    // AUTHENTICATION
    // -------------------------------------------------------

    const access = await checkPayrollAccess();

    if (!access.ok) {
      return NextResponse.json(
        { error: access.error },
        { status: access.status }
      );
    }

    // -------------------------------------------------------
    // REQUEST BODY
    // -------------------------------------------------------

    const body =
      await request.json();

    const {
      employeeId,
      date,
      enabled,
    } = body;

    if (!employeeId) {
      return NextResponse.json(
        {
          error:
            "Employee ID is required",
        },
        {
          status: 400,
        }
      );
    }

    if (!date) {
      return NextResponse.json(
        {
          error:
            "Date is required",
        },
        {
          status: 400,
        }
      );
    }

    if (
      typeof enabled !==
      "boolean"
    ) {
      return NextResponse.json(
        {
          error:
            "Enabled must be true or false",
        },
        {
          status: 400,
        }
      );
    }

    // -------------------------------------------------------
    // VALIDATE DATE
    // -------------------------------------------------------

    const selectedDate =
      new Date(
        `${date}T00:00:00`
      );

    if (
      Number.isNaN(
        selectedDate.getTime()
      )
    ) {
      return NextResponse.json(
        {
          error:
            "Invalid date",
        },
        {
          status: 400,
        }
      );
    }

    // -------------------------------------------------------
    // ONLY SATURDAY
    // -------------------------------------------------------

    if (
      selectedDate.getDay() !== 6
    ) {
      return NextResponse.json(
        {
          error:
            "Only Saturdays can be changed",
        },
        {
          status: 400,
        }
      );
    }

    // -------------------------------------------------------
    // GET EMPLOYEE CALENDAR
    // -------------------------------------------------------

    const calendarId = await getEmployeeCalendarId(
      employeeId,
      Number(date.slice(0,4))
    );

    // -------------------------------------------------------
    // SAVE
    // -------------------------------------------------------

    await DataStore.setWorkingSaturday(
      date,
      enabled,
      calendarId
    );

    // -------------------------------------------------------
    // RETURN UPDATED DATA
    // -------------------------------------------------------

    const selectedYear =
      selectedDate.getFullYear();

    const selectedMonth =
      selectedDate.getMonth() + 1;

    const workingSaturdays =
      await DataStore.getWorkingSaturdays(
        selectedYear,
        selectedMonth,
        calendarId
      );

    return NextResponse.json({
      success: true,

      employeeId,

      calendarId,

      date,

      enabled,

      workingSaturdays,
    });
  } catch (error: unknown) {
    console.error(
      "Payroll calendar POST error:",
      error
    );

    const message =
      error instanceof Error
        ? error.message
        : "Failed to update payroll calendar";

    return NextResponse.json(
      {
        error: message,
      },
      {
        status: 500,
      }
    );
  }
}