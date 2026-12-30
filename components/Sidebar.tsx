"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import type { ElementType } from "react";

import {
  Award,
  BadgeCheck,
  Banknote,
  Briefcase,
  CalendarCheck,
  ClipboardList,
  Plane,
  CalendarClock,
  CalendarDays,
  CalendarHeart,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Database,
  FileText,
  FileUser,
  Globe,
  LayoutDashboard,
  ListChecks,
  ListTodo,
  LogOut,
  LayoutGrid,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserRound,
  Users,
  FolderKanban,
  GitCompareArrows,
  ArrowLeft,
  Settings,
} from "lucide-react";

import type { UserRole } from "@/lib/types";
import { isTeamReportDesignation } from "@/lib/team-report-access";

type SidebarNavItem = {
  name: string;
  href?: string;
  icon: ElementType;
  roles: UserRole[];
  children?: SidebarNavItem[];
};

interface SidebarProps {
  role: UserRole;
  currentPath?: string;
  avatarUrl?: string | null;
  designation?: string | null;
  restrictedResignedAccess?: boolean;
  isReportingManager?: boolean;
  isBenchManager?: boolean;
  isProjectManager?: boolean;
  isManager?: boolean;
  isHR?: boolean;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

function SidebarContent({
  role,
  designation,
  restrictedResignedAccess = false,
  isReportingManager = false,
  isBenchManager = false,
  isProjectManager = false,
  isManager = false,
  isHR = false,
  mobileOpen = false,
  onMobileClose,
}: SidebarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isBenchEmployee, setIsBenchEmployee] = useState(false);

