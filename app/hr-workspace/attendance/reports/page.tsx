import { createAdminClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";
import AttendanceReports from "@/components/admin/AttendanceReports";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import {
  getAllowedDepartmentIds,
  getHrAccessContext,
  hasPermission,
} from "@/lib/hr-permissions";
import type { AttendanceLog } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HrAttendanceReportsPage() {
  const ctx = await getHrAccessContext();
  const canView =
    hasPermission(ctx, "attendance.reports", "view") ||
    hasPermission(ctx, "attendance.reports", "export");

  if (!ctx || !canView) {
    return (
      <AccessDeniedCard
        title="Attendance Reports Access Denied"
        message="You do not have active Attendance HR permissions to view reports."
      />
    );
  }

  const allowedDepartmentIds = getAllowedDepartmentIds(
    ctx,
    hasPermission(ctx, "attendance.reports", "view")
      ? "attendance.reports"
      : "attendance.reports",
    hasPermission(ctx, "attendance.reports", "view") ? "view" : "export"
  );

  const allEmployees = await DataStore.getEmployees();
  const scopedEmployees =
    allowedDepartmentIds === null
      ? allEmployees
      : allEmployees.filter(
          (emp) =>
            emp.department_id && allowedDepartmentIds.includes(emp.department_id)
        );
  const scopedEmployeeIds = new Set(scopedEmployees.map((e) => e.id));

  const admin = await createAdminClient();
  const [logsRes, reportsRes, leavesRes, settingsRes, projects, holidayCalendars] =
    await Promise.all([
      admin
        .from("attendance_logs")
        .select("*")
        .order("attendance_date", { ascending: false }),
      admin
        .from("daily_attendance_reports")
        .select("id, attendance_date, employee_details, status, submitted_at")
        .eq("status", "submitted")
        .order("submitted_at", { ascending: false }),
      admin
        .from("leave_requests")
        .select(`
          id,
          employee_id,
          start_date,
          end_date,
          total_days,
          is_half_day,
          leave_duration,
          leave_type:leave_types (
            id,
            name,
            code
          )
        `)
        .eq("status", "approved"),
      admin
        .from("attendance_settings")
        .select(
          "setting_key, employee_id, count_approved_leaves_toward_weekly_minimum, updated_by, updated_at"
        ),
      DataStore.getProjects(),
      DataStore.getHolidayCalendars(),
    ]);

  const logs = ((logsRes.data ?? []) as AttendanceLog[]).filter((l) =>
    scopedEmployeeIds.has(l.employee_id)
  );
  const approvedLeaves = (leavesRes.data ?? []).filter((l) =>
    scopedEmployeeIds.has(l.employee_id)
  );
  const attendanceSettings = settingsRes.data ?? [];
  const globalAttendanceSetting =
    attendanceSettings.find((s) => s.setting_key === "global") ?? null;

  const dailyAttendanceReports = (reportsRes.data ?? []).map((rep) => ({
    ...rep,
    employee_details: Array.isArray(rep.employee_details)
      ? rep.employee_details.filter(
          (item: { employeeUuid?: string }) =>
            !item?.employeeUuid || scopedEmployeeIds.has(item.employeeUuid)
        )
      : [],
  }));

  return (
    <AttendanceReports
      logs={logs}
      employees={scopedEmployees}
      projects={projects}
      approvedLeaves={approvedLeaves}
      attendanceSettings={attendanceSettings}
      globalAttendanceSetting={globalAttendanceSetting}
      holidayCalendars={holidayCalendars}
      dailyAttendanceReports={dailyAttendanceReports}
    />
  );
}
