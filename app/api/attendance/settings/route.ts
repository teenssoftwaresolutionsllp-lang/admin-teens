import { createAdminClient } from "@/lib/supabase-server";
import { NextResponse } from "next/server";
import { requireHrPermission } from "@/lib/hr-permissions";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const admin = await createAdminClient();

    // GLOBAL SETTING
    if (body.scope === "global") {
      const guard = await requireHrPermission("attendance.shifts", "configure");
      if (!guard.ok || guard.allowedDepartmentIds !== null) {
        return NextResponse.json(
          { error: "Company-wide attendance configuration permission required." },
          { status: 403 }
        );
      }
      const user = { id: guard.context.userId };
      const enabled =
        body.countApprovedLeavesTowardWeeklyMinimum;

      if (typeof enabled !== "boolean") {
        return NextResponse.json(
          { error: "Invalid global attendance setting value." },
          { status: 400 }
        );
      }

      const { error: saveError } = await admin
        .from("attendance_settings")
        .upsert(
          {
            setting_key: "global",
            employee_id: null,
            count_approved_leaves_toward_weekly_minimum: enabled,
            updated_by: user.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "setting_key" }
        );

      if (saveError) throw saveError;

      return NextResponse.json({
        success: true,
        scope: "global",
        settingKey: "global",
        countApprovedLeavesTowardWeeklyMinimum: enabled,
      });
    }

    // EMPLOYEE SETTING
    if (body.scope === "employee") {
      const employeeId = body.employeeId;

      if (
        typeof employeeId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          employeeId
        )
      ) {
        return NextResponse.json(
          { error: "Invalid employee ID." },
          { status: 400 }
        );
      }

      const { data: employee, error: employeeError } = await admin
        .from("employees")
        .select("id, department_id")
        .eq("id", employeeId)
        .maybeSingle();

      if (employeeError) throw employeeError;

      if (!employee) {
        return NextResponse.json(
          { error: "Employee not found." },
          { status: 404 }
        );
      }

      const guard = await requireHrPermission("attendance.shifts", "configure", {
        targetDepartmentId: employee.department_id ?? null,
        targetEmployeeId: employee.id,
      });

      if (!guard.ok) {
        return NextResponse.json(
          { error: guard.error },
          { status: guard.status }
        );
      }

      const user = { id: guard.context.userId };

      const settingKey = `employee:${employeeId}`;

      // RESET EMPLOYEE OVERRIDE: restore global inheritance
      if (body.reset === true) {
        const { error: deleteError } = await admin
          .from("attendance_settings")
          .delete()
          .eq("setting_key", settingKey);

        if (deleteError) throw deleteError;

        return NextResponse.json({
          success: true,
          scope: "employee",
          reset: true,
          settingKey,
          employeeId,
          message: "Employee now uses the global setting.",
        });
      }

      const enabled =
        body.countApprovedLeavesTowardWeeklyMinimum;

      if (typeof enabled !== "boolean") {
        return NextResponse.json(
          { error: "Invalid employee attendance setting value." },
          { status: 400 }
        );
      }

      const { error: saveError } = await admin
        .from("attendance_settings")
        .upsert(
          {
            setting_key: settingKey,
            employee_id: employeeId,
            count_approved_leaves_toward_weekly_minimum: enabled,
            updated_by: user.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "setting_key" }
        );

      if (saveError) throw saveError;

      return NextResponse.json({
        success: true,
        scope: "employee",
        settingKey,
        employeeId,
        countApprovedLeavesTowardWeeklyMinimum: enabled,
      });
    }

    return NextResponse.json(
      { error: "Invalid setting scope." },
      { status: 400 }
    );
  } catch (error) {
    console.error("Attendance settings update failed:", error);

    return NextResponse.json(
      { error: "Unable to update attendance settings." },
      { status: 500 }
    );
  }
}
