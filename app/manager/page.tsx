
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

import { redirect } from "next/navigation";
import Link from "next/link";
import Image from "next/image";

import ManagerLeaveActions from "@/components/manager/ApprovalManagerLeave";
import TeamWFHRequests from "@/components/manager/TeamWFHRequest";
import AddEmployeeButton from "@/components/manager/AddEmployeeButton";

import {
  FolderKanban,
  Users,
  Plane,
  UserCheck,
  CalendarCheck,
  BriefcaseBusiness,
  House,
  ShieldCheck,
} from "lucide-react";

function getInitials(
  firstName?: string | null,
  lastName?: string | null
) {
  return (
    `${firstName?.[0] || ""}${lastName?.[0] || ""}`.toUpperCase() ||
    "U"
  );
}

function formatDate(value?: string | null) {
  if (!value) return "—";

  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString(
    "en-IN",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }
  );
}

function formatTime(value?: string | null) {
  if (!value) return "—";

  return new Date(value).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

function normalizeStatus(status?: string | null) {
  return String(status || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function statusStyle(status?: string | null) {
  const value = normalizeStatus(status);

  if (
    value.includes("approved") ||
    value.includes("present") ||
    value.includes("active")
  ) {
    return "bg-emerald-50 text-emerald-700";
  }

  if (
    value.includes("pending") ||
    value.includes("requested") ||
    value.includes("late")
  ) {
    return "bg-amber-50 text-amber-700";
  }

  if (
    value.includes("rejected") ||
    value.includes("absent") ||
    value.includes("cancelled")
  ) {
    return "bg-red-50 text-red-700";
  }

  return "bg-slate-100 text-slate-600";
}

function EmployeeAvatar({
  photoUrl,
  firstName,
  lastName,
  size = 32,
}: {
  photoUrl?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  size?: number;
}) {
  if (photoUrl) {
    return (
      <Image
        src={photoUrl}
        alt={`${firstName || ""} ${lastName || ""}`.trim() || "Employee"}
        width={size}
        height={size}
        unoptimized
        className="shrink-0 rounded-full object-cover"
        style={{
          width: size,
          height: size,
        }}
      />
    );
  }

  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full bg-purple-100 font-bold text-purple-700"
      style={{
        width: size,
        height: size,
        fontSize: size <= 32 ? 10 : 13,
      }}
    >
      {getInitials(firstName, lastName)}
    </div>
  );
}

export default async function ManagerPage() {
  // AUTHENTICATION
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // PROFILE
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    redirect("/portal");
  }

  const role = String(profile.role || "").toLowerCase();

  if (role !== "employee") {
    redirect(
      role === "hr" || role === "ceo" ? "/dashboard" : "/portal"
    );
  }

  // ADMIN CLIENT
  const admin = await createAdminClient();

  // MANAGER DETAILS
  const { data: employee, error: employeeError } = await admin
    .from("employees")
    .select(
      "id, user_id, first_name, last_name, is_reporting_manager, profile_photo_url"
    )
    .eq("user_id", user.id)
    .maybeSingle();

  if (
    employeeError ||
    !employee ||
    employee.is_reporting_manager !== true
  ) {
    console.error("Manager employee error:", employeeError?.message);
    redirect("/portal");
  }

  // INDIA TODAY
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  // DIRECT TEAM ONLY
  const { data: teamMembersData, error: teamError } = await admin
    .from("employees")
    .select(
      "id, first_name, last_name, email, designation, status, project_id, profile_photo_url, planned_last_working_date, exit_date"
    )
    .eq("reporting_manager_id", employee.id)
    .order("first_name", { ascending: true });

  if (teamError) {
    console.error("Manager team fetch error:", teamError.message);
  }

  // FILTER EMPLOYEES
  const teamMembers = (teamMembersData || []).filter((member) => {
    const status = normalizeStatus(member.status);

    if (
      ["terminated", "inactive", "laid_off"].includes(status)
    ) {
      return false;
    }

    const lastWorkingDate =
      member.planned_last_working_date || member.exit_date;

    if (
      lastWorkingDate &&
      today > String(lastWorkingDate).slice(0, 10)
    ) {
      return false;
    }

    return true;
  });

  const teamIds = teamMembers.map((member) => member.id);

  // EMPLOYEE NAME
  function getEmployeeName(employeeId: string) {
    const member = teamMembers.find(
      (item) => item.id === employeeId
    );

    if (!member) return "Employee";

    return [member.first_name, member.last_name]
      .filter(Boolean)
      .join(" ");
  }

  // PROJECT IDS
  const projectIds = Array.from(
    new Set(
      teamMembers
        .map((member) => member.project_id)
        .filter(
          (projectId): projectId is string =>
            typeof projectId === "string" && projectId.length > 0
        )
    )
  );

  // PROJECTS
  const { data: projectsData, error: projectsError } =
    projectIds.length > 0
      ? await admin
          .from("projects")
          .select(
            "id, name, timezone, shift_start_time, shift_end_time"
          )
          .in("id", projectIds)
          .order("name", { ascending: true })
      : { data: [], error: null };

  if (projectsError) {
    console.error("Manager projects error:", projectsError.message);
  }

  const projects = projectsData || [];

  // TODAY'S ATTENDANCE
  const { data: attendanceData, error: attendanceError } =
    teamIds.length > 0
      ? await admin
          .from("attendance_logs")
          .select(
            "id, employee_id, attendance_date, check_in_time, check_out_time, total_hours, status, is_late, work_mode"
          )
          .in("employee_id", teamIds)
          .eq("attendance_date", today)
      : { data: [], error: null };

  if (attendanceError) {
    console.error(
      "Manager attendance fetch error:",
      attendanceError.message
    );
  }

  const attendance = attendanceData || [];

  // PRESENT COUNT
  const presentCount = attendance.filter((item) => {
    const status = normalizeStatus(item.status);

    return (
      status.includes("present") ||
      status.includes("late") ||
      Boolean(item.check_in_time)
    );
  }).length;

  // LATE COUNT
  const lateCount = attendance.filter(
    (item) => item.is_late === true
  ).length;

  // APPROVED WFH
  const {
    data: approvedWfhData,
    error: approvedWfhError,
  } = teamIds.length > 0
    ? await admin
        .from("wfh_requests")
        .select("employee_id")
        .in("employee_id", teamIds)
        .eq("request_date", today)
        .eq("status", "approved")
    : { data: [], error: null };

  if (approvedWfhError) {
    console.error(
      "Approved WFH fetch error:",
      approvedWfhError.message
    );
  }

  const approvedWfhEmployeeIds = new Set(
    (approvedWfhData || []).map((item) => item.employee_id)
  );

  // WFH COUNT
  const wfhCount = approvedWfhEmployeeIds.size;

  // WFO COUNT
  const wfoCount = attendance.filter((item) => {
    const status = normalizeStatus(item.status);

    const isPresent =
      status.includes("present") ||
      status.includes("late") ||
      Boolean(item.check_in_time);

    return (
      isPresent &&
      !approvedWfhEmployeeIds.has(item.employee_id)
    );
  }).length;

  // ATTENDANCE DISPLAY ROWS
  const attendanceDisplayRows = teamMembers
    .filter(
      (member) =>
        attendance.some(
          (record) => record.employee_id === member.id
        ) || approvedWfhEmployeeIds.has(member.id)
    )
    .map((member) => ({
      member,
      record: attendance.find(
        (item) => item.employee_id === member.id
      ),
      isApprovedWfh: approvedWfhEmployeeIds.has(member.id),
    }));

  // LEAVE REQUESTS
  const {
    data: leaveRequestsData,
    error: leaveRequestsError,
  } = teamIds.length > 0
    ? await admin
        .from("leave_requests")
        .select(
          "id, employee_id, start_date, end_date, total_days, reason, status, created_at"
        )
        .in("employee_id", teamIds)
        .order("created_at", { ascending: false })
        .limit(20)
    : { data: [], error: null };

  if (leaveRequestsError) {
    console.error(
      "Manager leave requests error:",
      leaveRequestsError.message
    );
  }

  const leaveRequests = (leaveRequestsData || []).filter(
    (leave) =>
      normalizeStatus(leave.status) === "pending_manager"
  );

  const pendingLeaves = leaveRequests;

  // WFH REQUESTS
  const {
    data: wfhRequestsData,
    error: wfhRequestsError,
  } = teamIds.length > 0
    ? await admin
        .from("wfh_requests")
        .select(
          "id, employee_id, request_date, reason, status, rejection_reason, created_at"
        )
        .in("employee_id", teamIds)
        .order("created_at", { ascending: false })
        .limit(20)
    : { data: [], error: null };

  if (wfhRequestsError) {
    console.error(
      "Manager WFH requests error:",
      wfhRequestsError.message
    );
  }

  const wfhRequests = wfhRequestsData || [];

  const pendingWFHRequests = wfhRequests
    .filter(
      (request) =>
        normalizeStatus(request.status) === "pending_manager"
    )
    .map((request) => ({
      ...request,
      employeeName: getEmployeeName(request.employee_id),
    }));

  // DASHBOARD STATISTICS
  const stats = [
    {
      title: "Team Members",
      value: teamMembers.length,
      subtitle: "Employees reporting to you",
      icon: Users,
      iconColor: "text-sky-600",
      iconBg: "bg-sky-50",
    },
    {
      title: "Projects",
      value: projects.length,
      subtitle: "Projects assigned to your team",
      icon: BriefcaseBusiness,
      iconColor: "text-purple-600",
      iconBg: "bg-purple-50",
    },
    {
      title: "Present Today",
      value: presentCount,
      subtitle: "Team attendance records",
      icon: UserCheck,
      iconColor: "text-emerald-600",
      iconBg: "bg-emerald-50",
    },
    {
      title: "Pending Leaves",
      value: pendingLeaves.length,
      subtitle: "Waiting for your approval",
      icon: Plane,
      iconColor: "text-orange-600",
      iconBg: "bg-orange-50",
    },
  ];

  return (
    <div className="min-h-full w-full min-w-0 overflow-x-hidden bg-[#f5f6f8] text-slate-900">
      <section className="w-full min-w-0 p-2.5 pb-5 sm:p-4 lg:p-6">

        {/* DASHBOARD HEADING */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-bold tracking-tight sm:text-lg">
              Overview
            </h1>

            <p className="mt-1 text-[10px] text-slate-500 sm:text-xs">
              Welcome back, {employee.first_name || "Manager"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/manager/projects"
              className="flex items-center gap-1.5 rounded-lg bg-purple-700 px-2.5 py-2 text-[10px] font-medium text-white shadow-sm transition hover:bg-purple-800 sm:px-3 sm:text-xs"
            >
              <FolderKanban className="h-3.5 w-3.5" />
              Projects
            </Link>

            {/* ADD EMPLOYEE POPUP */}
            <AddEmployeeButton />
          </div>
        </div>

        {/* STATISTICS */}
        <div className="mb-5 grid grid-cols-4 gap-1.5 sm:gap-3">
          {stats.map((stat) => {
            const Icon = stat.icon;

            return (
              <div
                key={stat.title}
                className="min-w-0 rounded-lg border border-slate-200 bg-white p-1.5 shadow-sm sm:rounded-xl sm:p-3"
              >
                <div className="flex min-w-0 flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2">
                  <div
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full sm:h-8 sm:w-8 ${stat.iconBg} ${stat.iconColor}`}
                  >
                    <Icon className="h-3 w-3 sm:h-4 sm:w-4" />
                  </div>

                  <div className="min-w-0">
                    <p className="break-words text-[8px] font-medium leading-tight text-slate-500 sm:text-[11px]">
                      {stat.title}
                    </p>

                    <p className="mt-1 text-base font-bold leading-tight sm:text-xl">
                      {stat.value}
                    </p>

                    <p className="mt-1 hidden text-[9px] leading-tight text-slate-400 lg:block">
                      {stat.subtitle}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* PROJECTS AND ATTENDANCE */}
        <div className="mb-5 grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-5">

          {/* PROJECT OVERVIEW */}
          <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:col-span-3 sm:p-4">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="text-[11px] font-bold sm:text-xs">
                Project Overview
              </h2>

              <Link
                href="/manager/projects"
                className="shrink-0 text-[9px] font-medium text-purple-700 hover:underline sm:text-[10px]"
              >
                View All
              </Link>
            </div>

            {projects.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center">
                <FolderKanban className="mx-auto mb-2 h-7 w-7 text-slate-300" />

                <p className="text-xs font-medium text-slate-600">
                  No projects found
                </p>

                <p className="mt-1 text-[10px] text-slate-400">
                  Projects assigned to your team will appear here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:gap-3">
                {projects.slice(0, 4).map((project) => (
                  <div
                    key={project.id}
                    className="min-w-0 rounded-lg border border-slate-100 p-2.5 transition hover:border-purple-200 hover:shadow-sm sm:p-4"
                  >
                    <div className="mb-2">
                      <span className="inline-block rounded-full bg-purple-50 px-2 py-1 text-[8px] font-bold text-purple-700 sm:text-[9px]">
                        Team Project
                      </span>
                    </div>

                    <h3 className="break-words text-[10px] font-bold text-slate-900 sm:text-xs">
                      {project.name}
                    </h3>

                    <p className="mt-2 text-[8px] font-semibold text-slate-500 sm:text-[10px]">
                      Project configuration
                    </p>

                    <div className="mt-3 space-y-2 border-t border-slate-100 pt-2">
                      <div className="flex items-center justify-between gap-1 text-[8px] sm:text-[9px]">
                        <span className="text-slate-600">
                          Team members
                        </span>

                        <span className="font-bold text-slate-900">
                          {
                            teamMembers.filter(
                              (member) =>
                                member.project_id === project.id
                            ).length
                          }
                        </span>
                      </div>

                      {project.timezone && (
                        <div className="flex flex-col gap-0.5 text-[8px] sm:flex-row sm:items-center sm:justify-between sm:text-[9px]">
                          <span className="text-slate-600">
                            Timezone
                          </span>

                          <span className="break-all font-bold text-slate-900">
                            {project.timezone}
                          </span>
                        </div>
                      )}

                      {project.shift_start_time &&
                        project.shift_end_time && (
                          <div className="flex flex-col gap-0.5 text-[8px] sm:flex-row sm:items-center sm:justify-between sm:text-[9px]">
                            <span className="text-slate-600">
                              Shift
                            </span>

                            <span className="break-words font-bold text-slate-900">
                              {project.shift_start_time} -{" "}
                              {project.shift_end_time}
                            </span>
                          </div>
                        )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* TODAY'S ATTENDANCE */}
          <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:col-span-2 sm:p-4">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="text-[11px] font-bold sm:text-xs">
                Today&apos;s Attendance
              </h2>

              <span className="shrink-0 text-[9px] text-slate-400">
                {formatDate(today)}
              </span>
            </div>

            <div className="mb-3 grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-emerald-50 p-2.5">
                <p className="text-[9px] text-emerald-700">
                  Present
                </p>

                <p className="mt-1 text-lg font-bold text-emerald-700 sm:text-xl">
                  {presentCount}
                </p>
              </div>

              <div className="rounded-lg bg-amber-50 p-2.5">
                <p className="text-[9px] text-amber-700">
                  Late Arrivals
                </p>

                <p className="mt-1 text-lg font-bold text-amber-700 sm:text-xl">
                  {lateCount}
                </p>
              </div>

              <div className="rounded-lg bg-purple-50 p-2.5">
                <p className="text-[9px] text-purple-700">
                  WFH
                </p>

                <p className="mt-1 text-lg font-bold text-purple-700 sm:text-xl">
                  {wfhCount}
                </p>
              </div>

              <div className="rounded-lg bg-blue-50 p-2.5">
                <p className="text-[9px] text-blue-700">
                  WFO
                </p>

                <p className="mt-1 text-lg font-bold text-blue-700 sm:text-xl">
                  {wfoCount}
                </p>
              </div>
            </div>

            {attendanceDisplayRows.length === 0 ? (
              <div className="py-7 text-center">
                <CalendarCheck className="mx-auto mb-2 h-7 w-7 text-slate-300" />

                <p className="text-[10px] text-slate-500 sm:text-xs">
                  No attendance records found for today.
                </p>
              </div>
            ) : (
              <div className="max-h-[260px] space-y-3 overflow-y-auto">
                {attendanceDisplayRows.slice(0, 8).map(
                  ({ member, record, isApprovedWfh }) => {
                    const workMode = isApprovedWfh
                      ? "WFH"
                      : record?.work_mode || "WFO";

                    return (
                      <div
                        key={member.id}
                        className="flex min-w-0 items-center justify-between gap-2 border-b border-slate-100 pb-3 last:border-0"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <EmployeeAvatar
                            photoUrl={member.profile_photo_url}
                            firstName={member.first_name}
                            lastName={member.last_name}
                            size={30}
                          />

                          <div className="min-w-0">
                            <p className="truncate text-[10px] font-semibold sm:text-[11px]">
                              {getEmployeeName(member.id)}
                            </p>

                            <p className="text-[9px] text-slate-400">
                              In: {formatTime(record?.check_in_time)}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <span
                            className={`rounded-full px-2 py-1 text-[8px] font-semibold sm:text-[9px] ${
                              isApprovedWfh
                                ? "bg-purple-50 text-purple-700"
                                : statusStyle(
                                    record?.is_late
                                      ? "late"
                                      : record?.status
                                  )
                            }`}
                          >
                            {isApprovedWfh
                              ? "WFH"
                              : record?.is_late
                                ? "Late"
                                : record?.status || "Present"}
                          </span>

                          <p className="mt-1 text-[9px] text-slate-400">
                            {workMode}
                          </p>
                        </div>
                      </div>
                    );
                  }
                )}
              </div>
            )}
          </div>
        </div>

        {/* LEAVE REQUESTS AND TEAM MEMBERS */}
        <div className="mb-5 grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-5">

          {/* TEAM LEAVE REQUESTS */}
          <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:col-span-3 sm:p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[11px] font-bold sm:text-xs">
                  Team Leave Requests
                </h2>

                <p className="mt-1 text-[9px] text-slate-400">
                  Review leave requests submitted by your team
                </p>
              </div>

              <span className="rounded-full bg-orange-50 px-2 py-1 text-[8px] font-semibold text-orange-700 sm:text-[9px]">
                {pendingLeaves.length} Awaiting Review
              </span>
            </div>

            {leaveRequests.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center">
                <Plane className="mx-auto mb-2 h-7 w-7 text-slate-300" />

                <p className="text-xs font-medium text-slate-600">
                  No leave requests
                </p>

                <p className="mt-1 text-[10px] text-slate-400">
                  Your team&apos;s leave requests will appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {leaveRequests.map((leave) => {
                  const isManagerPending =
                    normalizeStatus(leave.status) === "pending_manager";

                  return (
                    <div
                      key={leave.id}
                      className="min-w-0 rounded-lg border border-slate-100 p-2.5 sm:p-3"
                    >
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-orange-50 text-orange-600">
                            <Plane className="h-3.5 w-3.5" />
                          </div>

                          <div className="min-w-0">
                            <p className="truncate text-[10px] font-bold sm:text-xs">
                              {getEmployeeName(leave.employee_id)}
                            </p>

                            <p className="mt-1 text-[9px] text-slate-500">
                              {formatDate(leave.start_date)} -{" "}
                              {formatDate(leave.end_date)}
                            </p>

                            <p className="mt-1 line-clamp-1 text-[9px] text-slate-400">
                              {leave.reason || "No reason provided"}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <span
                            className={`rounded-full px-2 py-1 text-[8px] font-semibold sm:text-[9px] ${statusStyle(
                              leave.status
                            )}`}
                          >
                            {leave.status || "Unknown"}
                          </span>

                          <p className="mt-1 text-[9px] text-slate-400">
                            {leave.total_days ?? 0} day(s)
                          </p>
                        </div>
                      </div>

                      {isManagerPending && (
                        <div className="mt-3 border-t border-slate-100 pt-3">
                          <p className="mb-2 text-[9px] font-medium text-orange-700 sm:text-[10px]">
                            This request is waiting for your approval.
                          </p>

                          <ManagerLeaveActions leaveId={leave.id} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* TEAM MEMBERS */}
          <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:col-span-2 sm:p-4">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="text-[11px] font-bold sm:text-xs">
                Team Members
              </h2>

              <Link
                href="/manager/team"
                className="shrink-0 text-[9px] font-medium text-purple-700 hover:underline sm:text-[10px]"
              >
                View All
              </Link>
            </div>

            <div className="mb-3 grid grid-cols-[1.4fr_1fr] gap-2 text-[9px] font-medium text-slate-400">
              <span>Name</span>
              <span>Designation</span>
            </div>

            {teamMembers.length === 0 ? (
              <div className="py-7 text-center">
                <Users className="mx-auto mb-2 h-7 w-7 text-slate-300" />

                <p className="text-[10px] text-slate-500 sm:text-xs">
                  No employees assigned to you.
                </p>
              </div>
            ) : (
              <div className="max-h-[310px] space-y-3 overflow-y-auto">
                {teamMembers.slice(0, 8).map((member) => (
                  <div
                    key={member.id}
                    className="grid min-w-0 grid-cols-[1.4fr_1fr] items-center gap-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <EmployeeAvatar
                        photoUrl={member.profile_photo_url}
                        firstName={member.first_name}
                        lastName={member.last_name}
                        size={29}
                      />

                      <div className="min-w-0">
                        <p className="truncate text-[9px] font-bold sm:text-[10px]">
                          {member.first_name} {member.last_name}
                        </p>

                        <p className="truncate text-[8px] text-slate-400">
                          {member.email}
                        </p>
                      </div>
                    </div>

                    <span className="truncate text-[9px] text-slate-600">
                      {member.designation || "Employee"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* TEAM WFH REQUESTS */}
        <div className="mb-5 min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <House className="h-4 w-4 text-purple-600" />

                <h2 className="text-[11px] font-bold sm:text-xs">
                  Team WFH Requests
                </h2>
              </div>

              <p className="mt-1 text-[9px] text-slate-400">
                Review work from home requests submitted by your team
              </p>
            </div>

            <span className="rounded-full bg-purple-50 px-2 py-1 text-[8px] font-semibold text-purple-700 sm:text-[9px]">
              {pendingWFHRequests.length} Awaiting Review
            </span>
          </div>

          <TeamWFHRequests requests={pendingWFHRequests} />
        </div>

        {/* FOOTER */}
        <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-[10px] text-slate-400 sm:text-xs">
          <span>© 2026 Teens Software Solutions LLP</span>

          <Link
            href="/workspace"
            className="flex items-center gap-1.5 hover:text-purple-700"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Reporting Manager Workspace
          </Link>
        </footer>
      </section>
    </div>
  );
}
