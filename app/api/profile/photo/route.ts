import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { uploadToS3 } from "@/lib/s3";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
];

type PhotoRow = {
  employee_id: string;
  employee_code: string | null;
  email?: string | null;
  profile_photo_url: string | null;
};

function unauthorized() {
  return NextResponse.json(
    { success: false, error: "Unauthorized. Please log in again." },
    { status: 401, headers: { "Cache-Control": "no-store" } }
  );
}

function handleError(error: unknown) {
  console.error("[Profile Photo] Error:", error);
  const message = error instanceof Error ? error.message : "";

  if (message.startsWith("Unauthorized:")) return unauthorized();

  if (message.includes("profile identity could not be resolved")) {
    return NextResponse.json(
      { success: false, error: "Unable to verify employee identity." },
      { status: 403 }
    );
  }

  return NextResponse.json(
    { success: false, error: "Unable to process profile photo." },
    { status: 500, headers: { "Cache-Control": "no-store" } }
  );
}

export async function GET(request: NextRequest) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;
  if (!accessToken) return unauthorized();

  try {
    const result = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const query = await client.query<PhotoRow>(
          `SELECT employee_id, employee_code, profile_photo_url
           FROM public.get_my_profile_photo_data()`
        );
        return query.rows[0] ?? null;
      }
    );

    return NextResponse.json(
      result
        ? {
            success: true,
            avatarUrl: result.profile_photo_url,
            employeeId: result.employee_id,
            employeeCode: result.employee_code,
          }
        : { success: true, avatarUrl: null },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: NextRequest) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;
  if (!accessToken) return unauthorized();

  let photoKey: string | null = null;

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: "No image file was provided." },
        { status: 400 }
      );
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json(
        { success: false, error: "Invalid image type. Upload JPG, JPEG, PNG, or WEBP." },
        { status: 400 }
      );
    }

    if (file.size === 0 || file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { success: false, error: "Image must be greater than 0 and no larger than 5 MB." },
        { status: 400 }
      );
    }

    const employee = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const query = await client.query<PhotoRow>(
          `SELECT employee_id, employee_code, profile_photo_url
           FROM public.get_my_profile_photo_data()`
        );
        return query.rows[0] ?? null;
      }
    );

    if (!employee) {
      return NextResponse.json(
        { success: false, error: "Employee record not found. Please contact HR." },
        { status: 404 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (!buffer.length) {
      return NextResponse.json(
        { success: false, error: "Unable to read uploaded image." },
        { status: 400 }
      );
    }

    photoKey = `profile-photos/${employee.employee_id}/profile`;

    await uploadToS3({
      key: photoKey,
      body: buffer,
      contentType: file.type,
      contentLength: file.size,
    });

    const avatarUrl =
      `/api/profile/photo/view/${employee.employee_id}?v=${Date.now()}`;

    const saved = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const query = await client.query<PhotoRow>(
          `SELECT employee_id, employee_code, email, profile_photo_url
           FROM public.save_my_profile_photo_url($1)`,
          [avatarUrl]
        );
        return query.rows[0] ?? null;
      }
    );

    if (!saved) {
      throw new Error("Profile photo metadata was not saved.");
    }

    return NextResponse.json(
      {
        success: true,
        message: "Profile photo uploaded successfully.",
        avatarUrl: saved.profile_photo_url,
        employeeId: saved.employee_id,
        employeeCode: saved.employee_code,
        email: saved.email,
      },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    // The S3 key is reused for each employee. Do not delete it here:
    // that could also delete the employee's previously saved photo.
    return handleError(error);
  }
}
