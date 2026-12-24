import AttendanceTimesheet from "@/components/manager/AttendanceTimesheet";

export const dynamic = "force-dynamic";

export default function BenchAttendanceTimesheetPage() {
  return <AttendanceTimesheet apiBase="/api/bench-manager" />;
}
