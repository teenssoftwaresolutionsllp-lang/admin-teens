import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { uploadToS3, deleteS3Object } from "@/lib/s3";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

const MAX_FILE_SIZE = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

type DbFunctionResult = {
  status?: number;
  body?: unknown;
};

function json(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}

function respond(result: DbFunctionResult | null | undefined) {
  const status =
    typeof result?.status === "number" &&
    result.status >= 100 &&
    result.status <= 599
      ? result.status
      : 500;

  return json(
    result?.body ?? { error: "The event image operation failed." },
    status
  );
}

async function getAccessToken(request: NextRequest) {
  const token = request.cookies.get("hrms_access_token")?.value;

  if (!token || !(await verifyCognitoAccessToken(token))) {
    return null;
  }

  return token;
}

export async function POST(request: NextRequest) {
  let uploadedKey: string | null = null;

  try {
    const accessToken = await getAccessToken(request);

    if (!accessToken) {
      return json({ error: "Unauthorized." }, 401);
    }

    const formData = await request.formData();
    const eventId = formData.get("event_id");
    const file = formData.get("file");
    const altText = formData.get("alt_text");

    if (
      typeof eventId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        eventId
      )
    ) {
      return json({ error: "A valid event ID is required." }, 400);
    }

    const normalizedEventId = eventId.toLowerCase();

    if (!(file instanceof File)) {
      return json({ error: "Please select an image." }, 400);
    }

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      return json(
        { error: "Only JPEG, PNG, and WebP images are allowed." },
        400
      );
    }

    if (file.size === 0 || file.size > MAX_FILE_SIZE) {
      return json(
        { error: "Image size must be greater than 0 and no more than 8 MB." },
        400
      );
    }

    if (altText !== null && typeof altText !== "string") {
      return json({ error: "Invalid image description." }, 400);
    }

    const cleanAltText =
      typeof altText === "string"
        ? altText.trim().slice(0, 250) || null
        : null;

    // Authorize HR/CEO and verify the event and current image count
    // before transferring the image to S3.
    const authorization = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const query = await client.query<{ result: DbFunctionResult }>(
          "SELECT public.authorize_company_event_media_upload($1::uuid) AS result",
          [normalizedEventId]
        );

        return query.rows[0]?.result;
      }
    );

    if (!authorization) {
      return json(
        { error: "The event image authorization returned no result." },
        500
      );
    }

    if (authorization.status !== 200) {
      return respond(authorization);
    }

    const mediaId = randomUUID();

    const extension =
      file.type === "image/jpeg"
        ? "jpg"
        : file.type === "image/png"
          ? "png"
          : "webp";

    const s3Key = `company-events/${normalizedEventId}/${mediaId}.${extension}`;
    const imageUrl = `/api/company-events/media/${mediaId}`;
    const buffer = Buffer.from(await file.arrayBuffer());

    uploadedKey = s3Key;

    await uploadToS3({
      key: s3Key,
      body: buffer,
      contentType: file.type,
      contentLength: file.size,
    });

    const result = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const query = await client.query<{ result: DbFunctionResult }>(
          "SELECT public.insert_company_event_media_data($1::jsonb) AS result",
          [
            JSON.stringify({
              id: mediaId,
              event_id: normalizedEventId,
              image_url: imageUrl,
              s3_key: s3Key,
              alt_text: cleanAltText,
            }),
          ]
        );

        return query.rows[0]?.result;
      }
    );

    if (!result || result.status !== 201) {
      await deleteS3Object(s3Key).catch((cleanupError) => {
        console.error("Event image S3 cleanup error:", cleanupError);
      });
      uploadedKey = null;

      if (!result) {
        return json(
          { error: "The event image database operation returned no result." },
          500
        );
      }

      return respond(result);
    }

    uploadedKey = null;
    return respond(result);
  } catch (error) {
    if (uploadedKey) {
      await deleteS3Object(uploadedKey).catch((cleanupError) => {
        console.error("Event image S3 cleanup error:", cleanupError);
      });
    }

    console.error("Company event image upload error:", error);

    return json(
      { error: "Unable to upload event image." },
      500
    );
  }
}
