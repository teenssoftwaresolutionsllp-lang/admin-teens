import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

type EventData = {
  id?: string;
  status?: string;
};

type DbFunctionResult = {
  status?: number;
  body?: unknown;
  event?: EventData | null;
};

function respond(result: DbFunctionResult | null | undefined) {
  const status =
    typeof result?.status === "number" &&
    result.status >= 100 &&
    result.status <= 599
      ? result.status
      : 500;

  return NextResponse.json(
    result?.body ?? { error: "The company events operation failed." },
    { status }
  );
}

async function getAccessToken(request: NextRequest) {
  const token = request.cookies.get("hrms_access_token")?.value;

  if (!token || !(await verifyCognitoAccessToken(token))) {
    return null;
  }

  return token;
}

async function readJsonBody(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function notifyPublishedEvent(
  accessToken: string,
  result: DbFunctionResult
) {
  const event = result.event;

  if (
    result.status !== 200 &&
    result.status !== 201
  ) {
    return;
  }

  if (!event?.id || event.status !== "published") {
    return;
  }

  try {
    await withCognitoTransaction(accessToken, async (client) => {
      await client.query(
        "SELECT public.notify_company_event_data($1::uuid)",
        [event.id]
      );
    });
  } catch (error) {
    // The event write has already committed. Notification delivery is best-effort.
    console.error("Company event notification error:", error);
  }
}

export async function GET(request: NextRequest) {
  try {
    const accessToken = await getAccessToken(request);

    if (!accessToken) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const query = await client.query<{ result: DbFunctionResult }>(
          "SELECT public.get_company_events_data() AS result"
        );

        return query.rows[0]?.result;
      }
    );

    return respond(result);
  } catch (error) {
    console.error("Company events GET error:", error);
    return NextResponse.json(
      { error: "Failed to load company events." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const accessToken = await getAccessToken(request);

    if (!accessToken) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await readJsonBody(request);

    if (body === null) {
      return NextResponse.json(
        { error: "Invalid JSON body." },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const query = await client.query<{ result: DbFunctionResult }>(
          "SELECT public.create_company_event_data($1::jsonb) AS result",
          [JSON.stringify(body)]
        );

        return query.rows[0]?.result;
      }
    );

    if (!result) {
      return NextResponse.json(
        { error: "The company event operation returned no result." },
        { status: 500 }
      );
    }

    await notifyPublishedEvent(accessToken, result);
    return respond(result);
  } catch (error) {
    console.error("Company events POST error:", error);
    return NextResponse.json(
      { error: "Failed to create company event." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const accessToken = await getAccessToken(request);

    if (!accessToken) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await readJsonBody(request);

    if (body === null) {
      return NextResponse.json(
        { error: "Invalid JSON body." },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const query = await client.query<{ result: DbFunctionResult }>(
          "SELECT public.update_company_event_data($1::jsonb) AS result",
          [JSON.stringify(body)]
        );

        return query.rows[0]?.result;
      }
    );

    if (!result) {
      return NextResponse.json(
        { error: "The company event operation returned no result." },
        { status: 500 }
      );
    }

    await notifyPublishedEvent(accessToken, result);
    return respond(result);
  } catch (error) {
    console.error("Company events PATCH error:", error);
    return NextResponse.json(
      { error: "Failed to update company event." },
      { status: 500 }
    );
  }
}
