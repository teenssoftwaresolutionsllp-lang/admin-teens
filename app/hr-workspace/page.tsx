import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  Users, CalendarCheck, ClipboardList, UserPlus,
  CalendarDays, ArrowUpRight, Clock3, BriefcaseBusiness,
} from "lucide-react";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";

type DashboardData = {
  departmentName: string;
  employeeCount: number;
  presentCount: number;
  absentCount: number;
  pendingLeaves: number;
  onboardingCount: number;
  recentJoiners: { id: string; name: string; designation: string; joining_date: string | null }[];
  holidays: { id: string; title: string; holiday_date: string }[];
};

const dateLabel = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
}).format(new Date());

const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
}).format(new Date());

const number = (value: unknown) => Number(value ?? 0);

export default async function HrWorkspaceDashboard() {
  const accessToken = (await cookies()).get("hrms_access_token")?.value;
  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) redirect("/login");

  const data = await withCognitoTransaction(accessToken, async (client, actorId): Promise<DashboardData> => {
    const selfResult = await client.query(
      `SELECT e.id, e.department_id, d.name AS department_name,
              e.is_onboarding_hr
       FROM public.employees e
       LEFT JOIN public.departments d ON d.id = e.department_id
       WHERE e.user_id = $1 LIMIT 1`,
      [actorId]
    );

    const self = selfResult.rows[0];
    if (!self) throw new Error("HR employee profile not found");

    const departmentId: string | null = self.department_id ?? null;
    const departmentName: string = self.department_name ?? "My workspace";
    const employeeId: string = self.id;

    const scope = `( ($1::uuid IS NOT NULL AND e.department_id = $1)
                    OR ($1::uuid IS NULL AND e.id = $2) )`;

    const employeeResult = await client.query(
      `SELECT COUNT(*) FILTER (WHERE e.status = 'active')::int AS active_count,
              COUNT(*)::int AS total_count,
              COALESCE(
                json_agg(
                  json_build_object(
                    'id', e.id,
                    'name', concat_ws(' ', e.first_name, e.last_name),
                    'designation', COALESCE(e.designation, 'Employee'),
                    'joining_date', e.joining_date
                  ) ORDER BY e.joining_date DESC
                ) FILTER (WHERE e.id IS NOT NULL AND e.joining_date IS NOT NULL),
                '[]'::json
              ) AS recent_joiners
       FROM public.employees e
       WHERE ${scope}`,
      [departmentId, employeeId]
    );

    const attendanceResult = await client.query(
      `SELECT COUNT(*) FILTER (WHERE a.status IN ('present', 'half_day'))::int AS present_count,
              COUNT(*) FILTER (WHERE a.status = 'absent')::int AS absent_count
       FROM public.attendance_logs a
       JOIN public.employees e ON e.id = a.employee_id
       WHERE ${scope} AND a.attendance_date = $3::date`,
      [departmentId, employeeId, today]
    );

    const leaveResult = await client.query(
      `SELECT COUNT(*)::int AS pending_count
       FROM public.leave_requests l
       JOIN public.employees e ON e.id = l.employee_id
       WHERE ${scope} AND l.status IN ('pending', 'pending_manager', 'pending_hr')`,
      [departmentId, employeeId]
    );

    let onboardingCount = 0;
    if (self.is_onboarding_hr === true && departmentName !== "My workspace") {
      const onboardingResult = await client.query(
        `SELECT COUNT(*)::int AS count
         FROM public.joining_candidates
         WHERE LOWER(department) = LOWER($1)
           AND status NOT IN ('joined', 'cancelled', 'expired', 'offer_declined')`,
        [departmentName]
      );
      onboardingCount = number(onboardingResult.rows[0]?.count);
    }

    const holidayResult = await client.query(
      `SELECT id, title, holiday_date
       FROM public.holidays
       WHERE status = 'active'
         AND holiday_date >= $1::date
         AND is_working_day = false
       ORDER BY holiday_date ASC
       LIMIT 5`,
      [today]
    );

    const employeeRow = employeeResult.rows[0] ?? {};
    return {
      departmentName,
      employeeCount: number(employeeRow.active_count),
      presentCount: number(attendanceResult.rows[0]?.present_count),
      absentCount: number(attendanceResult.rows[0]?.absent_count),
      pendingLeaves: number(leaveResult.rows[0]?.pending_count),
      onboardingCount,
      recentJoiners: (employeeRow.recent_joiners ?? []).slice(0, 5),
      holidays: holidayResult.rows,
    };
  });

  const stats = [
    { label: "Active employees", value: data.employeeCount, detail: data.departmentName, icon: Users, color: "blue" },
    { label: "Present today", value: data.presentCount, detail: `${data.absentCount} absent`, icon: CalendarCheck, color: "emerald" },
    { label: "Pending leave requests", value: data.pendingLeaves, detail: "Awaiting review", icon: ClipboardList, color: "amber" },
    { label: "Onboarding pipeline", value: data.onboardingCount, detail: "Active candidates", icon: UserPlus, color: "violet" },
  ];

  const colors: Record<string, string> = {
    blue: "bg-blue-50 text-blue-600",
    emerald: "bg-emerald-50 text-emerald-600",
    amber: "bg-amber-50 text-amber-600",
    violet: "bg-violet-50 text-violet-600",
  };

  return (
    <div className="space-y-7 pb-10">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-medium text-slate-500">{dateLabel}</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">HR Dashboard</h1>
          <p className="mt-1 text-sm text-slate-500">Your people operations at a glance.</p>
        </div>
        <div className="inline-flex w-fit items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600">
          <BriefcaseBusiness className="h-4 w-4 text-blue-600" />
          {data.departmentName}
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-blue-950 to-blue-800 p-6 text-white shadow-sm sm:p-8">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-blue-200">PEOPLE & CULTURE</p>
          <h2 className="mt-2 text-2xl font-bold sm:text-3xl">Welcome to your HR workspace</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-blue-100">
            Track attendance, support employees and keep daily people operations moving.
          </p>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/hr-workspace/employees" className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-blue-50">
            Employee directory <ArrowUpRight className="h-4 w-4" />
          </Link>
          <Link href="/hr-workspace/attendance" className="inline-flex items-center gap-2 rounded-lg border border-white/30 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/10">
            View attendance
          </Link>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-500">{stat.label}</p>
                <span className={`rounded-xl p-2.5 ${colors[stat.color]}`}>
                  <Icon className="h-5 w-5" />
                </span>
              </div>
              <p className="mt-4 text-3xl font-bold tracking-tight text-slate-900">{stat.value.toLocaleString("en-IN")}</p>
              <p className="mt-1 truncate text-xs text-slate-500">{stat.detail}</p>
            </div>
          );
        })}
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-slate-900">Recent joiners</h3>
              <p className="mt-1 text-xs text-slate-500">Latest employees in your scope</p>
            </div>
            <Link href="/hr-workspace/employees" className="text-sm font-medium text-blue-600 hover:text-blue-700">View all</Link>
          </div>
          <div className="mt-4 divide-y divide-slate-100">
            {data.recentJoiners.length ? data.recentJoiners.map((person) => (
              <div key={person.id} className="flex items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-50 text-sm font-semibold text-blue-700">
                    {person.name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-800">{person.name}</p>
                    <p className="truncate text-xs text-slate-500">{person.designation}</p>
                  </div>
                </div>
                <span className="shrink-0 text-xs text-slate-500">
                  {person.joining_date ? new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(person.joining_date)) : ""}
                </span>
              </div>
            )) : <p className="py-8 text-center text-sm text-slate-500">No joining records found in this scope.</p>}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-blue-600" />
            <h3 className="font-semibold text-slate-900">Upcoming holidays</h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">Next scheduled holidays</p>
          <div className="mt-4 space-y-3">
            {data.holidays.length ? data.holidays.map((holiday) => (
              <div key={holiday.id} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
                <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg bg-white text-blue-700 shadow-sm">
                  <span className="text-sm font-bold">{new Date(`${holiday.holiday_date}T12:00:00`).getDate()}</span>
                  <span className="text-[10px] font-medium uppercase">{new Date(`${holiday.holiday_date}T12:00:00`).toLocaleString("en-IN", { month: "short", timeZone: "Asia/Kolkata" })}</span>
                </div>
                <p className="text-sm font-medium text-slate-800">{holiday.title}</p>
              </div>
            )) : <p className="py-8 text-center text-sm text-slate-500">No upcoming holidays found.</p>}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="font-semibold text-slate-900">Quick access</h3>
        <p className="mt-1 text-xs text-slate-500">Jump to your HR operations</p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Employees", href: "/hr-workspace/employees", icon: Users },
            { label: "Attendance", href: "/hr-workspace/attendance", icon: CalendarCheck },
            { label: "Leave management", href: "/hr-workspace/leaves", icon: ClipboardList },
            { label: "Onboarding", href: "/hr-workspace/onboarding", icon: UserPlus },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <Link key={item.label} href={item.href} className="group flex items-center justify-between rounded-xl border border-slate-200 p-4 transition hover:border-blue-300 hover:bg-blue-50/50">
                <span className="flex items-center gap-3 text-sm font-medium text-slate-700">
                  <Icon className="h-5 w-5 text-slate-400 group-hover:text-blue-600" />
                  {item.label}
                </span>
                <ArrowUpRight className="h-4 w-4 text-slate-400 group-hover:text-blue-600" />
              </Link>
            );
          })}
        </div>
      </section>

      <p className="flex items-center gap-2 text-xs text-slate-400">
        <Clock3 className="h-3.5 w-3.5" />
        Dashboard data is read from the AWS HRMS database. No records are modified.
      </p>
    </div>
  );
}
