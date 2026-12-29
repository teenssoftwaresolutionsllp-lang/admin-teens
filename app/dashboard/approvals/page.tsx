import { createClient, createAdminClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";
import ApprovalsHub from "@/components/admin/ApprovalsHub";
import { redirect } from "next/navigation";
import type { ResignationRequest, Employee , WfhRequest} from "@/lib/types";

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
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  // Only HR and CEO can access the approvals page.
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  const role = String(profile?.role ?? "").toLowerCase();

  if (role !== "hr" && role !== "ceo") {
    redirect("/dashboard");
  }

  // Always load fresh attendance tickets for this page request.
  const admin = await createAdminClient();

  const { data: attendanceTicketRows, error: attendanceTicketError } =
    await admin
      .from("attendance_timesheet_tickets")
      .select("*")
      .eq("ticket_type", "attendance_missing")
      .eq("recipient_type", "hr")
      .order("created_at", { ascending: false });

  if (attendanceTicketError) {
    console.error(
      "Failed to load attendance-timesheet tickets:",
      attendanceTicketError
    );
    throw new Error("Failed to load attendance-timesheet tickets.");
  }

  const attendanceTickets = attendanceTicketRows ?? [];

  const attendanceRelatedEmployeeIds = [
    ...new Set(
      attendanceTickets
        .flatMap((ticket) => [
          ticket.employee_id,
          ticket.manager_id,
        ])
        .filter((id): id is string => Boolean(id))
    ),
  ];

  let attendanceRelatedEmployees: Array<{
    id: string;
    employee_id: string | null;
    first_name: string | null;
    last_name: string | null;
  }> = [];

  if (attendanceRelatedEmployeeIds.length > 0) {
    const { data: relatedEmployees, error: relatedEmployeesError } =
      await admin
        .from("employees")
        .select("id, employee_id, first_name, last_name")
        .in("id", attendanceRelatedEmployeeIds);

    if (relatedEmployeesError) {
      console.error(
        "Failed to load attendance ticket employees:",
        relatedEmployeesError
      );
      throw new Error(
        "Failed to load attendance ticket employee details."
      );
    }

    attendanceRelatedEmployees = relatedEmployees ?? [];
  }

  const attendanceReviewerIds = [
    ...new Set(
      attendanceTickets
        .map((ticket) => ticket.reviewed_by)
        .filter((id): id is string => Boolean(id))
    ),
  ];

  let attendanceReviewers: Array<{
    id: string;
    full_name: string | null;
  }> = [];

  if (attendanceReviewerIds.length > 0) {
    const { data: reviewerRows, error: reviewerError } = await admin
      .from("profiles")
      .select("id, full_name")
      .in("id", attendanceReviewerIds);

    if (reviewerError) {
      console.error(
        "Failed to load attendance ticket reviewers:",
        reviewerError
      );
      throw new Error(
        "Failed to load attendance ticket reviewer details."
      );
    }

    attendanceReviewers = reviewerRows ?? [];
  }

  const initialAttendanceTickets = attendanceTickets.map((ticket) => ({
    ...ticket,
    employee:
      attendanceRelatedEmployees.find(
        (employee) => employee.id === ticket.employee_id
      ) ?? null,
    manager:
      attendanceRelatedEmployees.find(
        (employee) => employee.id === ticket.manager_id
      ) ?? null,
    reviewer:
      attendanceReviewers.find(
        (reviewer) => reviewer.id === ticket.reviewed_by
      ) ?? null,
  }));


  const [
    profileRequests,
    leaveRequests,
    regularizations,
  ] = await Promise.all([
    DataStore.getProfileChangeRequests(),
    DataStore.getLeaveRequests(),
    DataStore.getAttendanceRegularizations(),
  ]);

  // Load resignation requests.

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


  const { data: allEmpsForLeaves } = await admin
    .from("employees")
    .select("*");

  const empById = new Map((allEmpsForLeaves || []).map((e) => [e.id, e]));
  const empByUserId = new Map(
    (allEmpsForLeaves || []).filter((e) => e.user_id).map((e) => [e.user_id, e])
  );
  const benchMgr = (allEmpsForLeaves || []).find((e) => e.is_bench_manager === true);

  const { data: activeAllocs } = await admin
    .from("allocation_history")
    .select("employee_id, project_name")
    .eq("status", "Active");
  const projectByEmp = new Map(
    (activeAllocs || []).map((a) => [a.employee_id, a.project_name])
  );

  const { data: projectMembers } = await admin
    .from("project_members")
    .select("employee_id, projects(name)");
  for (const pm of projectMembers || []) {
    const proj = Array.isArray(pm.projects) ? pm.projects[0] : pm.projects;
    if (pm.employee_id && proj?.name && !projectByEmp.has(pm.employee_id)) {
      projectByEmp.set(pm.employee_id, proj.name);
    }
  }

  const { data: allProjects } = await admin
    .from("projects")
    .select("id, name");
  const projectNameById = new Map(
    (allProjects || []).map((p) => [p.id, p.name])
  );
  for (const emp of allEmpsForLeaves || []) {
    if (emp.project_id && projectNameById.has(emp.project_id) && !projectByEmp.has(emp.id)) {
      projectByEmp.set(emp.id, projectNameById.get(emp.project_id)!);
    }
  }

  const enrichedLeaveRequests = leaveRequests.map((r) => {
    const reviewerId = (
      r as typeof r & { manager_reviewed_by?: string | null }
    ).manager_reviewed_by;
    const reviewer = reviewerId
      ? empByUserId.get(reviewerId) || empById.get(reviewerId)
      : null;
    const emp = empById.get(r.employee_id);
    const fallbackMgr = emp?.reporting_manager_id
      ? empById.get(emp.reporting_manager_id)
      : benchMgr;
    const mgr = reviewer || fallbackMgr;
    const managerName = mgr
      ? `${mgr.first_name ?? ""} ${mgr.last_name ?? ""}`.trim()
      : "—";
    const managerType = mgr?.is_bench_manager ? "Bench Manager" : "Reporting Manager";

    return {
      ...r,
      manager_name: managerName,
      manager_type: mgr ? managerType : null,
      project_name: projectByEmp.get(r.employee_id) || "Bench",
    };
  });

  return (
    <ApprovalsHub
      initialProfileRequests={profileRequests}
      initialLeaveRequests={enrichedLeaveRequests}
      initialRegularizations={regularizations}
      initialAttendanceTickets={initialAttendanceTickets}
      initialResignationRequests={initialResignationRequests}
      initialWfhRequests={initialWfhRequests}
      selectedLeaveId={leaveId ?? null}
      initialLeaveStatus={status ?? "pending"}
    />
  );
}
