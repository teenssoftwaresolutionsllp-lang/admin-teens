
import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";
import { getS3Object } from "@/lib/s3";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type RouteContext = {
  params: Promise<{ mediaId: string }>;
};

export async function GET(
  request: Request,
  context: RouteContext
) {
  try {
    // 1. Authenticate the user
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Unauthorized." },
        { status: 401 }
      );
    }

    // 2. Validate media ID
    const { mediaId } = await context.params;

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        mediaId
      )
    ) {
      return NextResponse.json(
        { error: "Invalid media ID." },
        { status: 400 }
      );
    }

    const admin = await createAdminClient();

    // 3. Find the event media record
    const { data: media, error: mediaError } = await admin
      .from("company_event_media")
      .select("id, event_id, s3_key")
      .eq("id", mediaId)
      .maybeSingle();

    if (mediaError) {
      console.error("Event media lookup error:", mediaError);

      return NextResponse.json(
        { error: "Unable to retrieve event image." },
        { status: 500 }
      );
    }

    if (!media || !media.s3_key) {
      return NextResponse.json(
        { error: "Event image not found." },
        { status: 404 }
      );
    }

    // 4. Verify that the associated event is visible
    // Match the existing /api/event GET visibility rules.
    const now = new Date().toISOString();

    const { data: event, error: eventError } = await admin
      .from("company_events")
      .select("id")
      .eq("id", media.event_id)
      .eq("event_type", "event")
      .eq("status", "published")
      .or(`expires_at.is.null,expires_at.gt.${now}`)
      .maybeSingle();

    if (eventError) {
      console.error("Event visibility lookup error:", eventError);

      return NextResponse.json(
        { error: "Unable to verify event visibility." },
        { status: 500 }
      );
    }

    if (!event) {
      return NextResponse.json(
        { error: "Event image is not available." },
        { status: 404 }
      );
    }

    // 5. Retrieve the image from private S3
    const s3Object = await getS3Object(media.s3_key);

    if (!s3Object.Body) {
      return NextResponse.json(
        { error: "Image file is empty." },
        { status: 404 }
      );
    }

    const stream = s3Object.Body.transformToWebStream();

    return new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": s3Object.ContentType || "application/octet-stream",
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
      },
    });
  } catch (error) {
    console.error("Event image retrieval error:", error);

    return NextResponse.json(
      { error: "Unable to load event image." },
      { status: 500 }
    );
  }
}
