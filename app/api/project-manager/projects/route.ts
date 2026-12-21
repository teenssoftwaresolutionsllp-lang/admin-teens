
import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    // 1. Create Supabase clients
    const supabase = await createClient();
    const admin = await createAdminClient();

    // 2. Verify logged-in user
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        {
          success: false,
          message: "Unauthorized. Please log in again.",
        },
        { status: 401 }
      );
    }

    // 3. Read request body safely
    let body: Record<string, unknown>;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid request body.",
        },
        { status: 400 }
      );
    }

    // 4. Extract project details
    const {
      name,
      description,
      client_country,
      timezone,
      calendar_id,
      shift_start_time,
      shift_end_time,
      grace_period_minutes,
      half_day_cutoff_minutes,
      start_date,
      end_date,
      priority,
      status,
    } = body;

    // 5. Validate project name
    if (typeof name !== "string" || !name.trim()) {
      return NextResponse.json(
        {
          success: false,
          message: "Project name is required.",
        },
        { status: 400 }
      );
    }

    // 6. Validate client country
    if (
      typeof client_country !== "string" ||
      !client_country.trim()
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Please select a client country.",
        },
        { status: 400 }
      );
    }

    // 7. Validate timezone
    if (
      typeof timezone !== "string" ||
      !timezone.trim()
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Please select a timezone.",
        },
        { status: 400 }
      );
    }

    // 8. Validate optional date fields
    if (
      start_date !== undefined &&
      start_date !== null &&
      start_date !== "" &&
      typeof start_date !== "string"
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid project start date.",
        },
        { status: 400 }
      );
    }

    if (
      end_date !== undefined &&
      end_date !== null &&
      end_date !== "" &&
      typeof end_date !== "string"
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid project end date.",
        },
        { status: 400 }
      );
    }

    if (
      start_date &&
      end_date &&
      new Date(start_date) > new Date(end_date)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "End date cannot be before start date.",
        },
        { status: 400 }
      );
    }

    // 9. Find the logged-in employee
    const {
      data: employee,
      error: employeeError,
    } = await admin
      .from("employees")
      .select("id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (employeeError) {
      console.error("Employee lookup error:", employeeError);
      throw employeeError;
    }

    // 10. Prepare project data
    // Use default shift timings when frontend values are missing.
    const projectData = {
      name: name.trim(),

      description:
        typeof description === "string" && description.trim()
          ? description.trim()
          : null,

      client_country: client_country.trim(),
      timezone: timezone.trim(),

      calendar_id:
        typeof calendar_id === "string" && calendar_id.trim()
          ? calendar_id
          : null,

      shift_start_time:
        typeof shift_start_time === "string" &&
        shift_start_time.trim()
          ? shift_start_time.trim()
          : "09:00:00",

      shift_end_time:
        typeof shift_end_time === "string" &&
        shift_end_time.trim()
          ? shift_end_time.trim()
          : "18:00:00",

      grace_period_minutes:
        typeof grace_period_minutes === "number" &&
        Number.isFinite(grace_period_minutes)
          ? grace_period_minutes
          : 30,

      half_day_cutoff_minutes:
        typeof half_day_cutoff_minutes === "number" &&
        Number.isFinite(half_day_cutoff_minutes)
          ? half_day_cutoff_minutes
          : 150,

      created_by_employee_id: employee?.id ?? null,

      start_date:
        typeof start_date === "string" && start_date
          ? start_date
          : null,

      end_date:
        typeof end_date === "string" && end_date
          ? end_date
          : null,

      priority:
        typeof priority === "string" && priority.trim()
          ? priority.trim()
          : "Medium",

      status:
        typeof status === "string" && status.trim()
          ? status.trim()
          : "Planning",
    };

    // 11. Insert project into database
    const {
      data: project,
      error: insertError,
    } = await admin
      .from("projects")
      .insert(projectData)
      .select()
      .single();

    if (insertError) {
      console.error(
        "Project creation database error:",
        insertError
      );

      return NextResponse.json(
        {
          success: false,
          message: insertError.message,
        },
        { status: 500 }
      );
    }

    // 12. Return success response
    return NextResponse.json(
      {
        success: true,
        message: "Project created successfully.",
        project,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Create project API error:", error);

    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Something went wrong while creating the project.",
      },
      { status: 500 }
    );
  }
}
