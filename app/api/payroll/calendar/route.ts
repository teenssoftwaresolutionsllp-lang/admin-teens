import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const revalidate = 0;

function getMonthDates(year: number, month: number) {
  const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;
  const daysInMonth = new Date(year, month, 0).getDate();
  const monthEnd = `${year}-${String(month).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;

  return { monthStart, monthEnd, daysInMonth };
}

async function getEmployeeCalendarId(
  client: Parameters<Parameters<typeof withCognitoTransaction>[1]>[0],
  employeeId: string,
  calendarYear: number
): Promise<string | null> {
  const employeeResult = await client.query(
    `SELECT id, project_id, retained_calendar_id, shift_type
     FROM public.employees
     WHERE id = $1
     LIMIT 1`,
    [employeeId]
  );

  const employee = employeeResult.rows[0];

  if (!employee) {
    throw new Error("Employee not found");
  }

  // Priority 1: Assigned project's calendar.
  if (employee.project_id) {
    const projectResult = await client.query(
      `SELECT calendar_id
       FROM public.projects
       WHERE id = $1
       LIMIT 1`,
      [employee.project_id]
    );

    return projectResult.rows[0]?.calendar_id || null;
  }

  // Priority 2: Retained calendar for bench employees.
  if (employee.retained_calendar_id) {
    return employee.retained_calendar_id;
  }

  // Priority 3: India calendar matching employee shift.
  const shiftType = employee.shift_type === "night" ? "night" : "general";

  const calendarResult = await client.query(
    `SELECT id
     FROM public.holiday_calendars
     WHERE country_code = 'IN'
       AND shift_type = $1
       AND calendar_year = $2
     LIMIT 1`,
    [shiftType, calendarYear]
  );

  return calendarResult.rows[0]?.id || null;
}

async function verifyAccess(accessToken: string | undefined) {
  return Boolean(
    accessToken && (await verifyCognitoAccessToken(accessToken))
  );
}

// =========================================================
// GET - EMPLOYEE OR COMPANY CALENDAR
// =========================================================

export async function GET(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!(await verifyAccess(accessToken))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const employeeId = request.nextUrl.searchParams.get("employeeId");
    const month = Number(request.nextUrl.searchParams.get("month"));
    const year = Number(request.nextUrl.searchParams.get("year"));

    if (
      employeeId !== null &&
      (!employeeId.trim() || employeeId.length > 100)
    ) {
      return NextResponse.json(
        { error: "Invalid employee ID" },
        { status: 400 }
      );
    }

    if (!Number.isInteger(month) || month < 1 || month > 12) {
      return NextResponse.json({ error: "Invalid month" }, { status: 400 });
    }

    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return NextResponse.json({ error: "Invalid year" }, { status: 400 });
    }

    const result = await withCognitoTransaction(accessToken!, async (client) => {
      // No employeeId means the company-wide calendar (calendar_id IS NULL).
      const calendarId = employeeId
        ? await getEmployeeCalendarId(client, employeeId, year)
        : null;

      const { monthStart, monthEnd, daysInMonth } = getMonthDates(year, month);

      const holidayResult = await client.query(
        `SELECT
           id,
           calendar_id,
           holiday_date::text AS holiday_date,
           title,
           is_optional,
           is_working_day
         FROM public.holidays
         WHERE holiday_date BETWEEN $1::date AND $2::date
           AND calendar_id IS NOT DISTINCT FROM $3::uuid
         ORDER BY holiday_date ASC`,
        [monthStart, monthEnd, calendarId]
      );

      const holidays = holidayResult.rows;

      // Preserve the existing DataStore behavior: include all working-day
      // holiday records for this calendar, then retain Saturdays only.
      const workingSaturdayResult = await client.query(
        `SELECT holiday_date::text AS holiday_date
         FROM public.holidays
         WHERE holiday_date BETWEEN $1::date AND $2::date
           AND is_working_day = TRUE
           AND calendar_id IS NOT DISTINCT FROM $3::uuid
         ORDER BY holiday_date ASC`,
        [monthStart, monthEnd, calendarId]
      );

      const workingSaturdays = workingSaturdayResult.rows
        .map((row) => {
          const date = String(row.holiday_date).slice(0, 10);
          return new Date(`${date}T00:00:00`).getDay() === 6
            ? Number(date.slice(8, 10))
            : null;
        })
        .filter((day): day is number => day !== null);

      const days = [];

      for (let day = 1; day <= daysInMonth; day++) {
        const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        const currentDate = new Date(`${date}T00:00:00`);
        const dayOfWeek = currentDate.getDay();

        const holidaysForDate = holidays.filter(
          (holiday) => String(holiday.holiday_date).slice(0, 10) === date
        );

        const isSunday = dayOfWeek === 0;
        const isSaturday = dayOfWeek === 6;
        const isWorkingSaturday =
          isSaturday && workingSaturdays.includes(day);

        const isNormalHoliday = holidaysForDate.some(
          (holiday) =>
            holiday.is_working_day !== true &&
            holiday.is_optional !== true
        );

        let isWorkingDay = true;

        if (isSunday) isWorkingDay = false;

        if (isSaturday && !isWorkingSaturday) {
          isWorkingDay = false;
        }

        if (isNormalHoliday) {
          isWorkingDay = false;
        }

        // A configured working Saturday overrides the normal Saturday rule.
        if (isWorkingSaturday) {
          isWorkingDay = true;
        }

        days.push({
          date,
          day,
          dayName: currentDate.toLocaleDateString("en-US", {
            weekday: "short",
          }),
          dayOfWeek,
          isSunday,
          isSaturday,
          isWorkingSaturday,
          isWorkingDay,
          holidays: holidaysForDate,
        });
      }

      const workingDays = days.filter((day) => day.isWorkingDay).length;
      const holidaysCount = days.filter((day) => !day.isWorkingDay).length;

      return {
        status: 200,
        body: {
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
          holidays,
          days,
        },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error: unknown) {
    console.error("Payroll calendar GET error:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to load payroll calendar",
      },
      { status: 500 }
    );
  }
}

// =========================================================
// POST - UPDATE A WORKING SATURDAY
// employeeId is optional: omitted means company-wide calendar.
// =========================================================

export async function POST(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!(await verifyAccess(accessToken))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { employeeId, date, enabled } = body;

    if (
      employeeId !== undefined &&
      (typeof employeeId !== "string" || !employeeId.trim())
    ) {
      return NextResponse.json(
        { error: "Invalid employee ID" },
        { status: 400 }
      );
    }

    if (typeof date !== "string" || !date.trim()) {
      return NextResponse.json({ error: "Date is required" }, { status: 400 });
    }

    if (typeof enabled !== "boolean") {
      return NextResponse.json(
        { error: "Enabled must be true or false" },
        { status: 400 }
      );
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: "Invalid date" }, { status: 400 });
    }

    const selectedDate = new Date(`${date}T00:00:00`);

    if (
      Number.isNaN(selectedDate.getTime()) ||
      selectedDate.getFullYear() !== Number(date.slice(0, 4)) ||
      selectedDate.getMonth() + 1 !== Number(date.slice(5, 7)) ||
      selectedDate.getDate() !== Number(date.slice(8, 10))
    ) {
      return NextResponse.json({ error: "Invalid date" }, { status: 400 });
    }

    if (selectedDate.getDay() !== 6) {
      return NextResponse.json(
        { error: "Only Saturdays can be changed" },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(accessToken!, async (client) => {
      const calendarId = employeeId
        ? await getEmployeeCalendarId(
            client,
            employeeId,
            selectedDate.getFullYear()
          )
        : null;

      // Remove the previous Working Saturday entry for this exact calendar.
      // IS NOT DISTINCT FROM matches NULL company-calendar IDs correctly.
      await client.query(
        `DELETE FROM public.holidays
         WHERE holiday_date = $1::date
           AND title ILIKE 'Working Saturday'
           AND calendar_id IS NOT DISTINCT FROM $2::uuid`,
        [date, calendarId]
      );

      if (enabled) {
        await client.query(
          `INSERT INTO public.holidays (
             calendar_id,
             holiday_date,
             title,
             is_optional,
             is_working_day
           )
           VALUES ($1::uuid, $2::date, 'Working Saturday', TRUE, TRUE)`,
          [calendarId, date]
        );
      }

      const year = selectedDate.getFullYear();
      const month = selectedDate.getMonth() + 1;
      const { monthStart, monthEnd } = getMonthDates(year, month);

      const workingSaturdayResult = await client.query(
        `SELECT holiday_date::text AS holiday_date
         FROM public.holidays
         WHERE holiday_date BETWEEN $1::date AND $2::date
           AND is_working_day = TRUE
           AND calendar_id IS NOT DISTINCT FROM $3::uuid
         ORDER BY holiday_date ASC`,
        [monthStart, monthEnd, calendarId]
      );

      const workingSaturdays = workingSaturdayResult.rows
        .map((row) => {
          const value = String(row.holiday_date).slice(0, 10);
          return new Date(`${value}T00:00:00`).getDay() === 6
            ? Number(value.slice(8, 10))
            : null;
        })
        .filter((day): day is number => day !== null);

      return {
        status: 200,
        body: {
          success: true,
          employeeId,
          calendarId,
          date,
          enabled,
          workingSaturdays,
        },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error: unknown) {
    console.error("Payroll calendar POST error:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to update payroll calendar",
      },
      { status: 500 }
    );
  }
}
