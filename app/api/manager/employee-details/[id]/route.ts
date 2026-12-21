
import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const supabase = await createClient();
    const admin = await createAdminClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized." },
        { status: 401 }
      );
    }

    // Find logged-in manager.
    const { data: manager, error: managerError } = await admin
      .from("employees")
      .select("id, user_id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (managerError || !manager) {
      return NextResponse.json(
        { success: false, error: "Manager profile not found." },
        { status: 404 }
      );
    }

    // Fetch employee.
    const { data: employee, error: employeeError } = await admin
      .from("employees")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (employeeError || !employee) {
      return NextResponse.json(
        { success: false, error: "Employee not found." },
        { status: 404 }
      );
    }

    // Verify Reporting Manager.
    if (
      String(employee.reporting_manager_id) !== String(manager.id)
    ) {
      return NextResponse.json(
        { success: false, error: "You cannot view this employee." },
        { status: 403 }
      );
    }

    // Check whether employee has an assigned project.
    const hasAssignedProject = (value: unknown): boolean => {
      if (Array.isArray(value)) {
        return value.some((item) => {
          if (typeof item === "string") {
            return item.trim().length > 0;
          }

          if (item && typeof item === "object") {
            const project = item as Record<string, unknown>;
            return Boolean(
              project.project_id ||
              project.id ||
              project.project_name ||
              project.name
            );
          }

          return false;
        });
      }

      if (typeof value === "string") {
        return value.trim().length > 0;
      }

      if (value && typeof value === "object") {
        const project = value as Record<string, unknown>;
        return Boolean(
          project.project_id ||
          project.id ||
          project.project_name ||
          project.name
        );
      }

      return false;
    };

    const projects =
      employee.assigned_projects ??
      employee.project_names ??
      employee.project_name ??
      employee.project ??
      [];

    if (!hasAssignedProject(projects)) {
      return NextResponse.json(
        {
          success: false,
          error: "This employee is not assigned to any project.",
        },
        { status: 403 }
      );
    }

    const firstName = employee.first_name || "";
    const lastName = employee.last_name || "";

    const skills = employee.technical_skills ?? [];

    const certifications = [
      employee.professional_certification_name,
      employee.professional_certification_organization,
    ].filter(Boolean);

    const shift = {
      name: employee.shift_name ?? employee.shift ?? "",
      start: employee.shift_start_time ?? employee.start_time ?? "",
      end: employee.shift_end_time ?? employee.end_time ?? "",
      timezone: employee.timezone ?? employee.time_zone ?? "",
    };

    return NextResponse.json({
      success: true,
      employee: {
        id: employee.id,
        employeeId:
          employee.employee_id ?? employee.employee_code ?? "",
        firstName,
        lastName,
        fullName: `${firstName} ${lastName}`.trim(),
        skills,
        certifications,
        designation:
          employee.designation ?? employee.job_title ?? "",
        projects,
        shift,
      },
    });
  } catch (error) {
    console.error("Manager employee details error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to load employee details.",
      },
      { status: 500 }
    );
  }
}
