import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";
import ApprovalsHub from "@/components/admin/ApprovalsHub";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import type { ResignationRequest, Employee, WfhRequest, LeaveRequest, AttendanceRegularization } from "@/lib/types";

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

  // Only HR and CEO can access the approvals page.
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
          leaveRequests: [] as LeaveRequest[],
          regularizations: [] as AttendanceRegularization[],
        };
      }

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
               CASE
                 WHEN d.id IS NULL THEN NULL
                 ELSE jsonb_build_object('id', d.id, 'name', d.name)
               END
           ) AS employee,
           CASE
             WHEN lt.id IS NULL THEN NULL
             ELSE to_jsonb(lt)
           END AS leave_type
         FROM public.leave_requests lr
         JOIN public.employees e ON e.id = lr.employee_id
         LEFT JOIN public.departments d ON d.id = e.department_id
         LEFT JOIN public.leave_types lt ON lt.id = lr.leave_type_id
         ORDER BY lr.created_at DESC`
      );

      const regularizationResult =
        await client.query<AttendanceRegularization>(
          `
            SELECT
              ar.*,
              to_jsonb(e) AS employee
            FROM public.attendance_regularizations ar
            LEFT JOIN public.employees e
              ON e.id = ar.employee_id
            ORDER BY ar.created_at DESC
          `
        );

      return {
        role,
        leaveRequests: leaveResult.rows,
        regularizations: regularizationResult.rows,
      };
    }
  );

  if (approvalsData.role !== "hr" && approvalsData.role !== "ceo") {
    redirect("/dashboard");
  }

  const leaveRequests = approvalsData.leaveRequests;

  const regularizations = approvalsData.regularizations;
  const profileRequests = await DataStore.getProfileChangeRequests();

  // Load resignation requests.
  const admin = await createAdminClient();

  const { data: resignationRows, error: resignationError } =
    await admin
      .from("resignation_requests")
      .select("*")
      .order("created_at", { ascending: false });

  if (resignationError) {
    console.error(
      "Failed to load resignation requests:",
      resignationError
    );
    throw new Error("Failed to load resignation requests.");
  }

  const rows = resignationRows ?? [];

  const employeeIds = [
    ...new Set(
      rows
        .map((request) => request.employee_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];

  let employees: Employee[] = [];

  if (employeeIds.length > 0) {
    const { data: employeeRows, error: employeeError } =
      await admin
        .from("employees")
        .select(`
          *,
          department:departments (
            id,
            name
          )
        `)
        .in("id", employeeIds);

    if (employeeError) {
      console.error(
        "Failed to load resignation employees:",
        employeeError
      );
      throw new Error(
        "Failed to load resignation employee details."
      );
    }

    employees = (employeeRows ?? []) as Employee[];
  }

  const { data: revertRows, error: revertError } = await admin
    .from("resignation_revert_requests")
    .select("*")
    .order("created_at", { ascending: false });

  if (revertError) {
    console.error("Failed to load resignation reversal requests:", revertError);
    throw new Error("Failed to load resignation reversal requests.");
  }

  const revertRequests = revertRows ?? [];


  // Include the employee's saved notice fields at the top level
  // as well as under request.employee.
  
  const initialResignationRequests = rows.map((request) => {
    const employee = employees.find(
      (item) => item.id === request.employee_id
    );

    return {
      ...request,
      employee,
      notice_period_days:
        employee?.notice_period_days ??
        request.notice_period_days ??
        null,
      planned_last_working_date:
        employee?.planned_last_working_date ??
        request.planned_last_working_date ??
        null,
      revert_requests: revertRequests.filter(
        (revert) => revert.resignation_request_id === request.id
      ),
    };
  }) as ResignationRequest[];

  // Load WFH requests for the Approval Hub.
  const { data: wfhRows, error: wfhError } = await admin
    .from("wfh_requests")
    .select("*")
    .order("created_at", { ascending: false });

  if (wfhError) {
    console.error("Failed to load WFH requests:", wfhError);
    throw new Error("Failed to load WFH requests.");
  }

  const wfhRequests = wfhRows ?? [];

  // Load employees associated with WFH requests.
  const wfhEmployeeIds = [
    ...new Set(
      wfhRequests
        .map((request) => request.employee_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];

  let wfhEmployees: Employee[] = [];

  if (wfhEmployeeIds.length > 0) {
    const { data: employeeRows, error: employeeError } = await admin
      .from("employees")
      .select(`
        *,
        department:departments (
          id,
          name
        )
      `)
      .in("id", wfhEmployeeIds);

    if (employeeError) {
      console.error("Failed to load WFH employees:", employeeError);
      throw new Error("Failed to load WFH employee details.");
    }

    wfhEmployees = (employeeRows ?? []) as Employee[];
  }

  // Load HR/CEO reviewers for WFH history.
  const reviewerIds = [
    ...new Set(
      wfhRequests
        .map((request) => request.reviewed_by)
        .filter((id): id is string => Boolean(id))
    ),
  ];

  let wfhReviewers: Array<{ id: string; full_name: string }> = [];

  if (reviewerIds.length > 0) {
    const { data: reviewerRows, error: reviewerError } = await admin
      .from("profiles")
      .select("id, full_name")
      .in("id", reviewerIds);

    if (reviewerError) {
      console.error("Failed to load WFH reviewers:", reviewerError);
      throw new Error("Failed to load WFH reviewer details.");
    }

    wfhReviewers = (reviewerRows ?? []) as Array<{
      id: string;
      full_name: string;
    }>;
  }

  const initialWfhRequests = wfhRequests.map((request) => ({
    ...request,
    employee: wfhEmployees.find(
      (employee) => employee.id === request.employee_id
    ),
    reviewer:
      wfhReviewers.find(
        (reviewer) => reviewer.id === request.reviewed_by
      ) ?? null,
  })) as WfhRequest[];


  return (
  <ApprovalsHub
    initialProfileRequests={profileRequests}
    initialLeaveRequests={leaveRequests}
    initialRegularizations={regularizations}
    initialResignationRequests={initialResignationRequests}
    initialWfhRequests={initialWfhRequests}
    selectedLeaveId={leaveId ?? null}
    initialLeaveStatus={status ?? "pending"}
  />
  );
}