  useEffect(() => {
    if (role !== "employee" || isBenchManager || isReportingManager || isManager) {
      return;
    }
    let active = true;
    fetch("/api/employees/bench-tasks")
      .then((res) => res.json())
      .then((json) => {
        if (active && json.success) {
          setIsBenchEmployee(json.isBenchEmployee !== false);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [role, isBenchManager, isReportingManager, isManager]);

  const [openMenus, setOpenMenus] = useState<string[]>([
    "Employees",
    "Approval Hub",
    "Payroll",
    "Attendance & Shifts",
  ]);

  // ==========================================
  // ROUTE DETECTION
  // ==========================================

  const isManagerRoute =
    pathname === "/manager" ||
    pathname.startsWith("/manager/");

  const isBenchManagerRoute =
    pathname === "/bench-workspace" ||
    pathname.startsWith("/bench-workspace/");

  // PROJECT MANAGER ROUTES
  const isProjectManagerRoute =
    pathname === "/project-manager" ||
    pathname.startsWith("/project-manager/") ||
    pathname === "/manager-workspace" ||
    pathname.startsWith("/manager-workspace/");

  // ==========================================
  // MOBILE SCROLL LOCK
  // ==========================================

  useEffect(() => {
    if (!mobileOpen) return;

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onMobileClose?.();
      }
    };

    window.addEventListener("keydown", handleEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleEscape);
    };
  }, [mobileOpen, onMobileClose]);

  // ==========================================
  // CLOSE MOBILE DRAWER AFTER NAVIGATION
  // ==========================================

  useEffect(() => {
    onMobileClose?.();
  }, [pathname, onMobileClose]);

  // ==========================================
  // SIDEBAR COLLAPSE
  // ==========================================

  const toggleSidebar = () => {
    setIsCollapsed((previous) => {
      const next = !previous;

      try {
        window.localStorage.setItem(
          "sidebar-collapsed",
          String(next)
        );
      } catch (error) {
        console.error("Unable to save sidebar state:", error);
      }

      return next;
    });
  };

  const toggleMenu = (name: string) => {
    setOpenMenus((previous) =>
      previous.includes(name)
        ? previous.filter((item) => item !== name)
        : [...previous, name]
    );
  };

  // ==========================================
  // LOGOUT
  // ==========================================

  const handleLogout = async () => {
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to logout.");
      }

      localStorage.removeItem("profile-avatar-url");
      localStorage.removeItem("sidebar-collapsed");

      window.location.replace("/login");
    } catch (error) {
      console.error("Logout failed:", error);
      window.alert("Logout failed. Please try again.");
    }
  };

  // ==========================================
  // ADMIN / CEO / HR SIDEBAR
  // ==========================================

  const adminNavItems: SidebarNavItem[] = [
    {
      name: "Dashboard",
      href: "/dashboard",
      icon: LayoutDashboard,
      roles: ["ceo", "hr"],
    },
    {
      name: "Offers & Pre-Onboarding",
      href: "/dashboard/joining",
      icon: FileUser,
      roles: ["hr"],
    },
    {
      name: "Onboarding",
      href: "/dashboard/employees/add",
      icon: UserPlus,
      roles: ["hr"],
    },

    ...(isTeamReportDesignation(designation)
      ? [
          {
            name: "My Team Report",
            href: "/portal/team-report",
            icon: Users,
            roles: ["ceo", "hr"] as UserRole[],
          },
        ]
      : []),

    {
      name: "Employees",
      icon: Users,
      roles: ["ceo", "hr"],
      children: [
        {
          name: "Employee Directory",
          href: "/dashboard/employees",
          icon: Users,
          roles: ["ceo", "hr"],
        },
        {
          name: "Assign Reporting Manager",
          href: "/dashboard/employees/reporting-managers",
          icon: UserCheck,
          roles: ["hr"],
        },
        {
          name: "Promotions",
          href: "/dashboard/promotions",
          icon: Award,
          roles: ["hr", "ceo"],
        },
        // {
        //   name: "Joining",
        //   href: "/dashboard/employees?status=joining",
        //   icon: UserPlus,
        //   roles: ["hr"],
        // },
      ],
    },

    {
      name: "Approval Hub",
      icon: CheckSquare,
      roles: ["hr"],
      children: [
        {
          name: "Approval",
          href: "/dashboard/approvals?status=pending",
          icon: CheckSquare,
          roles: ["hr"],
        },
        {
          name: "Approval History",
          href: "/dashboard/approvals?status=history",
          icon: ListChecks,
          roles: ["hr"],
        },
      ],
    },

    {
      name: "Attendance & Shifts",
      icon: Clock,
      roles: ["ceo", "hr"],
      children: [
        {
          name: "Attendance",
          href: "/dashboard/attendance",
          icon: CalendarCheck,
          roles: ["ceo", "hr"],
        },
        {
          name: "Reports",
          href: "/dashboard/attendance/reports",
          icon: FileText,
          roles: ["ceo", "hr"],
        },
      ],
    },

    {
      name: "Leave Management",
      href: "/dashboard/leaves",
      icon: CalendarDays,
      roles: ["ceo", "hr"],
    },

    {
      name: "Payroll",
      icon: Banknote,
      roles: ["ceo", "hr"],
      children: [
        {
          name: "Master Data",
          href: "/dashboard/payroll/master-data",
          icon: Database,
          roles: ["ceo", "hr"],
        },
        {
          name: "Individual Data",
          href: "/dashboard/payroll",
          icon: UserRound,
          roles: ["ceo", "hr"],
        },
      ],
    },

    {
      name:
        role === "hr"
          ? "Events & Holiday Calendar"
          : "Projects & Calendars",
      href: "/dashboard/projects",
      icon: role === "hr" ? CalendarDays : Globe,
      roles: ["ceo", "hr"],
    },

    {
      name: "Policies",
      href: "/dashboard/policies",
      icon: ShieldCheck,
      roles: ["ceo", "hr"],
    },
    {
      name: "Settings",
      href: "/dashboard/settings",
      icon: Settings,
      roles: ["ceo", "hr"],
    },
  ];

  // ==========================================
  // EMPLOYEE SIDEBAR
  // ==========================================

  const employeeNavItems: SidebarNavItem[] = [
    {
      name: "Dashboard",
      href: "/portal",
      icon: LayoutDashboard,
      roles: ["employee"],
    },
    {
      name: "My Profile",
      href: "/portal/profile",
      icon: UserCheck,
      roles: ["employee"],
    },
    {
      name: "Attendance",
      href: "/portal/attendance",
      icon: Clock,
      roles: ["employee"],
    },
    {
      name: "Timesheet",
      href: "/portal/timesheet",
      icon: CalendarClock,
      roles: ["employee"],
    },
    ...(isBenchEmployee && role === "employee" && !isBenchManager && !isReportingManager && !isManager
      ? [
          {
            name: "My Tasks",
            href: "/portal/tasks",
            icon: ListTodo,
            roles: ["employee"] as ("employee" | "hr" | "ceo")[],
          },
        ]
      : []),

    ...(isTeamReportDesignation(designation)
      ? [
          {
            name: "My Team Report",
            href: "/portal/team-report",
            icon: Users,
            roles: ["employee"] as UserRole[],
          },
        ]
      : []),

    {
      name: "My Leaves",
      href: "/portal/leaves",
      icon: CalendarDays,
      roles: ["employee"],
    },
    {
      name: "Events",
      href: "/portal/event",
      icon: CalendarHeart,
      roles: ["employee"],
    },
    {
      name: "Compensation",
      href: "/portal/payslips",
      icon: FileText,
      roles: ["employee"],
    },
    {
      name: "Rewards & Recognition",
      href: "/portal/rewards",
      icon: Award,
      roles: ["employee"],
    },
    {
      name: "LMS",
      href: "/portal/lms",
      icon: UserCheck,
      roles: ["employee"],
    },
    {
      name: "Policies",
      href: "/portal/policies",
      icon: ShieldCheck,
      roles: ["employee"],
    },
    {
      name: "My Resignation",
      href: "/portal/resignation",
      icon: FileText,
      roles: ["employee"],
    },
    ...(isReportingManager ||
    isBenchManager ||
    isProjectManager ||
    isManager ||
    isHR
      ? [
          {
            name: "Switch Workspace",
            href: "/workspace",
            icon: ArrowLeft,
            roles: ["employee"] as UserRole[],
          },
        ]
      : []),
  ];

  // ==========================================
  // REPORTING MANAGER MENU
  // ==========================================

