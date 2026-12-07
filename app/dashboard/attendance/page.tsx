
import { createClient, createAdminClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";
import AttendanceManager from "@/components/admin/AttendanceManager";
import { redirect } from "next/navigation";
import type { AttendanceLog } from "@/lib/types";

export type DailyAttendanceReport = {
  id: string;
  manager_employee_id: string;
  manager_user_id: string;
  attendance_date: string;
  total_employees: number;
  present_count: number;
  absent_count: number;
  wfh_count: number;
  leave_count: number;
  employee_details: {
    employeeUuid: string;
    employeeId: string;
    employee: string;
    date: string;
    checkIn: string;
    checkOut: string;
    hours: number;
    workMode: string;
    status: "Present" | "Absent" | "WFH" | "On Leave";
    remarks: string;
  }[];
  status: string;
  submitted_at: string;
};

export default async function AdminAttendancePage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const admin = await createAdminClient();
  const holidayCalendars = await DataStore.getHolidayCalendars();

  // 1. Fetch system attendance.
  const { data: attendanceLogs, error: attendanceError } = await admin
    .from("attendance_logs")
    .select("*")
    .order("attendance_date", { ascending: false });

  if (attendanceError) {
    console.error("Attendance records loading failed:", attendanceError);
    throw new Error("Unable to load attendance records.");
  }

  const logs = (attendanceLogs ?? []) as AttendanceLog[];

  // 2. Fetch submitted reporting manager attendance reports.
  const { data: dailyAttendanceReports, error: reportsError } = await admin
    .from("daily_attendance_reports")
    .select(`
      id,
      manager_employee_id,
      manager_user_id,
      attendance_date,
      total_employees,
      present_count,
      absent_count,
      wfh_count,
      leave_count,
      employee_details,
      status,
      submitted_at
    `)
    .eq("status", "submitted")
    .order("attendance_date", { ascending: false });

  if (reportsError) {
    console.error(
      "Reporting manager attendance reports loading failed:",
      reportsError
    );
    throw new Error("Unable to load reporting manager attendance reports.");
  }

  const managerReports =
    (dailyAttendanceReports ?? []) as DailyAttendanceReport[];

  // 3. Fetch approved leaves with their leave type codes.
  const { data: approvedLeaves, error: leaveError } = await admin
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
    .eq("status", "approved");

  if (leaveError) {
    console.error("Approved leave loading failed:", leaveError);
    throw new Error("Unable to load approved leave records.");
  }

  // 4. Fetch individual employee attendance settings.
  const { data: attendanceSettings, error: settingsError } = await admin
    .from("attendance_settings")
    .select(`
      setting_key,
      employee_id,
      count_approved_leaves_toward_weekly_minimum,
      updated_by,
      updated_at
    `);

  if (settingsError) {
    console.error("Attendance settings loading failed:", settingsError);
    throw new Error("Unable to load attendance settings.");
  }

  const globalAttendanceSetting =
    (attendanceSettings ?? []).find(
      (setting) => setting.setting_key === "global"
    ) ?? null;

  // 5. Fetch logged-in user's role.
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    console.error("Profile role loading failed:", profileError);
    throw new Error("Unable to load user permissions.");
  }

  const canManageAttendanceSettings =
    profile?.role === "hr" || profile?.role === "ceo";

  // 6. Fetch employees and projects.
  const employees = await DataStore.getEmployees();
  const projects = await DataStore.getProjects();

  return (
    <AttendanceManager
      logs={logs}
      employees={employees}
      projects={projects}
      approvedLeaves={approvedLeaves ?? []}
      attendanceSettings={attendanceSettings ?? []}
      globalAttendanceSetting={globalAttendanceSetting}
      holidayCalendars={holidayCalendars}
      canManageAttendanceSettings={canManageAttendanceSettings}
      dailyAttendanceReports={managerReports}
    />
  );
}
