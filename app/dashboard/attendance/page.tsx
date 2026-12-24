import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { loadAttendancePageData } from "@/lib/attendance-page-data";
import AttendanceManager from "@/components/admin/AttendanceManager";

export const dynamic = "force-dynamic";

export default async function AdminAttendancePage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const result = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query<{ role: string | null }>(
        `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
        [actorId]
      );
      const role = String(profileResult.rows[0]?.role || "").toLowerCase();
      if (!role) return { authorized: false as const };

      const data = await loadAttendancePageData(client);
      return {
        authorized: true as const,
        canManageAttendanceSettings: role === "hr" || role === "ceo",
        ...data,
      };
    }
  );

  if (!result.authorized) redirect("/dashboard");

  return (
    <AttendanceManager
      logs={result.logs}
      employees={result.employees}
      projects={result.projects}
      approvedLeaves={result.approvedLeaves}
      attendanceSettings={result.attendanceSettings}
      globalAttendanceSetting={result.globalAttendanceSetting}
      holidayCalendars={result.holidayCalendars}
      canManageAttendanceSettings={result.canManageAttendanceSettings}
    />
  );
}
