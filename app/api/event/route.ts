import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { deleteS3Object } from "@/lib/s3";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

type DbResult = {
  status?: number;
  body?: Record<string, unknown>;
  event?: Record<string, unknown>;
  s3_key?: string | null;
  s3_keys?: string[];
};

function json(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}

function respond(result: DbResult | null | undefined) {
  const status =
    typeof result?.status === "number" &&
    result.status >= 100 &&
    result.status <= 599
      ? result.status
      : 500;

  return json(
    result?.body ?? { success: false, error: "Event operation failed." },
    status
  );
}

async function getToken(request: NextRequest) {
  const token = request.cookies.get("hrms_access_token")?.value;
  if (!token || !(await verifyCognitoAccessToken(token))) return null;
  return token;
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

async function notifyPublishedEvent(token: string, eventId: string) {
  try {
    await withCognitoTransaction(token, async (client) => {
      await client.query(
        "SELECT public.notify_company_event_data($1::uuid)",
        [eventId]
      );
    });
  } catch (error) {
    // The event write has already committed; notification failure must not
    // report the committed event write as failed.
    console.error("Company event notification error:", error);
  }
}

async function cleanupS3Keys(keys: string[]) {
  const uniqueKeys = [...new Set(keys.filter(Boolean))];
  const results = await Promise.allSettled(
    uniqueKeys.map((key) => deleteS3Object(key))
  );

  results.forEach((result) => {
    if (result.status === "rejected") {
      console.error("Company event S3 cleanup error:", result.reason);
    }
  });
}

export async function GET(request: NextRequest) {
  try {
    const token = await getToken(request);
    if (!token) return json({ success: false, error: "Unauthorized." }, 401);

    const result = await withCognitoTransaction(token, async (client) => {
      const query = await client.query<{ result: DbResult | null }>(
        "SELECT public.get_company_events_data() AS result"
      );
      return query.rows[0]?.result;
    });

    if (!result) {
      return json({ success: false, error: "Unable to load events." }, 500);
    }

    const status =
      typeof result.status === "number" ? result.status : 500;
    const body = result.body ?? { success: false, error: "Unable to load events." };

    if (status !== 200) return json(body, status);

    const events = Array.isArray(body.events)
      ? body.events.map((event) => {
          if (!event || typeof event !== "object") return event;
          const row = event as Record<string, unknown>;
          const media = Array.isArray(row.media)
            ? row.media.map((photo) => {
                if (!photo || typeof photo !== "object") return photo;
                const item = photo as Record<string, unknown>;
                return {
                  ...item,
                  image_url: item.s3_key
                    ? `/api/company-events/media/${item.id}`
                    : item.image_url,
                };
              })
            : [];
          return { ...row, media };
        })
      : [];

    return json({ ...body, events }, 200);
  } catch (error) {
    console.error("GET events error:", error);
    return json(
      { success: false, error: "Something went wrong while loading events." },
      500
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const token = await getToken(request);
    if (!token) return json({ success: false, error: "Unauthorized." }, 401);

    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ success: false, error: "Invalid request body." }, 400);
    }

    const action = String(body.action || "").trim().toLowerCase();

    if (action === "create") {
      if (!String(body.title || "").trim()) {
        return json({ success: false, error: "Event title is required." }, 400);
      }
      if (!body.event_date) {
        return json({ success: false, error: "Event date is required." }, 400);
      }

      const payload = {
        title: String(body.title).trim(),
        description: body.description ?? null,
        event_date: body.event_date,
        end_date: body.end_date ?? null,
        location: body.location ?? null,
        event_type: body.event_type || "event",
        audience_scope:
          !body.audience_scope || body.audience_scope === "all"
            ? "company"
            : body.audience_scope,
        expires_at: body.expires_at ?? null,
        status: body.status || "draft",
        department_ids: body.department_ids,
        employee_ids: body.employee_ids,
      };

      const result = await withCognitoTransaction(token, async (client) => {
        const query = await client.query<{ result: DbResult | null }>(
          "SELECT public.create_company_event_data($1::jsonb) AS result",
          [JSON.stringify(payload)]
        );
        return query.rows[0]?.result;
      });

      if (result?.status === 201) {
        const eventId = result.event?.id;
        if (result.event?.status === "published" && isUuid(eventId)) {
          await notifyPublishedEvent(token, eventId);
        }
      }

      return respond(result);
    }

    if (action === "update" || action === "publish") {
      const eventId = body.id;
      if (!isUuid(eventId)) {
        return json({ success: false, error: "A valid event ID is required." }, 400);
      }

      const payload =
        action === "publish"
          ? { id: eventId, status: "published" }
          : {
              ...body,
              id: eventId,
              action: undefined,
              created_by: undefined,
              published_at: undefined,
            };

      const result = await withCognitoTransaction(token, async (client) => {
        const query = await client.query<{ result: DbResult | null }>(
          "SELECT public.update_company_event_data($1::jsonb) AS result",
          [JSON.stringify(payload)]
        );
        return query.rows[0]?.result;
      });

      if (
        action === "publish" &&
        result?.status === 200
      ) {
        await notifyPublishedEvent(token, eventId);
      }

      return respond(result);
    }

    if (action === "cancel") {
      if (!isUuid(body.id)) {
        return json({ success: false, error: "A valid event ID is required." }, 400);
      }

      const result = await withCognitoTransaction(token, async (client) => {
        const query = await client.query<{ result: DbResult | null }>(
          "SELECT public.cancel_company_event_data($1::uuid) AS result",
          [body.id]
        );
        return query.rows[0]?.result;
      });

      return respond(result);
    }

    if (action === "delete_photo") {
      const mediaId = body.photo_id || body.id;
      if (!isUuid(mediaId)) {
        return json({ success: false, error: "A valid photo ID is required." }, 400);
      }

      const result = await withCognitoTransaction(token, async (client) => {
        const query = await client.query<{ result: DbResult | null }>(
          "SELECT public.delete_company_event_media_data($1::uuid) AS result",
          [mediaId]
        );
        return query.rows[0]?.result;
      });

      if (result?.status === 200 && result.s3_key) {
        await cleanupS3Keys([result.s3_key]);
      }

      return respond(result);
    }

    if (action === "add_photo") {
      return json(
        {
          success: false,
          error: "Use the private company event media upload endpoint.",
        },
        410
      );
    }

    return json({ success: false, error: "Invalid action." }, 400);
  } catch (error) {
    console.error("POST event error:", error);
    return json(
      { success: false, error: "Something went wrong while processing the event." },
      500
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const token = await getToken(request);
    if (!token) return json({ success: false, error: "Unauthorized." }, 401);

    let eventId = request.nextUrl.searchParams.get("id");

    if (!eventId) {
      try {
        const body = await request.json();
        eventId = body.id || body.event_id || null;
      } catch {
        // The request may contain only a query parameter.
      }
    }

    if (!isUuid(eventId)) {
      return json({ success: false, error: "A valid event ID is required." }, 400);
    }

    const result = await withCognitoTransaction(token, async (client) => {
      const query = await client.query<{ result: DbResult | null }>(
        "SELECT public.delete_company_event_data($1::uuid) AS result",
        [eventId]
      );
      return query.rows[0]?.result;
    });

    if (result?.status === 200 && Array.isArray(result.s3_keys)) {
      await cleanupS3Keys(result.s3_keys);
    }

    return respond(result);
  } catch (error) {
    console.error("DELETE event error:", error);
    return json(
      { success: false, error: "Something went wrong while deleting the event." },
      500
    );
  }
}
