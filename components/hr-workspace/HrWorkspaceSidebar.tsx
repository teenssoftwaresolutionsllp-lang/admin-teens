"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { ElementType } from "react";
import { showAppAlert } from "@/lib/app-dialog";
import {
  ArrowLeft,
  Banknote,
  Briefcase,
  CalendarCheck,
  CalendarDays,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Database,
  FileText,
  FileUser,
  LayoutDashboard,
  ListChecks,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  UserCheck,
  UserPlus,
  UserRound,
  Users,
  X,
} from "lucide-react";

interface NavItem {
  name: string;
  href?: string;
  icon: ElementType;
  children?: NavItem[];
}

interface Props {
  grantedPermissions: string[];
  scopeSummary: string;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

export default function HrWorkspaceSidebar({
  grantedPermissions,
  scopeSummary,
  mobileOpen = false,
  onMobileClose,
}: Props) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [collapsed, setCollapsed] = useState(false);
  const [openMenus, setOpenMenus] = useState<string[]>([
    "Onboarding",
    "Employees",
    "Approval Hub",
    "Attendance & Shifts",
    "Payroll",
  ]);

  const permSet = new Set(grantedPermissions);
  const hasAny = (checks: Array<[string, string]>) =>
    checks.some(([mod, act]) => permSet.has(`${mod}:${act}`));

  // Build modular navigation strictly from granted permissions,
  // preserving the Main HR Sidebar layout & submenus.
  const navItems: NavItem[] = [
    {
      name: "Dashboard",
      href: "/hr-workspace",
      icon: LayoutDashboard,
    },
  ];

  // Recruitment
  if (
    hasAny([
      ["recruitment.requisitions", "view"],
      ["recruitment.candidates", "view"],
      ["recruitment.interviews", "view"],
      ["recruitment.offers", "view"],
      ["recruitment.reports", "view"],
    ])
  ) {
    navItems.push({
      name: "Recruitment",
      href: "/hr-workspace/recruitment",
      icon: Briefcase,
    });
  }

  // Onboarding (matches Main HR Sidebar: Offers & Pre-Onboarding, Add New Employee, Joining)
  const onboardingChildren: NavItem[] = [];
  if (
    hasAny([
      ["onboarding.candidates", "view"],
      ["onboarding.candidates", "create"],
      ["onboarding.candidates", "edit"],
      ["onboarding.offers", "view"],
      ["onboarding.offers", "create"],
      ["onboarding.offers", "execute"],
      ["onboarding.links", "view"],
      ["onboarding.links", "execute"],
    ])
  ) {
    onboardingChildren.push({
      name: "Offers & Pre-Onboarding",
      href: "/hr-workspace/onboarding",
      icon: FileUser,
    });
  }
  if (
    hasAny([
      ["onboarding.candidates", "submit"],
      ["onboarding.documents", "view"],
      ["onboarding.documents", "review"],
      ["onboarding.documents", "approve"],
      ["onboarding.documents", "reject"],
      ["onboarding.joining", "view"],
      ["onboarding.joining", "edit"],
      ["onboarding.joining", "execute"],
    ])
  ) {
    onboardingChildren.push({
      name: "Onboarding",
      href: "/hr-workspace/onboarding/add-employee",
      icon: UserPlus,
    });
  }
  if (
    hasAny([
      ["onboarding.joining", "view"],
      ["onboarding.joining", "edit"],
      ["onboarding.joining", "execute"],
      ["onboarding.candidates", "view"],
    ])
  ) {
    // onboardingChildren.push({
    //   name: "Joining",
    //   href: "/hr-workspace/onboarding/joining",
    //   icon: UserPlus,
    // });
  }
  if (onboardingChildren.length > 0) {
    navItems.push({
      name: "Onboarding",
      icon: FileUser,
      children: onboardingChildren,
    });
  }

