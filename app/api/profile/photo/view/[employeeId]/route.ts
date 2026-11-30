
import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import { getS3SignedUrl } from "@/lib/s3";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ employeeId: string }> }
) {
  try {
    const { employeeId } = await params;

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        employeeId
      )
    ) {
      return NextResponse.json(
        { error: "Invalid employee ID." },
        { status: 400 }
      );
    }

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

    const admin = await createAdminClient();

    const { data: employee, error: employeeError } = await admin
      .from("employees")
      .select("id, user_id, email, reporting_manager_id")
      .eq("id", employeeId)
      .maybeSingle();

    if (employeeError) throw employeeError;

    if (!employee) {
      return NextResponse.json(
        { error: "Employee not found." },
        { status: 404 }
      );
    }

    const isOwner =
      employee.user_id === user.id ||
      (!!employee.email &&
        employee.email.toLowerCase() === user.email?.toLowerCase());

    let isAuthorized = isOwner;

    if (!isAuthorized) {
      const { data: profile, error: profileError } = await admin
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

      if (profileError) throw profileError;

      const role = String(profile?.role || "").toLowerCase();

      if (["hr", "ceo"].includes(role)) {
        isAuthorized = true;
      } else if (role === "employee") {
        // Check whether the logged-in employee is the reporting
        // manager of the requested employee.
        const { data: manager, error: managerError } = await admin
          .from("employees")
          .select("id, is_reporting_manager")
          .eq("user_id", user.id)
          .maybeSingle();

        if (managerError) throw managerError;

        isAuthorized =
          !!manager &&
          manager.is_reporting_manager === true &&
          employee.reporting_manager_id === manager.id;
      }
    }

    if (!isAuthorized) {
      return NextResponse.json(
        { error: "You are not authorized to view this photo." },
        { status: 403 }
      );
    }

    const photoKey = `profile-photos/${employee.id}/profile`;
    const signedUrl = await getS3SignedUrl(photoKey, 300);

    return NextResponse.redirect(signedUrl, {
      headers: {
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[Profile Photo View] Error:", error);

    return NextResponse.json(
      { error: "Unable to retrieve profile photo." },
      { status: 500 }
    );
  }
}
