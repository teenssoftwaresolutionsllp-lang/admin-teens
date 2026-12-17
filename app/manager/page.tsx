
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import Link from "next/link";
import AddEmployeeButton from "@/components/manager/AddEmployeeButton";
import ManagerLeaveActions from "@/components/manager/ApprovalManagerLeave";
import ManagerNotificationBell from "@/components/manager/Notificationbell";
import TeamWFHRequests from "@/components/manager/TeamWFHRequest";

import {
  Home,
  FolderKanban,
  ListTodo,
  LayoutGrid,
  MessageCircle,
  CalendarDays,
  Users,
  Settings,
  Search,
  MoreVertical,
  Plane,
  ArrowLeft,
  ShieldCheck,
  UserCheck,
  CalendarCheck,
  ClipboardList,
  BriefcaseBusiness,
  House,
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

function statusStyle(status?: string | null) {
  const value = String(status || "").toLowerCase();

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
      <img
        src={photoUrl}
        alt={`${firstName || ""} ${lastName || ""}`.trim() || "Employee"}
        width={size}
        height={size}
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

const sidebarItems = [
  { label: "Home", href: "/manager", icon: Home, active: true },
  {
    label: "Projects",
    href: "/manager/projects",
    icon: FolderKanban,
  },
  { label: "My Tasks", href: "/manager/tasks", icon: ListTodo },
  {
    label: "Kanban Desk",
    href: "/manager/kanban",
    icon: LayoutGrid,
  },
  {
    label: "Message",
    href: "/manager/messages",
    icon: MessageCircle,
  },
  {
    label: "Calendar",
    href: "/manager/calendar",
    icon: CalendarDays,
  },
];

export default async function ManagerPage() {
  // AUTHENTICATION
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  // ALL MANAGER DATA IS LOADED THROUGH THE TRUSTED COGNITO/RDS TRANSACTION.
  const managerData = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query(
        `SELECT role
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId]
      );

      const role = String(
        profileResult.rows[0]?.role || ""
      ).toLowerCase();

      if (role !== "employee") {
        return { accessDenied: true as const };
      }

      // MANAGER DETAILS
      const managerResult = await client.query(
        `SELECT id, user_id, first_name, last_name,
                is_reporting_manager, profile_photo_url
         FROM public.employees
         WHERE user_id = $1
         LIMIT 1`,
        [actorId]
      );

      const employee = managerResult.rows[0];

      if (!employee || employee.is_reporting_manager !== true) {
        return { accessDenied: true as const };
      }

      // TEAM MEMBERS
      const teamResult = await client.query(
        `SELECT id, first_name, last_name, email, designation,
                status, project_id, profile_photo_url
         FROM public.employees
         WHERE reporting_manager_id = $1
         ORDER BY first_name ASC`,
        [employee.id]
      );

      const teamMembers = teamResult.rows;
      const teamIds = teamMembers.map((member: any) => member.id);

      // PROJECTS
      const projectIds = Array.from(
        new Set(
          teamMembers
            .map((member: any) => member.project_id)
            .filter(Boolean)
        )
      );

      const projectsResult = projectIds.length > 0
        ? await client.query(
            `SELECT id, name, timezone, shift_start_time, shift_end_time
             FROM public.projects
             WHERE id = ANY($1::uuid[])
             ORDER BY name ASC`,
            [projectIds]
          )
        : { rows: [] };

      // INDIA DATE
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());

      // TODAY'S ATTENDANCE
      const attendanceResult = teamIds.length > 0
        ? await client.query(
            `SELECT id, employee_id,
                    attendance_date::text AS attendance_date,
                    check_in_time, check_out_time, total_hours,
                    status, is_late, work_mode
             FROM public.attendance_logs
             WHERE employee_id = ANY($1::uuid[])
               AND attendance_date = $2::date`,
            [teamIds, today]
          )
        : { rows: [] };

      // APPROVED WFH REQUESTS FOR TODAY
      const approvedWfhResult = teamIds.length > 0
        ? await client.query(
            `SELECT employee_id
             FROM public.wfh_requests
             WHERE employee_id = ANY($1::uuid[])
               AND request_date = $2::date
               AND status = 'approved'`,
            [teamIds, today]
          )
        : { rows: [] };

      // TEAM LEAVE REQUESTS
      const leaveResult = teamIds.length > 0
        ? await client.query(
            `SELECT id, employee_id,
                    start_date::text AS start_date,
                    end_date::text AS end_date,
                    total_days, reason, status, created_at
             FROM public.leave_requests
             WHERE employee_id = ANY($1::uuid[])
             ORDER BY created_at DESC
             LIMIT 20`,
            [teamIds]
          )
        : { rows: [] };

      // TEAM WFH REQUESTS
      const wfhResult = teamIds.length > 0
        ? await client.query(
            `SELECT id, employee_id,
                    request_date::text AS request_date,
                    reason, status, rejection_reason, created_at
             FROM public.wfh_requests
             WHERE employee_id = ANY($1::uuid[])
             ORDER BY created_at DESC
             LIMIT 20`,
            [teamIds]
          )
        : { rows: [] };

      // MANAGER NOTIFICATIONS
      const notificationsResult = await client.query(
        `SELECT id, title, message, type, is_read, created_at
         FROM public.notifications
         WHERE recipient_user_id = $1
         ORDER BY created_at DESC
         LIMIT 20`,
        [actorId]
      );

      return {
        accessDenied: false as const,
        employee,
        teamMembers,
        projects: projectsResult.rows,
        attendance: attendanceResult.rows,
        approvedWfhEmployeeIds: approvedWfhResult.rows.map(
          (item: any) => item.employee_id
        ),
        leaveRequests: leaveResult.rows,
        wfhRequests: wfhResult.rows,
        notifications: notificationsResult.rows,
        today,
      };
    }
  );

  if (managerData.accessDenied) {
    redirect("/portal");
  }

  const {
    employee,
    teamMembers,
    projects,
    attendance,
    today,
  } = managerData;

  const teamIds = teamMembers.map((member: any) => member.id);

  const managerName = [employee.first_name, employee.last_name]
    .filter(Boolean)
    .join(" ");

  const firstName = employee.first_name || "Manager";

  // EMPLOYEE NAME HELPER
  function getEmployeeName(employeeId: string) {
    const member = teamMembers.find(
      (item: any) => item.id === employeeId
    );

    if (!member) return "Employee";

    return [member.first_name, member.last_name]
      .filter(Boolean)
      .join(" ");
  }

  // PRESENT COUNT
  const presentCount = attendance.filter((item: any) => {
    const status = String(item.status || "").toLowerCase();

    return (
      status.includes("present") ||
      status.includes("late") ||
      Boolean(item.check_in_time)
    );
  }).length;

  // LATE ARRIVALS COUNT
  const lateCount = attendance.filter(
    (item: any) => item.is_late === true
  ).length;

  const approvedWfhEmployeeIds = new Set(
    managerData.approvedWfhEmployeeIds
  );

  // WFH COUNT
  const wfhCount = approvedWfhEmployeeIds.size;

  // WFO COUNT
  const wfoCount = attendance.filter((item: any) => {
    const status = String(item.status || "").toLowerCase();

    const isPresent =
      status.includes("present") ||
      status.includes("late") ||
      Boolean(item.check_in_time);

    return (
      isPresent &&
      !approvedWfhEmployeeIds.has(item.employee_id)
    );
  }).length;

  // EMPLOYEES TO DISPLAY IN TODAY'S ATTENDANCE
  const attendanceDisplayRows = teamMembers
    .filter(
      (member: any) =>
        attendance.some(
          (record: any) => record.employee_id === member.id
        ) || approvedWfhEmployeeIds.has(member.id)
    )
    .map((member: any) => ({
      member,
      record: attendance.find(
        (item: any) => item.employee_id === member.id
      ),
      isApprovedWfh: approvedWfhEmployeeIds.has(member.id),
    }));

  // TEAM LEAVE REQUESTS - MANAGER APPROVAL STAGE ONLY
  const leaveRequests = managerData.leaveRequests.filter(
    (leave: any) =>
      String(leave.status || "").toLowerCase() === "pending_manager"
  );

  const pendingLeaves = leaveRequests;

  // TEAM WFH REQUESTS
  const wfhRequests = managerData.wfhRequests;

  const pendingWFHRequests = wfhRequests
    .filter(
      (request: any) =>
        String(request.status || "").toLowerCase() === "pending_manager"
    )
    .map((request: any) => ({
      ...request,
      employeeName: getEmployeeName(request.employee_id),
    }));

  // MANAGER NOTIFICATIONS
  const notifications: any[] = managerData.notifications;

  // STATISTICS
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
    <div className="min-h-full min-w-0 overflow-x-hidden bg-[#f5f6f8] text-slate-900">
      <section className="min-w-0 p-4 pb-8 sm:p-6 lg:p-7">

        {/* DASHBOARD HEADER */}
        <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Overview</h1>
            <p className="mt-1 text-sm text-slate-500">
              Welcome back, {managerName || firstName}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <AddEmployeeButton />
            <ManagerNotificationBell initialNotifications={notifications} />
          </div>
        </header>

        {/* STATISTICS */}
        {/* STATISTICS */}
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {stats.map((stat) => {
              const Icon = stat.icon;

              return (
                <div
                  key={stat.title}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${stat.iconBg} ${stat.iconColor}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>

                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">
                        {stat.title}
                      </p>
                      <p className="mt-1 text-2xl font-bold">
                        {stat.value}
                      </p>
                      <p className="mt-1 text-[10px] text-slate-400">
                        {stat.subtitle}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* PROJECTS AND ATTENDANCE */}
          <div className="mb-6 grid grid-cols-1 gap-4 xl:grid-cols-5">

            {/* PROJECTS */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-3">
              <div className="mb-5 flex items-center justify-between">
                <h2 className="text-sm font-bold">Project Overview</h2>

                <Link
                  href="/manager/projects"
                  className="text-xs font-medium text-purple-700 hover:underline"
                >
                  View All
                </Link>
              </div>

              {projects.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center">
                  <FolderKanban className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                  <p className="text-sm font-medium text-slate-600">
                    No projects found
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Projects assigned to your team will appear here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {projects.slice(0, 4).map((project) => (
                    <div
                      key={project.id}
                      className="rounded-xl border border-slate-100 p-4 transition hover:border-purple-200 hover:shadow-sm"
                    >
                      <div className="mb-3 flex items-center justify-between">
                        <span className="rounded-full bg-purple-50 px-2 py-1 text-[10px] font-semibold text-purple-700">
                          Team Project
                        </span>
                        <MoreVertical className="h-4 w-4 text-slate-400" />
                      </div>

                      <h3 className="text-sm font-bold">
                        {project.name}
                      </h3>

                      <p className="mt-2 text-[11px] text-slate-400">
                        Project configuration
                      </p>

                      <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="text-slate-400">
                            Team members
                          </span>
                          <span className="font-semibold text-slate-700">
                            {
                              teamMembers.filter(
                                (member) =>
                                  member.project_id === project.id
                              ).length
                            }
                          </span>
                        </div>

                        {project.timezone && (
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="text-slate-400">
                              Timezone
                            </span>
                            <span className="truncate font-medium text-slate-600">
                              {project.timezone}
                            </span>
                          </div>
                        )}

                        {project.shift_start_time &&
                          project.shift_end_time && (
                            <div className="flex items-center justify-between text-[10px]">
                              <span className="text-slate-400">
                                Shift
                              </span>
                              <span className="font-medium text-slate-600">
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
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-2">
              <div className="mb-5 flex items-center justify-between">
                <h2 className="text-sm font-bold">
                  Today's Attendance
                </h2>

                <span className="text-[10px] text-slate-400">
                  {formatDate(today)}
                </span>
              </div>

              {/* ATTENDANCE COUNTS */}
              <div className="mb-4 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-emerald-50 p-3">
                  <p className="text-[10px] text-emerald-700">
                    Present
                  </p>
                  <p className="mt-1 text-2xl font-bold text-emerald-700">
                    {presentCount}
                  </p>
                </div>

                <div className="rounded-xl bg-amber-50 p-3">
                  <p className="text-[10px] text-amber-700">
                    Late Arrivals
                  </p>
                  <p className="mt-1 text-2xl font-bold text-amber-700">
                    {lateCount}
                  </p>
                </div>

                <div className="rounded-xl bg-purple-50 p-3">
                  <p className="text-[10px] text-purple-700">
                    WFH
                  </p>
                  <p className="mt-1 text-2xl font-bold text-purple-700">
                    {wfhCount}
                  </p>
                </div>

                <div className="rounded-xl bg-blue-50 p-3">
                  <p className="text-[10px] text-blue-700">
                    WFO
                  </p>
                  <p className="mt-1 text-2xl font-bold text-blue-700">
                    {wfoCount}
                  </p>
                </div>
              </div>

              {/* EMPLOYEE ATTENDANCE LIST */}
              {attendanceDisplayRows.length === 0 ? (
                <div className="py-8 text-center">
                  <CalendarCheck className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                  <p className="text-xs text-slate-500">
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
                          className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 last:border-0"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <EmployeeAvatar
                              photoUrl={member.profile_photo_url}
                              firstName={member.first_name}
                              lastName={member.last_name}
                              size={32}
                            />

                            <div className="min-w-0">
                              <p className="truncate text-[11px] font-semibold">
                                {getEmployeeName(member.id)}
                              </p>

                              <p className="text-[9px] text-slate-400">
                                Check in:{" "}
                                {formatTime(record?.check_in_time)}
                              </p>
                            </div>
                          </div>

                          <div className="text-right">
                            <span
                              className={`rounded-full px-2 py-1 text-[9px] font-semibold ${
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
          <div className="mb-6 grid grid-cols-1 gap-4 xl:grid-cols-5">

            {/* LEAVE REQUESTS */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-3">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold">
                    Team Leave Requests
                  </h2>
                  <p className="mt-1 text-[10px] text-slate-400">
                    Review leave requests submitted by your team
                  </p>
                </div>

                <span className="rounded-full bg-orange-50 px-2.5 py-1 text-[10px] font-semibold text-orange-700">
                  {pendingLeaves.length} Awaiting Your Review
                </span>
              </div>

              {leaveRequests.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center">
                  <Plane className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                  <p className="text-sm font-medium text-slate-600">
                    No leave requests
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Your team's leave requests will appear here.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {leaveRequests.map((leave) => {
                    const isManagerPending =
                      String(leave.status || "").toLowerCase() ===
                      "pending_manager";

                    const isHrPending =
                      String(leave.status || "").toLowerCase() ===
                      "pending";

                    return (
                      <div
                        key={leave.id}
                        className="rounded-xl border border-slate-100 p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-orange-50 text-orange-600">
                              <Plane className="h-4 w-4" />
                            </div>

                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold">
                                {getEmployeeName(leave.employee_id)}
                              </p>

                              <p className="mt-1 text-[10px] text-slate-500">
                                {formatDate(leave.start_date)} -{" "}
                                {formatDate(leave.end_date)}
                              </p>

                              <p className="mt-1 line-clamp-1 text-[10px] text-slate-400">
                                {leave.reason || "No reason provided"}
                              </p>
                            </div>
                          </div>

                          <div className="text-right">
                            <span
                              className={`rounded-full px-2.5 py-1 text-[9px] font-semibold ${statusStyle(
                                leave.status
                              )}`}
                            >
                              {leave.status || "Unknown"}
                            </span>

                            <p className="mt-2 text-[10px] text-slate-400">
                              {leave.total_days ?? 0} day(s)
                            </p>
                          </div>
                        </div>

                        {isManagerPending && (
                          <div className="mt-3 border-t border-slate-100 pt-3">
                            <p className="mb-2 text-[10px] font-medium text-orange-700">
                              This request is waiting for your approval.
                            </p>

                            <ManagerLeaveActions leaveId={leave.id} />
                          </div>
                        )}

                        {isHrPending && (
                          <div className="mt-3 border-t border-slate-100 pt-3">
                            <p className="text-[10px] font-medium text-blue-600">
                              Manager approved. Waiting for HR final approval.
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* TEAM MEMBERS */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-2">
              <div className="mb-5 flex items-center justify-between">
                <h2 className="text-sm font-bold">Team Members</h2>

                <Link
                  href="/manager/team"
                  className="text-xs font-medium text-purple-700 hover:underline"
                >
                  View All
                </Link>
              </div>

              <div className="mb-3 grid grid-cols-[1.4fr_1fr] gap-2 text-[10px] font-medium text-slate-400">
                <span>Name</span>
                <span>Designation</span>
              </div>

              {teamMembers.length === 0 ? (
                <div className="py-8 text-center">
                  <Users className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                  <p className="text-xs text-slate-500">
                    No employees assigned to you.
                  </p>
                </div>
              ) : (
                <div className="max-h-[310px] space-y-4 overflow-y-auto">
                  {teamMembers.slice(0, 8).map((member) => (
                    <div
                      key={member.id}
                      className="grid grid-cols-[1.4fr_1fr] items-center gap-2"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <EmployeeAvatar
                          photoUrl={member.profile_photo_url}
                          firstName={member.first_name}
                          lastName={member.last_name}
                          size={32}
                        />

                        <div className="min-w-0">
                          <p className="truncate text-[10px] font-bold">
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
          <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <House className="h-5 w-5 text-purple-600" />
                  <h2 className="text-sm font-bold">
                    Team WFH Requests
                  </h2>
                </div>

                <p className="mt-1 text-[10px] text-slate-400">
                  Review work from home requests submitted by your team
                </p>
              </div>

              <span className="rounded-full bg-purple-50 px-2.5 py-1 text-[10px] font-semibold text-purple-700">
                {pendingWFHRequests.length} Awaiting Your Review
              </span>
            </div>

            <TeamWFHRequests requests={pendingWFHRequests} />
          </div>

          {/* MY TASKS */}
          <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold">My Tasks</h2>
                <p className="mt-1 text-[10px] text-slate-400">
                  Task management is not enabled in this workspace.
                </p>
              </div>

              <ListTodo className="h-5 w-5 text-slate-400" />
            </div>

            <div className="rounded-xl border border-dashed border-slate-200 py-7 text-center">
              <ClipboardList className="mx-auto mb-2 h-7 w-7 text-slate-300" />
              <p className="text-xs font-medium text-slate-500">
                No task information available
              </p>
              <p className="mt-1 text-[10px] text-slate-400">
                This section is kept for the existing dashboard layout.
              </p>
            </div>
          </div>

          {/* FOOTER */}
          <footer className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5 text-xs text-slate-400">
            <span>© 2026 Teens Software Solutions LLP</span>

            <Link
              href="/workspace"
              className="flex items-center gap-2 hover:text-purple-700"
            >
              <ShieldCheck className="h-4 w-4" />
              Reporting Manager Workspace
            </Link>
          </footer>
      </section>
    </div>
  );
}
