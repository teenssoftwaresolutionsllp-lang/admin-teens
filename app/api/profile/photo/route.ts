
import { NextResponse } from "next/server";
import { uploadToS3 } from "@/lib/s3";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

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

type EmployeePhotoRecord = {
  id: string;
  employee_id: string | null;
  user_id: string | null;
  email: string | null;
  profile_photo_url: string | null;
};

async function findEmployeeByUser(
  adminClient: Awaited<ReturnType<typeof createAdminClient>>,
  userId: string,
  email: string | null
): Promise<{
  employee: EmployeePhotoRecord | null;
  error: string | null;
}> {
  const { data: userEmployee, error: userLookupError } =
    await adminClient
      .from("employees")
      .select("id, employee_id, user_id, email, profile_photo_url")
      .eq("user_id", userId)
      .maybeSingle();

  if (userLookupError) {
    console.error("Employee lookup by user_id failed:", userLookupError);
    return { employee: null, error: userLookupError.message };
  }

  if (userEmployee) {
    return {
      employee: userEmployee as EmployeePhotoRecord,
      error: null,
    };
  }

  if (!email) {
    return { employee: null, error: null };
  }

  const { data: emailEmployee, error: emailLookupError } =
    await adminClient
      .from("employees")
      .select("id, employee_id, user_id, email, profile_photo_url")
      .ilike("email", email)
      .maybeSingle();

  if (emailLookupError) {
    console.error("Employee lookup by email failed:", emailLookupError);
    return { employee: null, error: emailLookupError.message };
  }

  return {
    employee: emailEmployee as EmployeePhotoRecord | null,
    error: null,
  };
}

// GET - LOAD SAVED PROFILE PHOTO
export async function GET() {
  try {
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        {
          success: false,
          error: "Unauthorized. Please log in again.",
          avatarUrl: null,
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const adminClient = await createAdminClient();

    const { employee, error } = await findEmployeeByUser(
      adminClient,
      user.id,
      user.email?.trim().toLowerCase() || null
    );

    if (error) {
      return NextResponse.json(
        {
          success: false,
          error: "Unable to look up employee profile.",
        },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (!employee) {
      return NextResponse.json(
        { success: true, avatarUrl: null },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        success: true,
        avatarUrl: employee.profile_photo_url ?? null,
        employeeId: employee.id,
        employeeCode: employee.employee_id,
      },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    console.error("GET profile photo error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Failed to load profile photo.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

// POST - UPLOAD PROFILE PHOTO TO S3
export async function POST(request: Request) {
  try {
    // 1. AUTHENTICATE USER
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        {
          success: false,
          error: "You are not authenticated. Please log in again.",
        },
        { status: 401 }
      );
    }

    const authEmail = user.email?.trim().toLowerCase() || null;

    // 2. READ FORM DATA
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: "No image file was provided." },
        { status: 400 }
      );
    }

    // 3. VALIDATE IMAGE
    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid image type. Please upload JPG, JPEG, PNG, or WEBP.",
        },
        { status: 400 }
      );
    }

    if (file.size === 0) {
      return NextResponse.json(
        { success: false, error: "The uploaded image is empty." },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { success: false, error: "Image size must be less than 5 MB." },
        { status: 400 }
      );
    }

    // 4. FIND EMPLOYEE
    const adminClient = await createAdminClient();

    const {
      employee,
      error: employeeLookupError,
    } = await findEmployeeByUser(adminClient, user.id, authEmail);

    if (employeeLookupError) {
      return NextResponse.json(
        {
          success: false,
          error: "Failed to look up your employee record.",
        },
        { status: 500 }
      );
    }

    if (!employee) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Employee record not found for your login account. Please contact HR.",
        },
        { status: 404 }
      );
    }

    // 5. SYNCHRONIZE USER ID IF MATCHED BY EMAIL
    if (employee.user_id !== user.id) {
      const { error: userIdUpdateError } = await adminClient
        .from("employees")
        .update({ user_id: user.id })
        .eq("id", employee.id);

      if (userIdUpdateError) {
        console.error("Failed to synchronize employee user_id:", userIdUpdateError);

        return NextResponse.json(
          {
            success: false,
            error:
              "Unable to link your login account to your employee record.",
          },
          { status: 500 }
        );
      }
    }

    // 6. READ IMAGE BUFFER
    const buffer = Buffer.from(await file.arrayBuffer());

    if (!buffer.length) {
      return NextResponse.json(
        { success: false, error: "Unable to read uploaded image." },
        { status: 400 }
      );
    }

    // 7. UPLOAD IMAGE TO PRIVATE S3 BUCKET
    const photoKey = `profile-photos/${employee.id}/profile`;

    await uploadToS3({
      key: photoKey,
      body: buffer,
      contentType: file.type,
      contentLength: file.size,
    });

    // 8. SAVE APPLICATION PHOTO URL
    // The image-view route checks permissions and redirects to a
    // short-lived signed URL for the private S3 object.
    const avatarUrl = `/api/profile/photo/view/${employee.id}?v=${Date.now()}`;

    const {
      data: updatedEmployee,
      error: updateError,
    } = await adminClient
      .from("employees")
      .update({ profile_photo_url: avatarUrl })
      .eq("id", employee.id)
      .select("id, employee_id, user_id, email, profile_photo_url")
      .single();

    if (updateError || !updatedEmployee) {
      console.error("Failed to save employee profile photo URL:", updateError);

      throw new Error(
        `Failed to save profile photo: ${
          updateError?.message || "Employee record was not updated."
        }`
      );
    }

    // 9. RETURN UPDATED PHOTO URL
    return NextResponse.json(
      {
        success: true,
        message: "Profile photo uploaded successfully.",
        avatarUrl: updatedEmployee.profile_photo_url,
        employeeId: updatedEmployee.id,
        employeeCode: updatedEmployee.employee_id,
        email: updatedEmployee.email,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store, max-age=0" },
      }
    );
  } catch (error) {
    console.error("PROFILE PHOTO UPLOAD ERROR:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to upload profile photo.",
      },
      { status: 500 }
    );
  }
}
