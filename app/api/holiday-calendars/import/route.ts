import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type DbResult = {
  status?: number;
  body?: Record<string, unknown>;
};

async function getAccessToken(request: NextRequest) {
  const token = request.cookies.get("hrms_access_token")?.value;
  if (!token || !(await verifyCognitoAccessToken(token))) return null;
  return token;
}

async function getCalendar(accessToken: string, calendarId: string) {
  return withCognitoTransaction(accessToken, async (client) => {
    const query = await client.query<{ result: DbResult }>(
      "SELECT public.get_holiday_calendar_document_data($1::uuid) AS result",
      [calendarId]
    );
    return query.rows[0]?.result ?? null;
  });
}

function respond(result: DbResult | null | undefined) {
  const status =
    typeof result?.status === "number" &&
    result.status >= 100 && result.status <= 599
      ? result.status
      : 500;
  return NextResponse.json(
    result?.body ?? { error: "Holiday calendar operation failed." },
    { status }
  );
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  try {
    const accessToken = await getAccessToken(request);
    if (!accessToken) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const calendarId = body?.calendar_id;
    const holidays = body?.holidays;

    if (typeof calendarId !== "string" || !UUID_PATTERN.test(calendarId)) {
      return NextResponse.json({ error: "A valid calendar_id is required." }, { status: 400 });
    }
    if (!Array.isArray(holidays) || holidays.length === 0 || holidays.length > 500) {
      return NextResponse.json({ error: "Provide between 1 and 500 holiday entries." }, { status: 400 });
    }

    const normalizedHolidays = holidays.map((holiday: unknown) => {
      if (!holiday || typeof holiday !== "object") throw new Error("Invalid holiday entry.");
      const item = holiday as Record<string, unknown>;
      if (
        typeof item.holiday_date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(item.holiday_date) ||
        typeof item.title !== "string" ||
        !item.title.trim() ||
        item.title.trim().length > 150 ||
        (item.is_optional !== undefined && typeof item.is_optional !== "boolean") ||
        (item.is_working_day !== undefined && typeof item.is_working_day !== "boolean")
      ) {
        throw new Error("Each holiday needs a valid date, title, and boolean flags.");
      }
      return {
        holiday_date: item.holiday_date,
        title: item.title.trim(),
        is_optional: item.is_optional === true,
        is_working_day: item.is_working_day === true,
      };
    });

    const result = await withCognitoTransaction(accessToken, async (client) => {
      const query = await client.query<{ result: DbResult }>(
        "SELECT public.import_holiday_calendar_with_edits_secure($1::uuid, $2::jsonb) AS result",
        [calendarId, JSON.stringify(normalizedHolidays)]
      );
      return query.rows[0]?.result ?? null;
    });

    return respond(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unexpected error while importing holiday calendar." },
      { status: 400 }
    );
  }
}
