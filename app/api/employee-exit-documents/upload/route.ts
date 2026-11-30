
import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import { uploadToS3 } from "@/lib/s3";

export const runtime = "nodejs";

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const ALLOWED_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

export async function POST(request: Request) {
  try {
    // Authenticate the current user.
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Unauthorized. Please sign in again." },
        { status: 401 }
      );
    }

    const formData = await request.formData();

    const employeeId = formData.get("employee_id");
    const purpose = formData.get("purpose");
    const file = formData.get("file");

    if (
      typeof employeeId !== "string" ||
      !employeeId.trim() ||
      typeof purpose !== "string" ||
      !["resignation", "termination"].includes(purpose) ||
      !file ||
      typeof file === "string"
    ) {
      return NextResponse.json(
        { error: "Employee, upload purpose, and document are required." },
        { status: 400 }
      );
    }

    // Validate file size and type.
    if (file.size === 0 || file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "Document must be between 1 byte and 5 MB." },
        { status: 400 }
      );
    }

    const extension = file.name.split(".").pop()?.toLowerCase();

    if (
      !extension ||
      !Object.prototype.hasOwnProperty.call(ALLOWED_TYPES, extension) ||
      file.type !== ALLOWED_TYPES[extension]
    ) {
      return NextResponse.json(
        { error: "Only PDF, JPG, JPEG, and PNG documents are allowed." },
        { status: 400 }
      );
    }

    // Read the user's role and the target employee securely.
    const admin = await createAdminClient();

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Exit document profile lookup failed:", profileError);
      return NextResponse.json(
        { error: "Unable to verify your account permissions." },
        { status: 500 }
      );
    }

    const role = String(profile?.role || "").toLowerCase();
    const isHRorCEO = role === "hr" || role === "ceo";

    const { data: employee, error: employeeError } = await admin
      .from("employees")
      .select("id, user_id, status")
      .eq("id", employeeId)
      .maybeSingle();

    if (employeeError) {
      console.error("Exit document employee lookup failed:", employeeError);
      return NextResponse.json(
        { error: "Unable to verify the employee." },
        { status: 500 }
      );
    }

    if (!employee) {
      return NextResponse.json(
        { error: "Employee not found." },
        { status: 404 }
      );
    }

    if (purpose === "resignation") {
      // Employees can upload resignation documents only for themselves.
      if (employee.user_id !== user.id || employee.status !== "active") {
        return NextResponse.json(
          { error: "You are not authorized to upload this resignation document." },
          { status: 403 }
        );
      }
    } else {
      // Termination and layoff documents are restricted to HR and CEO.
      if (!isHRorCEO) {
        return NextResponse.json(
          { error: "Only HR or CEO can upload termination documents." },
          { status: 403 }
        );
      }
    }

    // Upload to the private S3 bucket.
    const key = `employee-exit-documents/${employee.id}/${randomUUID()}.${extension}`;

    await uploadToS3({
      key,
      body: Buffer.from(await file.arrayBuffer()),
      contentType: ALLOWED_TYPES[extension],
      contentLength: file.size,
    });

    return NextResponse.json({
      path: key,
      name: file.name,
    });
  } catch (error) {
    console.error("Employee exit document upload failed:", error);

    return NextResponse.json(
      { error: "Unable to upload the document. Please try again." },
      { status: 500 }
    );
  }
}