// ==========================================
// REPORTING MANAGER MENU
// ==========================================

const reportingManagerNavItems: SidebarNavItem[] = [
  {
    name: "Home",
    href: "/manager",
    icon: LayoutDashboard,
    roles: ["employee"],
  },
  {
    name: "Projects",
    href: "/manager/projects",
    icon: FolderKanban,
    roles: ["employee"],
  },
  {
    name: "Assign Task",
    href: "/manager/assign-task",
    icon: ListChecks,
    roles: ["employee"],
  },
  {
    name: "Attendance & Timesheet",
    href: "/manager/attendance-timesheet",
    icon: GitCompareArrows,
    roles: ["employee"],
  },
  {
    name: "Leaves",
    href: "/manager/leaves",
    icon: CalendarDays,
    roles: ["employee"],
  },
  {
    name: "Team Members",
    href: "/manager/team",
    icon: Users,
    roles: ["employee"],
  },
  {
    name: "Account Settings",
    href: "/manager/settings",
    icon: Settings,
    roles: ["employee"],
  },
  {
    name: "Switch Workspace",
    href: "/workspace",
    icon: ArrowLeft,
    roles: ["employee"],
  },
];

  // ==========================================
  // BENCH MANAGER MENU
  // ==========================================

  const benchManagerNavItems: SidebarNavItem[] = [
    { name: "Dashboard", href: "/bench-workspace", icon: LayoutDashboard, roles: ["employee"] },
    { name: "Bench Employees", href: "/bench-workspace/employees", icon: Users, roles: ["employee"] },
    { name: "Employee Bench Duration", href: "/bench-workspace/bench-aging", icon: Clock, roles: ["employee"] },
    { name: "Attendance & Timesheet", href: "/bench-workspace/attendance-timesheet", icon: GitCompareArrows, roles: ["employee"] },
    { name: "Technical Tasks", href: "/bench-workspace/tasks", icon: ListTodo, roles: ["employee"] },
    { name: "Skills & Readiness", href: "/bench-workspace/skills-readiness", icon: BadgeCheck, roles: ["employee"] },
    { name: "Resource Requests", href: "/bench-workspace/resource-requests", icon: FolderKanban, roles: ["employee"] },
    { name: "Allocations", href: "/bench-workspace/allocations", icon: Briefcase, roles: ["employee"] },
    { name: "Leave & WFH", href: "/bench-workspace/leaves", icon: Plane, roles: ["employee"] },
    { name: "Performance Reviews", href: "/bench-workspace/reviews", icon: ClipboardList, roles: ["employee"] },
    { name: "Switch Workspace", href: "/workspace", icon: ArrowLeft, roles: ["employee"] },
  ];

  // ==========================================
  // PROJECT MANAGER MENU
  // ==========================================

  const projectManagerNavItems: SidebarNavItem[] = [
    {
      name: "Dashboard",
      href: "/manager-workspace",
      icon: LayoutDashboard,
      roles: ["employee"],
    },
    {
      name: "Projects",
      href: "/manager-workspace/projects",
      icon: FolderKanban,
      roles: ["employee"],
    },
    {
      name: "Project Assignments",
      href: "/manager-workspace/assignments",
      icon: GitCompareArrows,
      roles: ["employee"],
    },
    {
      name: "Reporting Managers",
      href: "/manager-workspace/reporting-managers",
      icon: UserCheck,
      roles: ["employee"],
    },
    {
      name: "Project Employees",
      href: "/manager-workspace/employees",
      icon: Users,
      roles: ["employee"],
    },
    {
    name: "Reporting Manager Attendance",
    href: "/manager-workspace/attendance-timesheet",
    icon: CalendarCheck,
    roles: ["employee"],
  },
  {
      name: "Leave & WFH Approvals",
      href: "/manager-workspace/leave&wfhapproval",
      icon: CheckSquare,
      roles: ["employee"],
    },
    // {
    //   name: "Task Management",
    //   href: "/manager-workspace/tasks",
    //   icon: ListTodo,
    //   roles: ["employee"],
    // },
    // {
    //   name: "Kanban Board",
    //   href: "/manager-workspace/kanban",
    //   icon: LayoutGrid,
    //   roles: ["employee"],
    // },
    // {
    //   name: "Project Calendar",
    //   href: "/manager-workspace/calendar",
    //   icon: CalendarDays,
    //   roles: ["employee"],
    // },
    {
      name: "Project Reports",
      href: "/manager-workspace/reports",
      icon: FileText,
      roles: ["employee"],
    },
    {
      name: "Account Settings",
      href: "/manager-workspace/settings",
      icon: Settings,
      roles: ["employee"],
    },
    {
      name: "Switch Workspace",
      href: "/workspace",
      icon: ArrowLeft,
      roles: ["employee"],
    },
  ];

  // ==========================================
  // VISIBLE SIDEBAR ITEMS
  // ==========================================

  const unavailableAwsRoutes = new Set([
    "/manager/assign-task",
    "/manager/leaves",
    "/manager-workspace/attendance-timesheet",
    "/manager-workspace/leave&wfhapproval",
    "/manager-workspace/reports",
    "/manager-workspace/settings",
  ]);

  const visibleItems: SidebarNavItem[] = (
    role === "employee"
      ? restrictedResignedAccess
        ? employeeNavItems.filter((item) =>
            ["My Profile", "Compensation"].includes(item.name)
          )
        : isProjectManager || isProjectManagerRoute
          ? projectManagerNavItems
          : isBenchManagerRoute
            ? benchManagerNavItems
            : isManagerRoute
              ? reportingManagerNavItems
              : employeeNavItems
      : adminNavItems
  ).filter((item) =>
    item.roles.includes(role) &&
    (!item.href || !unavailableAwsRoutes.has(item.href))
  );

  // ==========================================
  // ACTIVE ROUTE CHECK
  // ==========================================

  const isPathActive = (href?: string): boolean => {
    if (!href) return false;

    const [path, query] = href.split("?");

    if (pathname !== path) return false;

    if (!query) {
      if (
        path === "/dashboard/employees" ||
        path === "/dashboard/approvals"
      ) {
        return !searchParams.has("status");
      }

      return searchParams.toString() === "";
    }

    const expectedParams = new URLSearchParams(query);

    for (const [key, value] of expectedParams.entries()) {
      if (searchParams.get(key) !== value) {
        return false;
      }
    }

    return true;
  };

  const hasActiveChild = (item: SidebarNavItem): boolean =>
    (item.href ? isPathActive(item.href) : false) ||
    (item.children?.some(hasActiveChild) ?? false);

  // ==========================================
  // RENDER NAVIGATION ITEMS
  // ==========================================

  const renderNavItem = (
    item: SidebarNavItem,
    level = 0
  ) => {
    const children =
      item.children?.filter((child) =>
        child.roles.includes(role) &&
        (!child.href || !unavailableAwsRoutes.has(child.href))
      ) ?? [];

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
              if (isCollapsed) {
                setIsCollapsed(false);
                return;
              }

              toggleMenu(item.name);
            }}
            title={isCollapsed ? item.name : undefined}
            aria-expanded={isOpen}
            className={`flex w-full items-center rounded-lg py-2.5 transition-all ${
              isCollapsed
                ? "justify-center px-2"
                : "gap-3 px-3"
            } ${
              isActive
                ? "bg-slate-800 text-white"
                : "text-slate-300 hover:bg-slate-800 hover:text-white"
            }`}
          >
            <Icon className="h-4 w-4 shrink-0 text-slate-400" />

            <span
              className={
                isCollapsed
                  ? "sr-only"
                  : "flex-1 text-left text-sm"
              }
            >
              {item.name}
            </span>

            {!isCollapsed &&
              (isOpen ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              ))}
          </button>

          {!isCollapsed && isOpen && (
            <div className="ml-4 mt-1 space-y-1 border-l border-slate-700 pl-2">
              {children.map((child) =>
                renderNavItem(child, level + 1)
              )}
            </div>
          )}
        </div>
      );
    }

    return (
      <Link
        key={`${level}-${item.name}`}
        href={item.href ?? "#"}
        onClick={() => onMobileClose?.()}
        title={isCollapsed ? item.name : undefined}
        aria-current={isActive ? "page" : undefined}
        className={`flex w-full min-w-0 items-center rounded-lg py-2.5 transition-all ${
          isCollapsed
            ? "justify-center px-2"
            : "gap-3 px-3"
        } ${
          isActive
            ? "bg-indigo-600 font-medium text-white shadow-sm"
            : "text-slate-300 hover:bg-slate-800 hover:text-white"
        }`}
      >
        <Icon className="h-4 w-4 shrink-0" />

        <span
          className={
            isCollapsed
              ? "sr-only"
              : "min-w-0 text-sm"
          }
        >
          {item.name}
        </span>
      </Link>
    );
  };

  // ==========================================
  // SIDEBAR UI
  // ==========================================

  return (
    <>
      {/* MOBILE BACKDROP */}

      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={onMobileClose}
          className="fixed inset-0 z-40 bg-slate-950/50 md:hidden"
        />
      )}

      {/* SIDEBAR */}

      <aside
        id="app-sidebar"
        aria-label="Main navigation"
        className={`
          fixed inset-y-0 left-0 z-50
          flex h-dvh w-72 min-h-0 flex-col
          overflow-hidden bg-slate-900 text-white shadow-xl
          transition-transform duration-300 ease-in-out

          md:relative md:inset-auto md:z-20
          md:h-dvh md:flex-none md:shrink-0
          md:translate-x-0 md:shadow-none
          md:transition-[width]

          ${
            mobileOpen
              ? "translate-x-0"
              : "-translate-x-full"
          }

          ${
            isCollapsed
              ? "md:w-[72px]"
              : "md:w-[256px]"
          }
        `}
      >
        {/* LOGO AND HEADER */}

        <div
          className={`flex min-h-[84px] shrink-0 items-center border-b border-slate-800 p-4 sm:p-5 ${
            isCollapsed
              ? "justify-center"
              : "flex-col items-start justify-center gap-1.5"
          }`}
        >
          <div
            className={`shrink-0 rounded-md bg-white ${
              isCollapsed ? "p-1" : "px-2 py-1"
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
                width: isCollapsed ? "36px" : "188px",
                height: "auto",
              }}
            />
          </div>

          <div className={isCollapsed ? "hidden" : "w-full min-w-0"}>
            <span className="block w-full truncate text-center text-[10px] font-medium uppercase tracking-wide text-slate-400">
              {role === "employee"
                ? isProjectManager || isProjectManagerRoute
                  ? "Project Manager Portal"
                  : isBenchManager
                    ? "Bench Manager Portal"
                    : isReportingManager
                      ? "Reporting Manager Portal"
                      : "Employee Portal"
                : `${role?.toUpperCase() || "USER"} Workspace`}
            </span>
          </div>
        </div>

        {/* NAVIGATION MENU */}

        <div className="dashboard-sidebar-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 py-4">
          <div className="space-y-1">
            {visibleItems.map((item) => renderNavItem(item))}
          </div>
        </div>

        {/* SIDEBAR FOOTER */}

        <div className="shrink-0 border-t border-slate-800 p-3">
          <div
            className={`flex items-center ${
              isCollapsed
                ? "flex-col gap-2"
                : "gap-2"
            }`}
          >
            {/* COLLAPSE BUTTON */}

            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={
                isCollapsed
                  ? "Expand sidebar"
                  : "Collapse sidebar"
              }
              title={
                isCollapsed
                  ? "Expand sidebar"
                  : "Collapse sidebar"
              }
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white md:inline-flex"
            >
              {isCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>

            {/* LOGOUT */}

            <button
              type="button"
              onClick={handleLogout}
              title={isCollapsed ? "Sign Out" : undefined}
              className={`flex min-w-0 items-center rounded-lg py-2 text-left text-slate-300 transition-colors hover:bg-slate-800 hover:text-white ${
                isCollapsed
                  ? "justify-center px-2"
                  : "flex-1 justify-start gap-3 px-3"
              }`}
            >
              <LogOut className="h-4 w-4 shrink-0 text-slate-400" />

              <span
                className={
                  isCollapsed
                    ? "sr-only"
                    : "text-sm font-medium leading-none"
                }
              >
                Sign Out
              </span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}

export default function Sidebar(props: SidebarProps) {
  return (
    <Suspense fallback={null}>
      <SidebarContent {...props} />
    </Suspense>
  );
}