  // Employees
  const employeeChildren: NavItem[] = [];
  if (
    hasAny([
      ["employees.directory", "view"],
      ["employees.profiles", "view"],
    ])
  ) {
    employeeChildren.push({
      name: "Employee Directory",
      href: "/hr-workspace/employees",
      icon: Users,
    });
  }
  if (
    hasAny([
      ["employees.profiles", "edit"],
      ["employees.lifecycle", "edit"],
    ])
  ) {
    employeeChildren.push({
      name: "Assign Reporting Manager",
      href: "/hr-workspace/employees/reporting-managers",
      icon: UserCheck,
    });
  }
  if (employeeChildren.length > 0) {
    navItems.push({
      name: "Employees",
      icon: Users,
      children: employeeChildren,
    });
  }

  // Approval Hub (only when explicit approve/reject permissions are granted)
  if (
    hasAny([
      ["leave.requests", "approve"],
      ["leave.requests", "reject"],
      ["attendance.regularization", "approve"],
      ["attendance.regularization", "reject"],
    ])
  ) {
    navItems.push({
      name: "Approval Hub",
      icon: CheckSquare,
      children: [
        {
          name: "Approval",
          href: "/hr-workspace/approvals?status=pending",
          icon: CheckSquare,
        },
        {
          name: "Approval History",
          href: "/hr-workspace/approvals?status=history",
          icon: ListChecks,
        },
      ],
    });
  }

  // Attendance & Shifts
  const attendanceChildren: NavItem[] = [];
  if (
    hasAny([
      ["attendance.logs", "view"],
      ["attendance.regularization", "view"],
      ["attendance.shifts", "view"],
      ["attendance.handover", "view"],
    ])
  ) {
    attendanceChildren.push({
      name: "Attendance",
      href: "/hr-workspace/attendance",
      icon: CalendarCheck,
    });
  }
  if (
    hasAny([
      ["attendance.reports", "view"],
      ["attendance.reports", "export"],
    ])
  ) {
    attendanceChildren.push({
      name: "Reports",
      href: "/hr-workspace/attendance/reports",
      icon: FileText,
    });
  }
  if (attendanceChildren.length > 0) {
    navItems.push({
      name: "Attendance & Shifts",
      icon: Clock,
      children: attendanceChildren,
    });
  }

  // Leave Management
  if (
    hasAny([
      ["leave.requests", "view"],
      ["leave.balances", "view"],
      ["leave.policies", "view"],
      ["leave.reports", "view"],
    ])
  ) {
    navItems.push({
      name: "Leave Management",
      href: "/hr-workspace/leaves",
      icon: CalendarDays,
    });
  }

  // Events
  if (hasAny([["events.calendar", "view"]])) {
    navItems.push({
      name: "Events",
      href: "/hr-workspace/projects",
      icon: CalendarDays,
    });
  }

  // Payroll
  const payrollChildren: NavItem[] = [];
  if (
    hasAny([
      ["payroll.components", "view"],
      ["payroll.components", "configure"],
      ["payroll.statutory", "view"],
      ["payroll.reports", "view"],
    ])
  ) {
    payrollChildren.push({
      name: "Master Data",
      href: "/hr-workspace/payroll/master-data",
      icon: Database,
    });
  }
  if (
    hasAny([
      ["payroll.runs", "view"],
      ["payroll.assignments", "view"],
      ["payroll.payslips", "view"],
    ])
  ) {
    payrollChildren.push({
      name: "Individual Data",
      href: "/hr-workspace/payroll",
      icon: UserRound,
    });
  }
  if (payrollChildren.length > 0) {
    navItems.push({
      name: "Payroll",
      icon: Banknote,
      children: payrollChildren,
    });
  }

  navItems.push({
    name: "Switch Workspace",
    href: "/workspace",
    icon: ArrowLeft,
  });

  const toggleMenu = (name: string) => {
    setOpenMenus((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
  };

  const isPathActive = (href?: string): boolean => {
    if (!href) return false;
    const [path, query] = href.split("?");
    if (pathname !== path) return false;
    if (!query) {
      if (path === "/hr-workspace/approvals") {
        return !searchParams.has("status");
      }
      return true;
    }
    const expected = new URLSearchParams(query);
    for (const [key, value] of expected.entries()) {
      if (searchParams.get(key) !== value) return false;
    }
    return true;
  };

  const hasActiveChild = (item: NavItem): boolean =>
    (item.href ? isPathActive(item.href) : false) ||
    (item.children?.some(hasActiveChild) ?? false);

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
      window.location.replace("/login");
    } catch {
      void showAppAlert("Logout failed. Please try again.", "Logout failed");
    }
  };

