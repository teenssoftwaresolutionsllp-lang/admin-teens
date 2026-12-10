
import { createClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";
import LeaveManager from "@/components/admin/LeaveManager";
import { redirect } from "next/navigation";

export default async function AdminLeavesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const currentYear = new Date().getFullYear();
  const historyStartDate = `${currentYear - 4}-01-01`;
  const historyEndDate = `${currentYear}-12-31`;

  const [leaveTypes, leaveRequests, employees, leaveRestorations] =
    await Promise.all([
      DataStore.getLeaveTypes(),
      DataStore.getLeaveRequests(),
      DataStore.getEmployees(),
      DataStore.getLeaveAttendanceRestorations(
        historyStartDate,
        historyEndDate
      ),
    ]);

  const leaveBalances = (
    await Promise.all(
      employees.map((employee) =>
        DataStore.getLeaveBalances(employee.id)
      )
    )
  ).flat();

  return (
    <LeaveManager
      leaveTypes={leaveTypes}
      leaveRequests={leaveRequests}
      employees={employees}
      leaveBalances={leaveBalances}
      leaveRestorations={leaveRestorations}
    />
  );
}
