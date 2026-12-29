import AttendanceManager from "@/components/admin/AttendanceManager";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import { withHrWorkspacePageData, hasHrPagePermission, getHrPageDepartmentScope } from "../../../lib/hr-workspace-page-access";

export const dynamic = "force-dynamic";

export default async function HrAttendancePage() {
  const data = await withHrWorkspacePageData(async (client, ctx) => {
    const module = hasHrPagePermission(ctx, "attendance.logs", "view")
      ? "attendance.logs"
      : "attendance.regularization";
    if (!hasHrPagePermission(ctx, module, "view")) return null;
    const scope = getHrPageDepartmentScope(ctx, module, "view");

    const [employees, logs, reports, leaves, settings, projects] = await Promise.all([
      client.query(
        `SELECT e.*, d.name AS department_name, to_jsonb(d) AS department
           FROM public.employees e LEFT JOIN public.departments d ON d.id = e.department_id
          WHERE ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
          ORDER BY e.first_name, e.last_name`,
        [scope]
      ),
      client.query(
        `SELECT l.* FROM public.attendance_logs l
           JOIN public.employees e ON e.id = l.employee_id
          WHERE ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
          ORDER BY l.attendance_date DESC`,
        [scope]
      ),
      client.query(
        `SELECT r.* FROM public.daily_attendance_reports r
           JOIN public.employees e ON e.id = r.manager_employee_id
          WHERE ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
          ORDER BY r.attendance_date DESC`,
        [scope]
      ),
      client.query(
        `SELECT lr.*, jsonb_build_object('id', lt.id, 'name', lt.name, 'code', lt.code) AS leave_type
           FROM public.leave_requests lr
           JOIN public.employees e ON e.id = lr.employee_id
           LEFT JOIN public.leave_types lt ON lt.id = lr.leave_type_id
          WHERE lr.status = 'approved'
            AND ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))`,
        [scope]
      ),
      client.query(
        `SELECT s.* FROM public.attendance_settings s
          WHERE s.setting_key = 'global'
             OR s.employee_id IN (
               SELECT e.id FROM public.employees e
                WHERE ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
             )`,
        [scope]
      ),
      client.query(
        `SELECT p.* FROM public.projects p
          WHERE p.id IN (
            SELECT e.project_id FROM public.employees e
             WHERE e.project_id IS NOT NULL
               AND ($1::uuid[] IS NULL OR e.department_id = ANY($1::uuid[]))
          )
          ORDER BY p.name`,
        [scope]
      ),
    ]);
    const settingsRows = settings.rows;
    return {
      employees: employees.rows,
      logs: logs.rows,
      reports: reports.rows,
      leaves: leaves.rows,
      settings: settingsRows,
      globalSetting: settingsRows.find((s) => s.setting_key === "global") ?? null,
      projects: projects.rows,
      canManage: hasHrPagePermission(ctx, "attendance.shifts", "configure"),
    };
  });

  if (!data) return <AccessDeniedCard title="Attendance Access Denied" message="You do not have active Attendance HR permissions." />;

  return (
    <AttendanceManager
      logs={data.logs as never[]}
      employees={data.employees as never[]}
      projects={data.projects as never[]}
      approvedLeaves={data.leaves as never[]}
      attendanceSettings={data.settings as never[]}
      globalAttendanceSetting={data.globalSetting as never}
      holidayCalendars={[]}
      canManageAttendanceSettings={data.canManage}
    />
  );
}
