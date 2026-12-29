import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import ApprovalsHub from "@/components/admin/ApprovalsHub";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import type {
  ResignationRequest,
  WfhRequest,
  LeaveRequest,
  AttendanceRegularization,
  ProfileChangeRequest,
} from "@/lib/types";

interface ApprovalsPageProps {
  searchParams: Promise<{
    leaveId?: string;
    status?: string;
  }>;
}

export default async function ApprovalsPage({
  searchParams,
}: ApprovalsPageProps) {
  const { leaveId, status } = await searchParams;
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const approvalsData = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query<{ role: string | null }>(
        `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
        [actorId]
      );

      const role = String(profileResult.rows[0]?.role ?? "").toLowerCase();

      if (role !== "hr" && role !== "ceo") {
        return {
          role,
          profileRequests: [] as ProfileChangeRequest[],
          leaveRequests: [] as LeaveRequest[],
          regularizations: [] as AttendanceRegularization[],
          resignationRequests: [] as ResignationRequest[],
          wfhRequests: [] as WfhRequest[],
        };
      }

      const profileResultData = await client.query<{ result: ProfileChangeRequest[] }>(
        `SELECT public.get_profile_change_requests_data() AS result`
      );

      const leaveResult = await client.query<LeaveRequest>(
        `SELECT
           lr.*,
           jsonb_build_object(
             'id', e.id,
             'employee_id', e.employee_id,
             'first_name', e.first_name,
             'last_name', e.last_name,
             'profile_photo_url', e.profile_photo_url,
             'department_id', e.department_id,
             'department',
               CASE WHEN d.id IS NULL THEN NULL
                 ELSE jsonb_build_object('id', d.id, 'name', d.name)
               END
           ) AS employee,
           CASE WHEN lt.id IS NULL THEN NULL ELSE to_jsonb(lt) END AS leave_type
         FROM public.leave_requests lr
         JOIN public.employees e ON e.id = lr.employee_id
         LEFT JOIN public.departments d ON d.id = e.department_id
         LEFT JOIN public.leave_types lt ON lt.id = lr.leave_type_id
         ORDER BY lr.created_at DESC`
      );

      const regularizationResult = await client.query<AttendanceRegularization>(
        `SELECT ar.*, to_jsonb(e) AS employee
         FROM public.attendance_regularizations ar
         LEFT JOIN public.employees e ON e.id = ar.employee_id
         ORDER BY ar.created_at DESC`
      );

      const resignationResult = await client.query<ResignationRequest>(
        `SELECT
           rr.*,
           CASE WHEN e.id IS NULL THEN NULL
             ELSE to_jsonb(e) || jsonb_build_object(
               'department',
               CASE WHEN d.id IS NULL THEN NULL
                 ELSE jsonb_build_object('id', d.id, 'name', d.name)
               END
             )
           END AS employee,
           COALESCE(rv.revert_requests, '[]'::jsonb) AS revert_requests
         FROM public.resignation_requests rr
         LEFT JOIN public.employees e ON e.id = rr.employee_id
         LEFT JOIN public.departments d ON d.id = e.department_id
         LEFT JOIN LATERAL (
           SELECT jsonb_agg(to_jsonb(rvr) ORDER BY rvr.created_at DESC) AS revert_requests
           FROM public.resignation_revert_requests rvr
           WHERE rvr.resignation_request_id = rr.id
         ) rv ON true
         ORDER BY rr.created_at DESC`
      );

      const wfhResult = await client.query<WfhRequest>(
        `SELECT
           wr.*,
           CASE WHEN e.id IS NULL THEN NULL
             ELSE to_jsonb(e) || jsonb_build_object(
               'department',
               CASE WHEN d.id IS NULL THEN NULL
                 ELSE jsonb_build_object('id', d.id, 'name', d.name)
               END
             )
           END AS employee,
           CASE WHEN p.id IS NULL THEN NULL
             ELSE jsonb_build_object('id', p.id, 'full_name', p.full_name)
           END AS reviewer
         FROM public.wfh_requests wr
         LEFT JOIN public.employees e ON e.id = wr.employee_id
         LEFT JOIN public.departments d ON d.id = e.department_id
         LEFT JOIN public.profiles p ON p.id = wr.reviewed_by
         ORDER BY wr.created_at DESC`
      );

      return {
        role,
        profileRequests: profileResultData.rows[0]?.result ?? [],
        leaveRequests: leaveResult.rows,
        regularizations: regularizationResult.rows,
        resignationRequests: resignationResult.rows,
        wfhRequests: wfhResult.rows,
      };
    }
  );

  if (approvalsData.role !== "hr" && approvalsData.role !== "ceo") {
    redirect("/dashboard");
  }

  return (
    <ApprovalsHub
      initialProfileRequests={approvalsData.profileRequests}
      initialLeaveRequests={approvalsData.leaveRequests}
      initialRegularizations={approvalsData.regularizations}
      initialResignationRequests={approvalsData.resignationRequests}
      initialWfhRequests={approvalsData.wfhRequests}
      selectedLeaveId={leaveId ?? null}
      initialLeaveStatus={status ?? "pending"}
    />
  );
}
