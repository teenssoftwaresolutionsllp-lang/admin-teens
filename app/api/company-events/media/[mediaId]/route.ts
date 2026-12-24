import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { getS3Object } from "@/lib/s3";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ mediaId: string }>;
};

type MediaResult = {
  status?: number;
  body?: unknown;
  s3_key?: string | null;
};

function json(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const token = request.cookies.get("hrms_access_token")?.value;

    if (!token || !(await verifyCognitoAccessToken(token))) {
      return json({ error: "Unauthorized." }, 401);
    }

    const { mediaId } = await context.params;

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        mediaId
      )
    ) {
      return json({ error: "Invalid media ID." }, 400);
    }

    const result = await withCognitoTransaction(
      token,
      async (client) => {
        const query = await client.query<{ result: MediaResult | null }>(
          "SELECT public.get_company_event_media_object_data($1::uuid) AS result",
          [mediaId.toLowerCase()]
        );

        return query.rows[0]?.result;
      }
    );

    if (!result) {
      return json(
        { error: "Unable to retrieve event image." },
        500
      );
    }

    if (result.status !== 200 || !result.s3_key) {
      const status =
        typeof result.status === "number" &&
        result.status >= 400 &&
        result.status <= 599
          ? result.status
          : 404;

      return json(
        result.body ?? { error: "Event image is not available." },
        status
      );
    }

    const s3Object = await getS3Object(result.s3_key);

    if (!s3Object.Body) {
      return json({ error: "Image file is empty." }, 404);
    }

    return new NextResponse(
      s3Object.Body.transformToWebStream(),
      {
        status: 200,
        headers: {
          "Content-Type":
            s3Object.ContentType || "application/octet-stream",
          "Cache-Control": "private, no-store, max-age=0",
          "X-Content-Type-Options": "nosniff",
          "Content-Disposition": "inline",
        },
      }
    );
  } catch (error) {
    console.error("Company event image retrieval error:", error);

    return json(
      { error: "Unable to load event image." },
      500
    );
  }
}