  const renderNavItem = (item: NavItem, level = 0) => {
    const children = item.children ?? [];
    const hasChildren = children.length > 0;
    const isOpen = openMenus.includes(item.name);
    const isActive = hasActiveChild(item);
    const Icon = item.icon;

    if (hasChildren) {
      return (
        <div key={`${level}-${item.name}`}>
          <button
            type="button"
            onClick={() => {
              if (collapsed) {
                setCollapsed(false);
              }
              toggleMenu(item.name);
            }}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition ${
              isActive
                ? "bg-slate-800 text-white"
                : "text-slate-300 hover:bg-slate-800 hover:text-white"
            }`}
            title={collapsed ? item.name : undefined}
          >
            <div className="flex items-center gap-3 min-w-0">
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.name}</span>}
            </div>
            {!collapsed &&
              (isOpen ? (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
              ))}
          </button>

          {!collapsed && isOpen && (
            <div className="ml-4 mt-1 space-y-1 border-l border-slate-800 pl-3">
              {children.map((child) => renderNavItem(child, level + 1))}
            </div>
          )}
        </div>
      );
    }

    return (
      <Link
        key={`${level}-${item.name}-${item.href}`}
        href={item.href || "/hr-workspace"}
        onClick={onMobileClose}
        className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
          isActive
            ? "bg-indigo-600 text-white shadow-sm"
            : "text-slate-300 hover:bg-slate-800 hover:text-white"
        }`}
        title={collapsed ? item.name : undefined}
      >
        <Icon className="h-4 w-4 shrink-0" />
        {!collapsed && <span className="truncate">{item.name}</span>}
      </Link>
    );
  };

  const navContent = (
    <div className="flex h-full flex-col bg-slate-900 text-white">
      <div
        className={`relative flex min-h-[84px] shrink-0 items-center border-b border-slate-800 p-4 sm:p-5 ${
          collapsed
            ? "justify-center"
            : "flex-col items-start justify-center gap-1.5"
        }`}
      >
        <div
          className={`shrink-0 rounded-md bg-white ${
            collapsed ? "p-1" : "px-2 py-1"
          }`}
        >
          <Image
            src="/dashboard-teens-hrm-logo.png"
            alt="Teens HRM"
            width={846}
            height={158}
            unoptimized
            loading="eager"
            className="rounded-sm object-contain"
            style={{
              width: collapsed ? "36px" : "188px",
              height: "auto",
            }}
          />
        </div>

        <div className={collapsed ? "hidden" : "w-full min-w-0"}>
          <span className="block w-full truncate text-center text-[10px] font-medium uppercase tracking-wide text-slate-400">
            HR Workspace • {scopeSummary}
          </span>
        </div>

        {mobileOpen && (
          <button
            type="button"
            onClick={onMobileClose}
            className="absolute right-3 top-3 rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white md:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <nav className="dashboard-sidebar-scroll min-h-0 flex-1 space-y-1 overflow-x-hidden overflow-y-auto px-3 py-4">
        {navItems.map((item) => renderNavItem(item))}
      </nav>

      <div className="shrink-0 border-t border-slate-800 p-3">
        <div
          className={`flex items-center ${
            collapsed ? "flex-col gap-2" : "gap-2"
          }`}
        >
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white md:inline-flex"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={handleLogout}
            title={collapsed ? "Sign Out" : undefined}
            className={`flex min-w-0 items-center rounded-lg py-2 text-left text-slate-300 transition-colors hover:bg-slate-800 hover:text-white ${
              collapsed
                ? "justify-center px-2"
                : "flex-1 justify-start gap-3 px-3"
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0 text-slate-400" />
            <span
              className={
                collapsed ? "sr-only" : "text-sm font-medium leading-none"
              }
            >
              Sign Out
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden shrink-0 transition-all duration-200 md:block ${
          collapsed ? "w-[72px]" : "w-[256px]"
        }`}
      >
        {navContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={onMobileClose}
          />
          <aside className="relative z-10 w-72 max-w-[80vw] shrink-0">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
