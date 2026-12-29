import AttendanceReports from "@/components/admin/AttendanceReports";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import { withHrWorkspacePageData, hasHrPagePermission, getHrPageDepartmentScope } from "../../../../lib/hr-workspace-page-access";

export const dynamic = "force-dynamic";

export default async function HrAttendanceReportsPage() {
  const data = await withHrWorkspacePageData(async (client, ctx) => {
    const action = hasHrPagePermission(ctx, "attendance.reports", "view") ? "view" : "export";
    if (!hasHrPagePermission(ctx, "attendance.reports", action)) return null;
    const scope = getHrPageDepartmentScope(ctx, "attendance.reports", action);

    const [employees, logs, leaves, settings, projects] = await Promise.all([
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
    return {
      employees: employees.rows,
      logs: logs.rows,
      leaves: leaves.rows,
      settings: settings.rows,
      globalSetting: settings.rows.find((s) => s.setting_key === "global") ?? null,
      projects: projects.rows,
    };
  });

  if (!data) return <AccessDeniedCard title="Attendance Reports Access Denied" message="You do not have permission to view attendance reports." />;

  return (
    <AttendanceReports
      logs={data.logs as never[]}
      employees={data.employees as never[]}
      projects={data.projects as never[]}
      approvedLeaves={data.leaves as never[]}
      attendanceSettings={data.settings as never[]}
      globalAttendanceSetting={data.globalSetting as never}
      holidayCalendars={[]}
    />
  );
}
