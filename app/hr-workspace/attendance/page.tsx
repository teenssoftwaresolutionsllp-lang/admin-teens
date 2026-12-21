import { createAdminClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";
import AttendanceManager from "@/components/admin/AttendanceManager";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import {
  getAllowedDepartmentIds,
  getHrAccessContext,
  hasPermission,
} from "@/lib/hr-permissions";
import type { AttendanceLog } from "@/lib/types";
import type { DailyAttendanceReport } from "@/app/dashboard/attendance/page";

export const dynamic = "force-dynamic";

export default async function HrAttendancePage() {
  const ctx = await getHrAccessContext();
  if (
    !ctx ||
    (!hasPermission(ctx, "attendance.logs", "view") &&
      !hasPermission(ctx, "attendance.regularization", "view"))
  ) {
    return (
      <AccessDeniedCard
        title="Attendance Access Denied"
        message="You do not have active Attendance HR permissions."
      />
    );
  }

  const allowedDepartmentIds = getAllowedDepartmentIds(
    ctx,
    hasPermission(ctx, "attendance.logs", "view")
      ? "attendance.logs"
      : "attendance.regularization",
    "view"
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
  const holidayCalendars = await DataStore.getHolidayCalendars();

  const [logsRes, reportsRes, leavesRes, settingsRes] = await Promise.all([
    admin
      .from("attendance_logs")
      .select("*")
      .order("attendance_date", { ascending: false }),
    admin
      .from("daily_attendance_reports")
      .select("*")
      .order("attendance_date", { ascending: false }),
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
        "id, setting_key, employee_id, count_approved_leaves_toward_weekly_minimum, updated_by, updated_at"
      ),
  ]);

  const logs = ((logsRes.data ?? []) as AttendanceLog[]).filter((log) =>
    scopedEmployeeIds.has(log.employee_id)
  );
  const managerReports = (
    (reportsRes.data ?? []) as DailyAttendanceReport[]
  ).filter((report) => scopedEmployeeIds.has(report.manager_employee_id));
  const approvedLeaves = (leavesRes.data ?? []).filter((leave) =>
    scopedEmployeeIds.has(leave.employee_id)
  );
  const attendanceSettings = settingsRes.data ?? [];
  const globalAttendanceSetting =
    attendanceSettings.find((s) => s.setting_key === "global") ?? null;

  const canManageAttendanceSettings = hasPermission(
    ctx,
    "attendance.shifts",
    "configure"
  );
  const projects = await DataStore.getProjects();

  return (
    <AttendanceManager
      logs={logs}
      employees={scopedEmployees}
      projects={projects}
      approvedLeaves={approvedLeaves}
      attendanceSettings={attendanceSettings}
      globalAttendanceSetting={globalAttendanceSetting}
      holidayCalendars={holidayCalendars}
      canManageAttendanceSettings={canManageAttendanceSettings}
      dailyAttendanceReports={managerReports}
    />
  );
}
