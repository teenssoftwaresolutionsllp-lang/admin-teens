import Link from "next/link";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase-server";
import {
  HR_SPECIALIZATION_LABELS,
  getAllowedDepartmentIds,
  getHrAccessContext,
  hasPermission,
  hasSpecializationAccess,
} from "@/lib/hr-permissions";
import {
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Briefcase,
  Building2,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileText,
  FileUser,
  Globe,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";

export const dynamic = "force-dynamic";

function getIndiaDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getReadableIndiaDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export default async function HRWorkspacePage() {
  const ctx = await getHrAccessContext();
  if (!ctx) redirect("/login");
  if (ctx.isFullHrOrCeo) redirect("/dashboard");
  if (!ctx.isPromotedHR) redirect("/portal");

  const admin = await createAdminClient();
  const todayIndia = getIndiaDate();
  const currentMonthStart = `${todayIndia.slice(0, 7)}-01`;
  const currentMonth = Number(todayIndia.slice(5, 7));
  const currentYear = Number(todayIndia.slice(0, 4));
  const prevMonth = currentMonth === 1 ? 12 : currentMonth - 1;
  const prevYear = currentMonth === 1 ? currentYear - 1 : currentYear;

  const allDeptIds = [
    ...new Set(ctx.assignments.flatMap((a) => a.departmentIds)),
  ];
  const hasCompanyWide = ctx.assignments.some(
    (a) => a.scopeType === "company_wide"
  );

  const { data: allDepartments } = await admin
    .from("departments")
    .select("id, name")
    .order("name");
  const deptNameMap = new Map<string, string>(
    (allDepartments ?? []).map((d) => [d.id, d.name])
  );

  const baselineDeptScope = getAllowedDepartmentIds(
    ctx,
    "employees.directory",
    "view"
  );

  let empQuery = admin
    .from("employees")
    .select(
      "id, employee_id, first_name, last_name, designation, department_id, status, joining_date, notice_status, reporting_manager_id"
    );
  if (baselineDeptScope !== null) {
    empQuery =
      baselineDeptScope.length > 0
        ? empQuery.in("department_id", baselineDeptScope)
        : empQuery.limit(0);
  }
  const { data: scopedEmployeesRaw } = await empQuery;
  const scopedEmployees = scopedEmployeesRaw ?? [];
  const scopedEmployeeIds = scopedEmployees.map((e) => e.id);
  const scopedEmployeeMap = new Map(scopedEmployees.map((e) => [e.id, e]));

  const activeEmployees = scopedEmployees.filter(
    (e) => String(e.status ?? "").toLowerCase() === "active"
  );
  const onNoticeEmployees = scopedEmployees.filter(
    (e) =>
      ["on_notice", "notice_period"].includes(
        String(e.status ?? "").toLowerCase()
      ) || String(e.notice_status ?? "").toLowerCase() === "notice_period"
  );

  const [todayAttendanceRes, pendingLeavesRes, upcomingHolidaysRes] =
    await Promise.all([
      scopedEmployeeIds.length > 0
        ? admin
            .from("attendance_logs")
            .select("employee_id, work_mode, status")
            .eq("attendance_date", todayIndia)
            .in("employee_id", scopedEmployeeIds)
        : Promise.resolve({ data: [] }),
      scopedEmployeeIds.length > 0
        ? admin
            .from("leave_requests")
            .select(
              "id, employee_id, start_date, end_date, total_days, status, leave_type:leave_types(name, code)"
            )
            .eq("status", "pending")
            .in("employee_id", scopedEmployeeIds)
            .order("created_at", { ascending: false })
            .limit(50)
        : Promise.resolve({ data: [] }),
      admin
        .from("holidays")
        .select(
          "id, holiday_date, title, scope, calendar:holiday_calendars(name, shift_type, country_code)"
        )
        .gte("holiday_date", todayIndia)
        .eq("status", "active")
        .eq("is_working_day", false)
        .order("holiday_date", { ascending: true })
        .limit(4),
    ]);

  const todayLogs = todayAttendanceRes.data ?? [];
  const presentTodayCount = todayLogs.filter((l) =>
    ["present", "half_day", "late"].includes(
      String(l.status ?? "").toLowerCase()
    )
  ).length;
  const wfoTodayCount = todayLogs.filter(
    (l) => String(l.work_mode ?? "").toUpperCase() === "WFO"
  ).length;
  const wfhTodayCount = todayLogs.filter(
    (l) => String(l.work_mode ?? "").toUpperCase() === "WFH"
  ).length;

  const pendingLeaves = pendingLeavesRes.data ?? [];
  const rawUpcomingHolidays = upcomingHolidaysRes.data ?? [];
  const holidayByKey = new Map<string, (typeof rawUpcomingHolidays)[number]>();
  for (const h of rawUpcomingHolidays) {
    const key = `${h.holiday_date}::${h.title}`;
    const existing = holidayByKey.get(key);
    const cal = Array.isArray(h.calendar) ? h.calendar[0] : h.calendar;
    if (!existing || cal?.shift_type === "general") {
      holidayByKey.set(key, h);
    }
  }
  const upcomingHolidays = Array.from(holidayByKey.values()).slice(0, 4);

  const showRecruitment = hasSpecializationAccess(ctx, "recruitment");
  const showOnboarding = hasSpecializationAccess(ctx, "onboarding");
  const showAttendance = hasSpecializationAccess(ctx, "attendance");
  const showLeave = hasSpecializationAccess(ctx, "leave");
  const showPayroll = hasSpecializationAccess(ctx, "payroll");
  const showEmployeeMgmt = hasSpecializationAccess(ctx, "employee_management");

  // A. Recruitment
  let recruitmentData: {
    openRequisitions: number;
    pendingRequisitions: number;
    totalCandidates: number;
    scheduledInterviews: number;
    recentCandidates: Array<{
      id: string;
      full_name: string;
      stage: string;
      department_id: string;
    }>;
  } | null = null;

  if (showRecruitment) {
    const reqScope = getAllowedDepartmentIds(
      ctx,
      "recruitment.requisitions",
      "view"
    );
    const candScope = getAllowedDepartmentIds(
      ctx,
      "recruitment.candidates",
      "view"
    );

    let reqQ = admin.from("job_requisitions").select("id, status, department_id");
    if (reqScope !== null) {
      reqQ = reqScope.length > 0 ? reqQ.in("department_id", reqScope) : reqQ.limit(0);
    }

    let candQ = admin
      .from("recruitment_candidates")
      .select("id, full_name, stage, department_id, created_at")
      .order("created_at", { ascending: false });
    if (candScope !== null) {
      candQ = candScope.length > 0 ? candQ.in("department_id", candScope) : candQ.limit(0);
    }

    const intQ = admin
      .from("interview_schedules")
      .select("id, status, candidate:recruitment_candidates(department_id)")
      .eq("status", "scheduled");

    const [reqRes, candRes, intRes] = await Promise.all([reqQ, candQ, intQ]);
    const reqs = reqRes.data ?? [];
    const cands = candRes.data ?? [];
    const intScope = getAllowedDepartmentIds(ctx, "recruitment.interviews", "view");
    const ints = (intRes.data ?? []).filter((i) => {
      if (intScope === null) return true;
      const dId = (i.candidate as { department_id?: string } | null)?.department_id;
      return Boolean(dId && intScope.includes(dId));
    });

    recruitmentData = {
      openRequisitions: reqs.filter((r) => r.status === "open").length,
      pendingRequisitions: reqs.filter((r) => r.status === "pending_approval")
        .length,
      totalCandidates: cands.length,
      scheduledInterviews: ints.length,
      recentCandidates: cands.slice(0, 4),
    };
  }

  // B. Onboarding
  let onboardingData: {
    selectedCount: number;
    offerSentCount: number;
    offerAcceptedCount: number;
    verificationPendingCount: number;
    joinedCount: number;
    actionItems: Array<{
      id: string;
      first_name: string | null;
      last_name: string | null;
      designation: string | null;
      department: string | null;
      status: string;
    }>;
  } | null = null;

  if (showOnboarding) {
    const onbScope =
      getAllowedDepartmentIds(ctx, "onboarding.candidates", "view") ??
      getAllowedDepartmentIds(ctx, "onboarding.offers", "view") ??
      getAllowedDepartmentIds(ctx, "onboarding.documents", "view") ??
      baselineDeptScope;

    let onbQ = admin
      .from("joining_candidates")
      .select(
        "id, first_name, last_name, designation, department, department_id, status, onboarding_status"
      )
      .order("created_at", { ascending: false });

    if (onbScope !== null) {
      onbQ =
        onbScope.length > 0 ? onbQ.in("department_id", onbScope) : onbQ.limit(0);
    }

    const { data: jcRows } = await onbQ;
    const jcs = jcRows ?? [];

    onboardingData = {
      selectedCount: jcs.filter((c) => c.status === "selected").length,
      offerSentCount: jcs.filter((c) => c.status === "offer_sent").length,
      offerAcceptedCount: jcs.filter((c) => c.status === "offer_accepted").length,
      verificationPendingCount: jcs.filter(
        (c) =>
          c.status === "offer_accepted" && c.onboarding_status === "submitted"
      ).length,
      joinedCount: jcs.filter((c) => c.status === "joined").length,
      actionItems: jcs
        .filter((c) =>
          ["selected", "offer_sent", "offer_accepted"].includes(c.status)
        )
        .slice(0, 4),
    };
  }

  // C. Attendance
  let attendanceData: {
    pendingRegularizations: number;
    recentRegularizations: Array<{
      id: string;
      employee_id: string;
      attendance_date: string;
      reason: string | null;
    }>;
  } | null = null;

  if (showAttendance) {
    const regScope =
      getAllowedDepartmentIds(ctx, "attendance.regularization", "view") ??
      baselineDeptScope;
    const regEmpIds =
      regScope === null
        ? null
        : scopedEmployees
            .filter((e) => e.department_id && regScope.includes(e.department_id))
            .map((e) => e.id);

    if (regEmpIds !== null && regEmpIds.length === 0) {
      attendanceData = { pendingRegularizations: 0, recentRegularizations: [] };
    } else {
      let regQ = admin
        .from("attendance_regularizations")
        .select("id, employee_id, attendance_date, reason")
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(10);
      if (regEmpIds !== null) regQ = regQ.in("employee_id", regEmpIds);
      const { data: regRows } = await regQ;
      const regs = regRows ?? [];
      attendanceData = {
        pendingRegularizations: regs.length,
        recentRegularizations: regs.slice(0, 4),
      };
    }
  }

  // D. Leave
  let leaveData: {
    approvedThisMonth: number;
    pendingCount: number;
  } | null = null;

  if (showLeave) {
    let approvedCount = 0;
    if (scopedEmployeeIds.length > 0) {
      const { count } = await admin
        .from("leave_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "approved")
        .gte("start_date", currentMonthStart)
        .in("employee_id", scopedEmployeeIds);
      approvedCount = count ?? 0;
    }
    leaveData = {
      approvedThisMonth: approvedCount,
      pendingCount: pendingLeaves.length,
    };
  }

  // E. Payroll
  let payrollData: {
    eligibleEmployees: number;
    generatedPayslipsCount: number;
    pendingPayrollCount: number;
    totalNetPay: number;
    periodLabel: string;
  } | null = null;

  if (showPayroll) {
    const payScope =
      getAllowedDepartmentIds(ctx, "payroll.runs", "view") ??
      getAllowedDepartmentIds(ctx, "payroll.assignments", "view") ??
      getAllowedDepartmentIds(ctx, "payroll.payslips", "view") ??
      baselineDeptScope;

    const payEmpIds =
      payScope === null
        ? activeEmployees.map((e) => e.id)
        : activeEmployees
            .filter((e) => e.department_id && payScope.includes(e.department_id))
            .map((e) => e.id);

    let payslipsCount = 0;
    let totalNetPay = 0;

    if (payEmpIds.length > 0) {
      const { data: slips } = await admin
        .from("payslips")
        .select("id, employee_id, net_pay")
        .eq("month", prevMonth)
        .eq("year", prevYear)
        .in("employee_id", payEmpIds);

      const slipRows = slips ?? [];
      payslipsCount = new Set(slipRows.map((s) => s.employee_id)).size;
      totalNetPay = slipRows.reduce(
        (sum, s) => sum + (Number(s.net_pay) || 0),
        0
      );
    }

    const periodLabel = new Date(prevYear, prevMonth - 1, 1).toLocaleDateString(
      "en-IN",
      { month: "long", year: "numeric" }
    );

    payrollData = {
      eligibleEmployees: payEmpIds.length,
      generatedPayslipsCount: payslipsCount,
      pendingPayrollCount: Math.max(0, payEmpIds.length - payslipsCount),
      totalNetPay,
      periodLabel,
    };
  }

  // F. Employee Management
  let employeeMgmtData: {
    departmentCounts: Array<{ name: string; count: number }>;
    unassignedManagerCount: number;
    recentJoinings: typeof activeEmployees;
  } | null = null;

  if (showEmployeeMgmt) {
    const countsMap = new Map<string, number>();
    for (const emp of activeEmployees) {
      const dName = emp.department_id
        ? deptNameMap.get(emp.department_id) ?? "Unassigned"
        : "Unassigned";
      countsMap.set(dName, (countsMap.get(dName) ?? 0) + 1);
    }
    employeeMgmtData = {
      departmentCounts: Array.from(countsMap.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5),
      unassignedManagerCount: activeEmployees.filter(
        (e) => !e.reporting_manager_id
      ).length,
      recentJoinings: [...activeEmployees]
        .filter((e) => e.joining_date)
        .sort((a, b) =>
          String(b.joining_date ?? "").localeCompare(String(a.joining_date ?? ""))
        )
        .slice(0, 4),
    };
  }

  const quickActions = [
    hasPermission(ctx, "recruitment.candidates", "view") && {
      label: "Recruitment Pipeline",
      href: "/hr-workspace/recruitment",
      icon: Briefcase,
    },
    (hasPermission(ctx, "onboarding.candidates", "view") ||
      hasPermission(ctx, "onboarding.offers", "view")) && {
      label: "Offers & Pre-Onboarding",
      href: "/hr-workspace/onboarding",
      icon: FileUser,
    },
    (hasPermission(ctx, "onboarding.documents", "view") ||
      hasPermission(ctx, "onboarding.candidates", "submit")) && {
      label: "Onboarding Verification",
      href: "/hr-workspace/onboarding/add-employee",
      icon: UserPlus,
    },
    (hasPermission(ctx, "leave.requests", "approve") ||
      hasPermission(ctx, "attendance.regularization", "approve")) && {
      label: "Approval Hub",
      href: "/hr-workspace/approvals?status=pending",
      icon: CheckCircle2,
    },
    hasPermission(ctx, "attendance.reports", "view") && {
      label: "Attendance Reports",
      href: "/hr-workspace/attendance/reports",
      icon: FileText,
    },
    (hasPermission(ctx, "payroll.runs", "view") ||
      hasPermission(ctx, "payroll.assignments", "view")) && {
      label: "Payroll Runner",
      href: "/hr-workspace/payroll",
      icon: Banknote,
    },
    hasPermission(ctx, "employees.directory", "view") && {
      label: "Employee Directory",
      href: "/hr-workspace/employees",
      icon: Users,
    },
    hasPermission(ctx, "events.calendar", "view") && {
      label: "Events",
      href: "/hr-workspace/projects",
      icon: CalendarDays,
    },
  ].filter(Boolean) as Array<{
    label: string;
    href: string;
    icon: React.ElementType;
  }>;

  const scopeLabel = hasCompanyWide
    ? "Company-Wide"
    : allDeptIds.length > 0
      ? allDeptIds.map((id) => deptNameMap.get(id)).filter(Boolean).join(", ")
      : "Department-Scoped";

  const primarySpec = ctx.specializations[0];
  const primarySpecLabel = primarySpec
    ? (HR_SPECIALIZATION_LABELS[primarySpec]?.label ?? "HR Workspace")
    : "HR Workspace";

  const roleSubtitles: Record<string, string> = {
    onboarding_hr: "Manage your hiring and onboarding workflow",
    recruitment_hr: "Manage job requisitions, candidates, and interviews",
    attendance_hr: "Monitor daily attendance, shifts, and regularizations",
    leave_hr: "Review leave applications, balances, and approvals",
    payroll_hr: "Manage salary runs, payslips, and statutory compliance",
    employee_hr: "Manage employee directory, lifecycle, and departments",
  };
  const dashboardSubtitle =
    (primarySpec && roleSubtitles[primarySpec]) ||
    "Manage your assigned HR operations and workflows";

  const currentMonthYear = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    month: "short",
    year: "numeric",
  }).format(new Date());

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-10">
      {/* Top Role Title & Month Pill */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {primarySpecLabel} Dashboard
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">{dashboardSubtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs">
            {hasCompanyWide ? (
              <Globe className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Building2 className="h-3.5 w-3.5 text-indigo-600" />
            )}
            {scopeLabel}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs">
            <CalendarDays className="h-3.5 w-3.5 text-indigo-600" />
            {currentMonthYear}
          </span>
        </div>
      </div>

      {/* Welcome Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-indigo-100/80 bg-gradient-to-r from-indigo-50 via-blue-50/80 to-slate-50 p-6 shadow-xs">
        <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              Welcome back, {ctx.fullName}! 👋
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Here&apos;s your {primarySpecLabel.toLowerCase()} overview for{" "}
              {currentMonthYear}.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {ctx.specializations.map((spec) => (
                <span
                  key={spec}
                  className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-xs font-semibold text-indigo-700 shadow-xs"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {HR_SPECIALIZATION_LABELS[spec]?.label ?? spec}
                </span>
              ))}
            </div>
          </div>
          <div className="hidden text-right sm:block">
            <p className="text-xs font-medium text-slate-500">
              {getReadableIndiaDate()}
            </p>
          </div>
        </div>
      </div>

      {/* Role-Specific Top KPI Strip */}
      {(() => {
        type KpiCard = {
          href: string;
          value: string | number;
          label: string;
          iconBg: string;
          icon: React.ReactNode;
        };
        const kpiCards: KpiCard[] = [];

        if (recruitmentData) {
          kpiCards.push(
            {
              href: "/hr-workspace/recruitment",
              value: recruitmentData.totalCandidates,
              label: `Pipeline Candidates • ${recruitmentData.openRequisitions} open roles`,
              iconBg: "bg-indigo-50 text-indigo-600",
              icon: <Briefcase className="h-4 w-4" />,
            },
            {
              href: "/hr-workspace/recruitment",
              value: recruitmentData.scheduledInterviews,
              label: "Interviews Scheduled",
              iconBg: "bg-violet-50 text-violet-600",
              icon: <CalendarCheck className="h-4 w-4" />,
            },
            {
              href: "/hr-workspace/recruitment",
              value: recruitmentData.pendingRequisitions,
              label: "Pending Requisitions",
              iconBg: "bg-emerald-50 text-emerald-600",
              icon: <FileCheck2 className="h-4 w-4" />,
            }
          );
        }

        if (onboardingData) {
          kpiCards.push(
            {
              href: "/hr-workspace/onboarding",
              value: onboardingData.offerSentCount,
              label: `Offers Sent • ${onboardingData.offerAcceptedCount} accepted`,
              iconBg: "bg-amber-50 text-amber-600",
              icon: <UserPlus className="h-4 w-4" />,
            },
            {
              href: "/hr-workspace/onboarding",
              value: onboardingData.verificationPendingCount,
              label: "Docs Pending Verification",
              iconBg: "bg-rose-50 text-rose-600",
              icon: <FileCheck2 className="h-4 w-4" />,
            },
            {
              href: "/hr-workspace/onboarding",
              value: onboardingData.joinedCount,
              label: "Joined Candidates",
              iconBg: "bg-emerald-50 text-emerald-600",
              icon: <Users className="h-4 w-4" />,
            }
          );
        }

        if (attendanceData) {
          kpiCards.push(
            {
              href: "/hr-workspace/attendance",
              value: presentTodayCount,
              label: `Present Today • WFO ${wfoTodayCount} / WFH ${wfhTodayCount}`,
              iconBg: "bg-indigo-50 text-indigo-600",
              icon: <CalendarCheck className="h-4 w-4" />,
            },
            {
              href: "/hr-workspace/attendance",
              value: attendanceData.pendingRegularizations,
              label: "Pending Regularizations",
              iconBg: "bg-amber-50 text-amber-600",
              icon: <Clock className="h-4 w-4" />,
            }
          );
        }

        if (leaveData) {
          kpiCards.push(
            {
              href: "/hr-workspace/leaves",
              value: pendingLeaves.length,
              label: "Pending Leave Requests",
              iconBg: "bg-amber-50 text-amber-600",
              icon: <CalendarDays className="h-4 w-4" />,
            },
            {
              href: "/hr-workspace/leaves",
              value: leaveData.approvedThisMonth,
              label: "Approved This Month",
              iconBg: "bg-emerald-50 text-emerald-600",
              icon: <CalendarCheck className="h-4 w-4" />,
            }
          );
        }

        if (payrollData) {
          kpiCards.push(
            {
              href: "/hr-workspace/payroll",
              value: payrollData.generatedPayslipsCount,
              label: `Payslips Generated • ${payrollData.periodLabel}`,
              iconBg: "bg-indigo-50 text-indigo-600",
              icon: <Wallet className="h-4 w-4" />,
            },
            {
              href: "/hr-workspace/payroll",
              value: payrollData.eligibleEmployees,
              label: `Eligible Employees • ${payrollData.pendingPayrollCount} pending`,
              iconBg: "bg-emerald-50 text-emerald-600",
              icon: <Users className="h-4 w-4" />,
            }
          );
        }

        if (employeeMgmtData) {
          kpiCards.push(
            {
              href: "/hr-workspace/employees",
              value: activeEmployees.length,
              label: `Active Employees • ${onNoticeEmployees.length} on notice`,
              iconBg: "bg-slate-100 text-slate-700",
              icon: <Users className="h-4 w-4" />,
            },
            {
              href: "/hr-workspace/employees",
              value: employeeMgmtData.departmentCounts.length,
              label: "Departments Covered",
              iconBg: "bg-indigo-50 text-indigo-600",
              icon: <Building2 className="h-4 w-4" />,
            }
          );
        }

        if (kpiCards.length < 4) {
          kpiCards.push({
            href: "/hr-workspace/employees",
            value: activeEmployees.length,
            label: `Active Employees • ${onNoticeEmployees.length} on notice`,
            iconBg: "bg-slate-100 text-slate-700",
            icon: <Users className="h-4 w-4" />,
          });
        }

        const visibleCards = kpiCards.slice(0, 4);
        const gridCols =
          visibleCards.length === 1
            ? "lg:grid-cols-1"
            : visibleCards.length === 2
              ? "lg:grid-cols-2"
              : visibleCards.length === 3
                ? "lg:grid-cols-3"
                : "lg:grid-cols-4";

        return (
          <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${gridCols}`}>
            {visibleCards.map((card, idx) => (
              <Link
                key={`${card.href}-${idx}`}
                href={card.href}
                className="group rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:border-indigo-300"
              >
                <div className="flex items-center justify-between">
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-xl ${card.iconBg}`}
                  >
                    {card.icon}
                  </div>
                  <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
                </div>
                <p className="mt-4 text-2xl font-bold capitalize text-slate-900">
                  {card.value}
                </p>
                <p className="mt-0.5 truncate text-xs font-medium text-slate-500">
                  {card.label}
                </p>
              </Link>
            ))}
          </div>
        );
      })()}

      {/* Main 2-Column Workspace Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left 2/3: Role-Specific Dashboards */}
        <div className="space-y-6 lg:col-span-2">
          {recruitmentData && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2.5">
                  <Briefcase className="h-5 w-5 text-violet-600" />
                  <h2 className="text-base font-bold text-slate-900">
                    Recruitment Overview
                  </h2>
                </div>
                <Link
                  href="/hr-workspace/recruitment"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
                >
                  Manage <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Open Requisitions
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-900">
                    {recruitmentData.openRequisitions}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Pending Approval
                  </p>
                  <p className="mt-1 text-xl font-bold text-amber-700">
                    {recruitmentData.pendingRequisitions}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Candidates
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-900">
                    {recruitmentData.totalCandidates}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Interviews
                  </p>
                  <p className="mt-1 text-xl font-bold text-emerald-700">
                    {recruitmentData.scheduledInterviews}
                  </p>
                </div>
              </div>

              {recruitmentData.recentCandidates.length > 0 && (
                <div className="mt-4 divide-y divide-slate-100">
                  {recruitmentData.recentCandidates.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between py-2.5 text-xs"
                    >
                      <span className="font-semibold text-slate-800">
                        {c.full_name}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium capitalize text-slate-600">
                        {c.stage.replace("_", " ")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {onboardingData && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2.5">
                  <FileUser className="h-5 w-5 text-emerald-600" />
                  <h2 className="text-base font-bold text-slate-900">
                    Onboarding Pipeline
                  </h2>
                </div>
                <div className="flex gap-4">
                  <Link
                    href="/hr-workspace/onboarding"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
                  >
                    Offers <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    href="/hr-workspace/onboarding/add-employee"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    Verification <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Selected
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-900">
                    {onboardingData.selectedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Offer Sent
                  </p>
                  <p className="mt-1 text-xl font-bold text-amber-700">
                    {onboardingData.offerSentCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Accepted
                  </p>
                  <p className="mt-1 text-xl font-bold text-sky-700">
                    {onboardingData.offerAcceptedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Docs Submitted
                  </p>
                  <p className="mt-1 text-xl font-bold text-indigo-700">
                    {onboardingData.verificationPendingCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Joined
                  </p>
                  <p className="mt-1 text-xl font-bold text-emerald-700">
                    {onboardingData.joinedCount}
                  </p>
                </div>
              </div>

              {onboardingData.actionItems.length > 0 && (
                <div className="mt-4 divide-y divide-slate-100">
                  {onboardingData.actionItems.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-slate-800">
                          {c.first_name} {c.last_name}
                        </span>
                        <span className="ml-2 text-slate-500">
                          {c.designation ?? ""} • {c.department ?? ""}
                        </span>
                      </div>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium capitalize text-slate-600">
                        {c.status.replace("_", " ")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {attendanceData && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2.5">
                  <Clock className="h-5 w-5 text-amber-600" />
                  <h2 className="text-base font-bold text-slate-900">
                    Attendance &amp; Regularizations
                  </h2>
                </div>
                <Link
                  href="/hr-workspace/attendance"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
                >
                  Open Attendance <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Present Today
                  </p>
                  <p className="mt-1 text-xl font-bold text-emerald-700">
                    {presentTodayCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">WFO</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">
                    {wfoTodayCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">WFH</p>
                  <p className="mt-1 text-xl font-bold text-sky-700">
                    {wfhTodayCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Pending Regularizations
                  </p>
                  <p className="mt-1 text-xl font-bold text-amber-700">
                    {attendanceData.pendingRegularizations}
                  </p>
                </div>
              </div>

              {attendanceData.recentRegularizations.length > 0 && (
                <div className="mt-4 divide-y divide-slate-100">
                  {attendanceData.recentRegularizations.map((r) => {
                    const emp = scopedEmployeeMap.get(r.employee_id);
                    return (
                      <div
                        key={r.id}
                        className="flex items-center justify-between py-2.5 text-xs"
                      >
                        <span className="font-semibold text-slate-800">
                          {emp
                            ? `${emp.first_name ?? ""} ${emp.last_name ?? ""}`.trim()
                            : "Employee"}{" "}
                          <span className="font-normal text-slate-400">
                            ({r.attendance_date})
                          </span>
                        </span>
                        <span className="max-w-xs truncate text-slate-500">
                          {r.reason || "Regularization requested"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {leaveData && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2.5">
                  <CalendarDays className="h-5 w-5 text-sky-600" />
                  <h2 className="text-base font-bold text-slate-900">
                    Leave Management
                  </h2>
                </div>
                <Link
                  href="/hr-workspace/leaves"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
                >
                  Open Leaves <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Pending
                  </p>
                  <p className="mt-1 text-xl font-bold text-amber-700">
                    {leaveData.pendingCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Approved (Month)
                  </p>
                  <p className="mt-1 text-xl font-bold text-emerald-700">
                    {leaveData.approvedThisMonth}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Workforce
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-900">
                    {activeEmployees.length}
                  </p>
                </div>
              </div>
            </section>
          )}

          {payrollData && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2.5">
                  <Banknote className="h-5 w-5 text-indigo-600" />
                  <h2 className="text-base font-bold text-slate-900">
                    Payroll ({payrollData.periodLabel})
                  </h2>
                </div>
                <Link
                  href="/hr-workspace/payroll"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
                >
                  Open Payroll <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Eligible
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-900">
                    {payrollData.eligibleEmployees}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Generated
                  </p>
                  <p className="mt-1 text-xl font-bold text-emerald-700">
                    {payrollData.generatedPayslipsCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Pending
                  </p>
                  <p className="mt-1 text-xl font-bold text-amber-700">
                    {payrollData.pendingPayrollCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    Net Payout
                  </p>
                  <p className="mt-1 text-lg font-bold text-indigo-700">
                    {new Intl.NumberFormat("en-IN", {
                      style: "currency",
                      currency: "INR",
                      maximumFractionDigits: 0,
                    }).format(payrollData.totalNetPay)}
                  </p>
                </div>
              </div>
            </section>
          )}

          {employeeMgmtData && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2.5">
                  <Users className="h-5 w-5 text-rose-600" />
                  <h2 className="text-base font-bold text-slate-900">
                    Employee Management
                  </h2>
                </div>
                <Link
                  href="/hr-workspace/employees"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
                >
                  Directory <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                  <p className="text-xs font-semibold text-slate-700">
                    Department Headcount
                  </p>
                  <div className="mt-2.5 space-y-1.5">
                    {employeeMgmtData.departmentCounts.map((d) => (
                      <div
                        key={d.name}
                        className="flex items-center justify-between text-xs"
                      >
                        <span className="text-slate-600">{d.name}</span>
                        <span className="font-bold text-slate-900">
                          {d.count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-700">
                      Recent Joinings
                    </p>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                      <UserCheck className="h-3.5 w-3.5" />
                      {employeeMgmtData.unassignedManagerCount} unassigned
                    </span>
                  </div>
                  <div className="mt-2.5 space-y-1.5">
                    {employeeMgmtData.recentJoinings.map((e) => (
                      <div
                        key={e.id}
                        className="flex items-center justify-between text-xs"
                      >
                        <span className="font-medium text-slate-800">
                          {e.first_name} {e.last_name}
                        </span>
                        <span className="text-slate-500">
                          {e.joining_date}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>

        {/* Right 1/3: Quick Actions, Holidays & Active Scope */}
        <div className="space-y-6">
          {quickActions.length > 0 && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <h2 className="text-sm font-bold text-slate-900">
                Quick Actions
              </h2>
              <div className="mt-3 space-y-2">
                {quickActions.map((qa) => {
                  const Icon = qa.icon;
                  return (
                    <Link
                      key={qa.href}
                      href={qa.href}
                      className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700"
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 text-indigo-600" />
                        {qa.label}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Upcoming Holidays
              </h2>
              <Link
                href="/hr-workspace/projects"
                className="text-xs font-semibold text-indigo-600 hover:underline"
              >
                Events
              </Link>
            </div>
            {upcomingHolidays.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                No upcoming holidays scheduled.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100">
                {upcomingHolidays.map((h) => {
                  const cal = Array.isArray(h.calendar)
                    ? h.calendar[0]
                    : h.calendar;
                  const shiftLabel = cal?.shift_type
                    ? `${cal.shift_type === "night" ? "Night Shift" : "General Shift"}${cal.country_code ? ` · ${cal.country_code}` : ""}`
                    : cal?.name || null;
                  return (
                    <div
                      key={h.id}
                      className="flex items-center justify-between gap-2 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-800">
                          {h.title}
                        </p>
                        {shiftLabel && (
                          <p className="truncate text-[11px] text-slate-500">
                            {shiftLabel}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 text-slate-500">
                        {h.holiday_date}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-bold text-slate-900">
              Active HR Assignments
            </h2>
            <div className="mt-3 space-y-2.5">
              {ctx.assignments.map((assignment) => {
                const specLabel =
                  HR_SPECIALIZATION_LABELS[
                    assignment.hrRole as keyof typeof HR_SPECIALIZATION_LABELS
                  ]?.label ?? assignment.hrRole;
                const deptNames = assignment.departmentIds
                  .map((id) => deptNameMap.get(id))
                  .filter(Boolean)
                  .join(", ");

                return (
                  <div
                    key={assignment.id}
                    className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {specLabel}
                      </span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-700 border border-slate-200">
                        {assignment.permissions.length} perms
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {assignment.scopeType === "company_wide"
                        ? "Company-Wide"
                        : deptNames || "Assigned Departments"}
                      {assignment.expiresAt
                        ? ` • Expires ${assignment.expiresAt}`
                        : ""}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
