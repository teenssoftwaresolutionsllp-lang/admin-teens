import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function hasAssignedProject(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasAssignedProject);
  if (typeof value === "string") return value.trim().length > 0;
  if (value && typeof value === "object") {
    const project = value as Record<string, unknown>;
    return Boolean(project.project_id || project.id || project.project_name || project.name);
  }
  return false;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const token = request.cookies.get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const { id } = await params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return NextResponse.json({ success: false, error: "Invalid employee ID." }, { status: 400 });
    }

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const managerResult = await client.query(
        `SELECT id FROM public.employees WHERE user_id = $1 LIMIT 1`,
        [actorId]
      );
      const manager = managerResult.rows[0];
      if (!manager) return { status: 404, body: { success: false, error: "Manager profile not found." } };

      const employeeResult = await client.query(
        `SELECT * FROM public.employees WHERE id = $1 LIMIT 1`,
        [id]
      );
      const employee = employeeResult.rows[0];
      if (!employee) return { status: 404, body: { success: false, error: "Employee not found." } };

      if (String(employee.reporting_manager_id) !== String(manager.id)) {
        return { status: 403, body: { success: false, error: "You cannot view this employee." } };
      }

      const projects =
        employee.assigned_projects ??
        employee.project_names ??
        employee.project_name ??
        employee.project ??
        [];

      if (!hasAssignedProject(projects)) {
        return {
          status: 403,
          body: { success: false, error: "This employee is not assigned to any project." },
        };
      }

      const firstName = employee.first_name || "";
      const lastName = employee.last_name || "";
      const certifications = [
        employee.professional_certification_name,
        employee.professional_certification_organization,
      ].filter(Boolean);

      return {
        status: 200,
        body: {
          success: true,
          employee: {
            id: employee.id,
            employeeId: employee.employee_id ?? employee.employee_code ?? "",
            firstName,
            lastName,
            fullName: `${firstName} ${lastName}`.trim(),
            skills: employee.technical_skills ?? [],
            certifications,
            designation: employee.designation ?? employee.job_title ?? "",
            projects,
            shift: {
              name: employee.shift_name ?? employee.shift ?? "",
              start: employee.shift_start_time ?? employee.start_time ?? "",
              end: employee.shift_end_time ?? employee.end_time ?? "",
              timezone: employee.timezone ?? employee.time_zone ?? "",
            },
          },
        },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Manager employee details error:", error);
    return NextResponse.json(
      { success: false, error: "Unable to load employee details." },
      { status: 500 }
    );
  }
}
