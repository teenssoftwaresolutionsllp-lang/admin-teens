"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import Image from "next/image";
import { createClient as createSupabaseBrowserClient } from "@/lib/supabase-browser";
import {
  Bell,
  Menu,
  CheckCheck,
  BellRing,
  RefreshCw,
  AlertCircle,
  Megaphone,
  UserRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Profile } from "@/lib/types";

interface HeaderProps {
  profile: Profile;
  onMenuClick: () => void;
}

interface NotificationItem {
  id: number | string;
  title: string;
  message: string;
  type?: string;
  time?: string;
  created_at?: string;
  read?: boolean;
}

type NotificationFetchResult =
  | { unauthorized: true }
  | { unauthorized: false; notifications: NotificationItem[] };

export default function Header({ profile, onMenuClick }: HeaderProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const isProjectManager =
    profile.role === "employee" &&
    (pathname === "/manager-workspace" ||
      pathname.startsWith("/manager-workspace/"));

  const isReportingManager =
    profile.role === "employee" &&
    !isProjectManager &&
    (pathname === "/manager" || pathname.startsWith("/manager/"));

  const isHrWorkspace =
    pathname === "/hr-workspace" || pathname.startsWith("/hr-workspace/");

  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notificationBuzz, setNotificationBuzz] = useState(false);
  const [loadingNotifications, setLoadingNotifications] = useState(true);
  const [notificationError, setNotificationError] = useState("");
  const [avatarUrl, setAvatarUrl] = useState(profile.avatar_url || "");

  const notificationRef = useRef<HTMLDivElement>(null);
  const notificationsSnapshotRef = useRef<NotificationItem[]>([]);
  const hasNotificationsSnapshotRef = useRef(false);
  const notificationAudioContextRef = useRef<AudioContext | null>(null);
  const notificationBuzzTimeoutRef = useRef<number | null>(null);

  const triggerNotificationBuzz = useCallback(() => {
    setNotificationBuzz(false);
    window.requestAnimationFrame(() => setNotificationBuzz(true));

    if (notificationBuzzTimeoutRef.current !== null) {
      window.clearTimeout(notificationBuzzTimeoutRef.current);
    }

    notificationBuzzTimeoutRef.current = window.setTimeout(() => {
      setNotificationBuzz(false);
      notificationBuzzTimeoutRef.current = null;
    }, 700);
  }, []);

  useEffect(
    () => () => {
      if (notificationBuzzTimeoutRef.current !== null) {
        window.clearTimeout(notificationBuzzTimeoutRef.current);
      }
    },
    []
  );

  const applyNotificationSnapshot = useCallback(
    (nextNotifications: NotificationItem[]) => {
      const previousIds = new Set(
        notificationsSnapshotRef.current.map((notification) => notification.id)
      );
      const hasNewUnreadNotification =
        hasNotificationsSnapshotRef.current &&
        nextNotifications.some(
          (notification) =>
            !notification.read && !previousIds.has(notification.id)
        );

      notificationsSnapshotRef.current = nextNotifications;
      hasNotificationsSnapshotRef.current = true;
      setNotifications(nextNotifications);

      if (hasNewUnreadNotification) {
        triggerNotificationBuzz();
      }

      const audioContext = notificationAudioContextRef.current;
      if (hasNewUnreadNotification && audioContext?.state === "running") {
        const now = audioContext.currentTime;
        const oscillator = audioContext.createOscillator();
        const volume = audioContext.createGain();

        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(660, now);
        volume.gain.setValueAtTime(0.0001, now);
        volume.gain.exponentialRampToValueAtTime(0.025, now + 0.015);
        volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
        oscillator.connect(volume);
        volume.connect(audioContext.destination);
        oscillator.start(now);
        oscillator.stop(now + 0.125);
      }
    },
    [triggerNotificationBuzz]
  );

  const unreadCount = notifications.filter(
    (notification) => !notification.read
  ).length;

  useEffect(() => {
    const unlockNotificationSound = () => {
      if (!notificationAudioContextRef.current && window.AudioContext) {
        notificationAudioContextRef.current = new window.AudioContext();
      }

      const audioContext = notificationAudioContextRef.current;
      if (!audioContext || audioContext.state === "running") {
        document.removeEventListener("pointerdown", unlockNotificationSound);
        document.removeEventListener("keydown", unlockNotificationSound);
        return;
      }

      void audioContext
        .resume()
        .then(() => {
          if (audioContext.state === "running") {
            document.removeEventListener("pointerdown", unlockNotificationSound);
            document.removeEventListener("keydown", unlockNotificationSound);
          }
        })
        .catch((error: unknown) => {
          console.warn("Unable to enable notification sound:", error);
        });
    };

    document.addEventListener("pointerdown", unlockNotificationSound);
    document.addEventListener("keydown", unlockNotificationSound);

    return () => {
      document.removeEventListener("pointerdown", unlockNotificationSound);
      document.removeEventListener("keydown", unlockNotificationSound);
    };
  }, []);

  const getPageTitle = () => {
    // PROJECT MANAGER PAGES
    if (pathname === "/project-manager") return "Project Manager Dashboard";
    if (pathname === "/project-manager/projects") return "Projects";
    if (pathname === "/project-manager/assignments")
      return "Project Assignments";
    if (pathname === "/project-manager/reporting-managers")
      return "Reporting Managers";
    if (pathname === "/project-manager/employees") return "Project Employees";
    if (pathname === "/project-manager/tasks") return "Task Management";
    if (pathname === "/project-manager/kanban") return "Kanban Board";
    if (pathname === "/project-manager/calendar") return "Project Calendar";
    if (pathname === "/project-manager/reports") return "Project Reports";
    if (pathname === "/project-manager/settings") return "Account Settings";

    // REPORTING MANAGER PAGES
    if (pathname === "/manager") return "Reporting Manager Dashboard";
    if (pathname === "/manager/projects") return "My Projects";
    if (pathname === "/manager/tasks") return "My Tasks";
    if (pathname === "/manager/kanban") return "Kanban Desk";
    if (pathname === "/manager/messages") return "Messages";
    if (pathname === "/manager/calendar") return "Team Calendar";

    if (pathname === "/manager/attendance-timesheet") {
      return "Attendance & Timesheet";
    }

    if (pathname === "/manager/team") return "Team Members";
    if (pathname === "/manager/settings") return "Account Settings";

    // CEO / HR PAGES
    if (pathname === "/dashboard") {
      return profile.role === "ceo"
        ? "Executive CEO Overview"
        : "HR Operations Dashboard";
    }

    if (pathname === "/dashboard/employees") return "Employee Directory";

    if (
      pathname === "/dashboard/employees/add" ||
      pathname === "/dashboard/employees/new"
    ) {
      return "Onboarding";
    }

    if (pathname === "/dashboard/employees/reporting-managers") {
      return "Assign Reporting Manager";
    }

    if (pathname.includes("/dashboard/employees/")) {
      return "Employee Profile Details";
    }

    if (pathname === "/dashboard/approvals") return "Approvals Hub";

    if (pathname === "/dashboard/attendance") {
      return "Organization Attendance & Shifts";
    }

    if (pathname === "/dashboard/leaves") {
      return "Leave Policy & Balances";
    }

    if (pathname === "/dashboard/payroll/master-data") {
      return "Payroll Master Register";
    }

    if (pathname === "/dashboard/payroll") {
      return "Payroll & Salary Processing";
    }

    if (pathname === "/dashboard/projects") {
      return "Company Events & Announcements - Holiday Calendars";
    }

    // EMPLOYEE PAGES
    if (pathname === "/portal/profile") return "My Employee Profile";
    if (pathname === "/portal/attendance") return "Attendance";
    if (pathname === "/portal/timesheet") return "My Timesheet";
    if (pathname === "/portal/team-report") return "My Team Report";

    if (pathname === "/portal/leaves") {
      return searchParams.get("view") === "apply"
        ? "Apply Leave"
        : "My Leaves";
    }

    if (pathname === "/portal/payslips") return "My Salary & Payslips";

    return "Teens Software Portal";
  };

  const getRoleBadge = (role: string) => {
    if (isProjectManager) {
      return {
        label: "Project Manager",
        color: "bg-indigo-100 text-indigo-800",
      };
    }

    if (isReportingManager) {
      return {
        label: "Reporting Manager",
        color: "bg-purple-100 text-purple-800",
      };
    }

    if (role === "ceo") {
      return {
        label: "CEO / Executive",
        color: "bg-purple-100 text-purple-800",
      };
    }

    if (role === "hr") {
      return {
        label: "HR Administrator",
        color: "bg-indigo-100 text-indigo-800",
      };
    }

    return {
      label: "Employee",
      color: "bg-emerald-100 text-emerald-800",
    };
  };

  const getInitials = (name: string) =>
    name
      ? name
          .split(" ")
          .map((part) => part[0])
          .join("")
          .toUpperCase()
          .substring(0, 2)
      : "U";

  const getNotificationTitleColor = (title: string, type?: string) => {
    if (type?.toLowerCase() === "announcement") return "text-red-700";
    if (/reject/i.test(title)) return "text-red-600";
    if (/approv/i.test(title)) return "text-green-600";
    if (/pending|submitted/i.test(title)) return "text-amber-600";

    return "text-slate-800";
  };

  // PROFILE PHOTO SYNCHRONIZATION

  useEffect(() => {
    const syncAvatar = () => {
      try {
        const savedAvatar = localStorage.getItem("profile-avatar-url");
        setAvatarUrl(profile.avatar_url || savedAvatar || "");
      } catch {
        setAvatarUrl(profile.avatar_url || "");
      }
    };

    syncAvatar();

    const handlePhotoUpdate = (event: Event) => {
      const customEvent = event as CustomEvent<{
        avatarUrl?: string;
        profile_photo_url?: string;
        avatar_url?: string;
      }>;

      const updatedUrl =
        customEvent.detail?.avatarUrl ??
        customEvent.detail?.profile_photo_url ??
        customEvent.detail?.avatar_url;

      if (updatedUrl) {
        setAvatarUrl(updatedUrl);
      } else {
        syncAvatar();
      }
    };

    window.addEventListener("profile-photo-updated", handlePhotoUpdate);
    window.addEventListener("employee-profile-photo", handlePhotoUpdate);
    window.addEventListener(
      "employee-profile-photo-updated",
      handlePhotoUpdate
    );
    window.addEventListener("storage", syncAvatar);

    return () => {
      window.removeEventListener("profile-photo-updated", handlePhotoUpdate);
      window.removeEventListener("employee-profile-photo", handlePhotoUpdate);
      window.removeEventListener(
        "employee-profile-photo-updated",
        handlePhotoUpdate
      );
      window.removeEventListener("storage", syncAvatar);
    };
  }, [profile.avatar_url]);

  // FETCH NOTIFICATIONS

  const fetchNotifications = useCallback(
    async (): Promise<NotificationFetchResult> => {
      const response = await fetch("/api/notifications", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
        },
      });

      if (response.status === 401) {
        return { unauthorized: true };
      }

      const contentType = response.headers.get("content-type") || "";

      if (!contentType.toLowerCase().includes("application/json")) {
        const responseText = await response.text();

        console.error("Notifications API returned unexpected content:", {
          status: response.status,
          url: response.url,
          redirected: response.redirected,
          contentType,
          response: responseText.substring(0, 1000),
        });

        throw new Error(`Notifications API error: HTTP ${response.status}.`);
      }

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error ||
            data.message ||
            `Failed to load notifications. Status: ${response.status}`
        );
      }

      const items: NotificationItem[] = Array.isArray(data.notifications)
        ? data.notifications
        : [];

      return {
        unauthorized: false,
        notifications: items.map((item) => ({
          id: item.id,
          title: item.title || "Notification",
          message: item.message || "",
          type: item.type || "general",
          time: item.time,
          created_at: item.created_at,
          read: Boolean(item.read),
        })),
      };
    },
    []
  );

  const refreshNotifications = useCallback(async () => {
    setLoadingNotifications(true);

    try {
      const result = await fetchNotifications();

      if (result.unauthorized) {
        setNotificationError(
          "Notifications could not be loaded because your session could not be verified. Your current page remains open."
        );
        return;
      }

      applyNotificationSnapshot(result.notifications);
      setNotificationError("");
    } catch (error) {
      const message =
        error instanceof TypeError
          ? "Unable to connect to notifications. Check your connection and try again."
          : error instanceof Error
            ? error.message
            : "Unable to load notifications.";

      console.warn("Notifications request failed:", message);
      setNotificationError(message);
    } finally {
      setLoadingNotifications(false);
    }
  }, [applyNotificationSnapshot, fetchNotifications]);

  // AUTOMATIC NOTIFICATION REFRESH

  // Use realtime for immediate updates and polling as a fallback.
  useEffect(() => {
    let cancelled = false;
    const supabase = createSupabaseBrowserClient();

    const loadInitialNotifications = async () => {
      try {
        const result = await fetchNotifications();

        if (!cancelled) {
          if (result.unauthorized) {
            setNotificationError(
              "Notifications could not be loaded because your session could not be verified. Your current page remains open."
            );
          } else {
            applyNotificationSnapshot(result.notifications);
            setNotificationError("");
          }
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Failed to fetch notifications:", error);
          setNotificationError(
            error instanceof Error
              ? error.message
              : "Unable to load notifications."
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingNotifications(false);
        }
      }
    };

    void loadInitialNotifications();

    const channel = supabase
      .channel("header-notifications-realtime")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
        },
        () => {
          void refreshNotifications();
        }
      )
      .subscribe();

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshNotifications();
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshNotifications();
      }
    }, 30 * 1000);

    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      void supabase.removeChannel(channel);
    };
  }, [applyNotificationSnapshot, fetchNotifications, refreshNotifications]);

  // CLOSE NOTIFICATION POPUP

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        notificationRef.current &&
        !notificationRef.current.contains(event.target as Node)
      ) {
        setNotificationsOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setNotificationsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  const toggleNotifications = () => {
    const nextOpen = !notificationsOpen;

    setNotificationsOpen(nextOpen);

    if (nextOpen) {
      void refreshNotifications();
    }
  };

  // MARK SINGLE NOTIFICATION AS READ

  const markNotificationAsRead = async (
    notificationId: number | string
  ) => {
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Failed to mark notification as read."
        );
      }

      setNotifications((previous) =>
        previous.map((notification) =>
          notification.id === notificationId
            ? { ...notification, read: true }
            : notification
        )
      );
    } catch (error) {
      console.error("Mark notification as read failed:", error);

      setNotificationError(
        error instanceof Error
          ? error.message
          : "Unable to update notification."
      );
    }
  };

  // NOTIFICATION CATEGORY COLORS

  const getNotificationCategoryStyle = (type?: string) => {
    const category = (type || "").toLowerCase();

    if (category === "announcement") {
      return "bg-red-100 text-red-700";
    }

    if (category.includes("leave")) return "bg-emerald-100 text-emerald-700";
    if (category.includes("attendance")) return "bg-sky-100 text-sky-700";
    if (category.includes("pay")) return "bg-violet-100 text-violet-700";
    if (category.includes("resign")) return "bg-orange-100 text-orange-700";

    if (category.includes("profile") || category.includes("document")) {
      return "bg-cyan-100 text-cyan-700";
    }

    return "bg-indigo-100 text-indigo-600";
  };

  // MARK ALL NOTIFICATIONS AS READ

  const markAllAsRead = async () => {
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        cache: "no-store",
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Failed to mark notifications as read."
        );
      }

      setNotifications((previous) =>
        previous.map((notification) => ({
          ...notification,
          read: true,
        }))
      );
    } catch (error) {
      console.error("Mark all notifications as read failed:", error);
    }
  };

  // NOTIFICATION TIME

  const formatNotificationTime = (notification: NotificationItem) => {
    const value = notification.time || notification.created_at;

    if (!value) return "";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return value;

    return date.toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const getNotificationHref = (notification: NotificationItem) => {
    const type = notification.type?.toLowerCase() || "";
    const content =
      `${notification.title} ${notification.message}`.toLowerCase();
    const isEmployee = profile.role === "employee";
    const isHr = profile.role === "hr" || profile.role === "ceo";
    const roleHome = isEmployee
      ? isHrWorkspace
        ? "/hr-workspace"
        : isProjectManager
        ? "/manager-workspace/attendance-timesheet"
        : isReportingManager
          ? "/manager"
          : "/portal"
      : "/dashboard";

    if (type === "announcement" || content.includes("announcement")) {
      if (isHrWorkspace) return "/hr-workspace/projects";
      if (isProjectManager) return "/manager-workspace/calendar";
      if (isEmployee) return "/portal#company-events";
      return isHr ? "/dashboard/projects" : roleHome;
    }

    if (type === "bench_manager_leave") {
      return "/bench-workspace/leaves";
    }

    if (type === "bench_manager_wfh") {
      return "/bench-workspace/attendance-timesheet";
    }

    if (type === "resource_request") {
      return "/bench-workspace/resource-requests";
    }

    if (type === "project_manager_leave") {
      return "/manager-workspace/attendance-timesheet";
    }

    if (type === "manager_leave") {
      return isHrWorkspace
        ? "/hr-workspace/approvals?status=pending"
        : isProjectManager
          ? "/manager-workspace/attendance-timesheet"
          : isReportingManager
            ? "/manager/leaves"
            : isEmployee
              ? "/portal/leaves"
              : "/dashboard/approvals?status=pending";
    }
    if (type === "timesheet_submitted") {
      return isHrWorkspace
        ? "/hr-workspace/attendance"
        : isProjectManager
          ? "/manager-workspace/tasks"
          : isReportingManager
            ? "/manager/attendance-timesheet"
            : isEmployee
              ? "/portal/timesheet"
              : "/dashboard/attendance";
    }
    if (
      type === "manager_assignment" ||
      type === "manager_unassignment"
    ) {
      return isHrWorkspace
        ? "/hr-workspace/employees/reporting-managers"
        : isHr
          ? "/dashboard/employees/reporting-managers"
          : isProjectManager
            ? "/manager-workspace/assignments"
            : isReportingManager
              ? "/manager/team"
              : "/portal/team-report";
    }

    if (type.includes("leave") || content.includes("leave")) {
      return isHrWorkspace
        ? "/hr-workspace/approvals?status=pending"
        : isProjectManager
          ? "/manager-workspace/attendance-timesheet"
          : isReportingManager
            ? "/manager/leaves"
            : isEmployee
              ? "/portal/leaves"
              : "/dashboard/approvals?status=pending";
    }

    if (
      type.includes("wfh") ||
      content.includes("work from home") ||
      content.includes("work-from-home") ||
      /\bwfh\b/.test(content)
    ) {
      return isHrWorkspace
        ? "/hr-workspace/attendance"
        : isProjectManager || type === "project_manager_wfh"
          ? "/manager-workspace/attendance-timesheet"
          : pathname.startsWith("/bench-workspace")
            ? "/bench-workspace/attendance-timesheet"
            : isReportingManager || type === "manager_wfh"
              ? "/manager/attendance-timesheet"
              : isEmployee
                ? "/portal/attendance"
                : "/dashboard/attendance";
    }

    if (type.includes("resignation") || content.includes("resignation")) {
      return isHrWorkspace
        ? "/hr-workspace/approvals?status=pending"
        : isEmployee
          ? "/portal/resignation"
          : "/dashboard/approvals?status=pending";
    }

    if (type.includes("profile")) {
      return isHrWorkspace
        ? "/hr-workspace/approvals?status=pending"
        : isEmployee
          ? "/portal/profile"
          : "/dashboard/approvals?status=pending";
    }

    if (type.includes("promotion")) {
      return isHrWorkspace
        ? "/hr-workspace/employees"
        : isEmployee
          ? "/portal/profile"
          : "/dashboard/promotions";
    }

    if (type.includes("payslip")) {
      return isHrWorkspace
        ? "/hr-workspace/payroll"
        : isEmployee
          ? "/portal/payslips"
          : "/dashboard/payroll";
    }

    if (
      type.includes("attendance") ||
      type.includes("timesheet")
    ) {
      return isHrWorkspace
        ? "/hr-workspace/attendance"
        : isReportingManager
          ? "/manager/attendance-timesheet"
          : isProjectManager
            ? "/manager-workspace/tasks"
            : isEmployee
              ? type.includes("timesheet")
                ? "/portal/timesheet"
                : "/portal/attendance"
              : "/dashboard/attendance";
    }

    if (type.includes("joining") || type.includes("document")) {
      return isHrWorkspace
        ? "/hr-workspace/onboarding"
        : isEmployee
          ? "/portal/profile"
          : "/dashboard/joining";
    }

    if (type.includes("holiday")) {
      return isHrWorkspace
        ? "/hr-workspace/projects"
        : isProjectManager
          ? "/manager-workspace/calendar"
          : isEmployee
            ? "/portal/event"
            : "/dashboard/projects";
    }

    return roleHome;
  };

  const badge = getRoleBadge(profile.role);

  // PROFILE DESTINATION

  const profileHref = isProjectManager
    ? "/project-manager/settings"
    : isReportingManager
      ? "/portal/profile"
      : profile.role === "employee"
        ? "/portal/profile"
        : "/dashboard";

  // HEADER UI

  return (
    <header className="sticky top-0 z-30 flex h-16 w-full min-w-0 flex-shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:px-5 lg:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
        <button
          type="button"
          aria-label="Open navigation menu"
          aria-controls="app-sidebar"
          aria-expanded={false}
          onClick={onMenuClick}
          className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 md:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0">
          <h1 className="min-w-0 truncate text-sm font-bold leading-tight tracking-tight text-slate-900 sm:text-lg lg:text-xl">
            {getPageTitle()}
          </h1>

          {(isProjectManager || isReportingManager) && (
            <p className="mt-0.5 hidden text-[10px] font-medium tracking-wide text-slate-400 sm:block">
              {isProjectManager
                ? "PROJECT MANAGEMENT WORKSPACE"
                : "REPORTING MANAGEMENT WORKSPACE"}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-shrink-0 items-center gap-2 sm:gap-4">
        <div className="relative" ref={notificationRef}>
          <button
            type="button"
            aria-label="Open notifications"
            aria-expanded={notificationsOpen}
            onClick={toggleNotifications}
            className="relative flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-indigo-600 sm:h-10 sm:w-10"
          >
            <Bell
              className={`h-5 w-5 ${
                notificationBuzz ? "animate-notification-buzz" : ""
              }`}
            />

            {unreadCount > 0 && (
              <span
                className={`absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-red-500 px-1 text-[10px] font-bold text-white ${
                  notificationBuzz ? "animate-notification-pulse" : ""
                }`}
              >
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </button>

          {notificationsOpen && (
            <div className="fixed left-3 right-3 top-[72px] z-[100] flex max-h-[min(75dvh,600px)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl sm:absolute sm:left-auto sm:right-0 sm:top-12 sm:w-[380px]">
              <div className="flex flex-shrink-0 items-center justify-between border-b border-slate-100 px-3 py-3 sm:px-4">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900">
                    Notifications
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {unreadCount} unread
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="Refresh notifications"
                    aria-label="Refresh notifications"
                    onClick={() => void refreshNotifications()}
                    disabled={loadingNotifications}
                    className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-indigo-600 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${
                        loadingNotifications ? "animate-spin" : ""
                      }`}
                    />
                  </button>

                  {unreadCount > 0 && (
                    <button
                      type="button"
                      title="Mark all as read"
                      aria-label="Mark all notifications as read"
                      onClick={markAllAsRead}
                      className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
                    >
                      <CheckCheck className="h-4 w-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label="Close notifications"
                    onClick={() => setNotificationsOpen(false)}
                    className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-red-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {loadingNotifications && notifications.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-slate-500">
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    Loading notifications...
                  </div>
                ) : notificationError && notifications.length === 0 ? (
                  <div className="px-4 py-6 text-center">
                    <AlertCircle className="mx-auto mb-2 h-7 w-7 text-amber-500" />
                    <p className="text-sm font-medium text-slate-700">
                      Unable to load notifications
                    </p>
                    <p className="mt-1 break-words text-xs text-slate-500">
                      {notificationError}
                    </p>
                    <button
                      type="button"
                      onClick={() => void refreshNotifications()}
                      className="mt-3 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      Try again
                    </button>
                  </div>
                ) : notifications.length === 0 ? (
                  <div className="px-4 py-10 text-center">
                    <BellRing className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-700">
                      No notifications yet
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      HR leave and attendance request updates will appear here.
                    </p>
                    {notificationError && (
                      <p className="mt-2 break-words text-xs text-amber-600">
                        {notificationError}
                      </p>
                    )}
                  </div>
                ) : (
                  notifications.map((notification) => (
                    <div
                      key={notification.id}
                      className={`border-b border-slate-100 px-3 py-3 last:border-b-0 sm:px-4 ${
                        notification.read ? "bg-white" : "bg-indigo-50/60"
                      }`}
                    >
                      <div className="flex items-start gap-2 sm:gap-3">
                        <Link
                          href={getNotificationHref(notification)}
                          aria-label={`Open notification: ${notification.title}`}
                          onClick={() => {
                            setNotificationsOpen(false);
                            if (!notification.read) {
                              void markNotificationAsRead(notification.id);
                            }
                          }}
                          className="group flex min-w-0 flex-1 items-start gap-2 sm:gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                        >
                          <span
                            className={`mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${getNotificationCategoryStyle(
                              notification.type
                            )}`}
                          >
                            {notification.type?.toLowerCase() ===
                            "announcement" ? (
                              <Megaphone className="h-4 w-4" />
                            ) : (
                              <BellRing className="h-4 w-4" />
                            )}
                          </span>

                          <span className="min-w-0 flex-1">
                            <span
                              className={`block break-words text-sm font-semibold group-hover:underline ${getNotificationTitleColor(
                                notification.title,
                                notification.type
                              )}`}
                            >
                              {notification.title}
                            </span>

                            <span className="mt-1 block whitespace-pre-wrap break-words text-xs leading-5 text-slate-600">
                              {notification.message}
                            </span>

                            {formatNotificationTime(notification) && (
                              <span className="mt-1.5 block text-[11px] text-slate-400">
                                {formatNotificationTime(notification)}
                              </span>
                            )}
                          </span>
                        </Link>

                        {!notification.read && (
                          <div className="flex flex-shrink-0 items-center gap-1">
                            <span
                              className="mt-1.5 h-2 w-2 rounded-full bg-indigo-600"
                              title="Unread"
                            />
                            <button
                              type="button"
                              title="Mark as read"
                              aria-label={`Mark ${notification.title} as read`}
                              onClick={() =>
                                void markNotificationAsRead(notification.id)
                              }
                              className="rounded-md p-1.5 text-slate-400 transition hover:bg-white hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                            >
                              <CheckCheck className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="flex-shrink-0 border-t border-slate-100 bg-slate-50 px-4 py-2">
                <p className="text-center text-[11px] text-slate-500">
                  Teens Software Portal
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="flex min-w-0 items-center gap-2 border-l border-slate-200 pl-2 sm:gap-3 sm:pl-4 lg:pl-5">
          <div className="hidden min-w-0 text-right sm:block">
            <p className="mb-1 max-w-[150px] truncate text-xs font-semibold leading-none text-slate-900 lg:text-sm">
              {profile.full_name || profile.email}
            </p>

            <span
              className={`inline-block max-w-[150px] truncate rounded-full px-2 py-0.5 text-[10px] font-medium sm:text-[11px] ${badge.color}`}
            >
              {badge.label}
            </span>
          </div>

          <Link
            href={profileHref}
            title="View profile"
            aria-label="View profile"
            className="flex-shrink-0 rounded-full outline-none ring-indigo-500 focus-visible:ring-2"
          >
            {avatarUrl ? (
              <Image
                src={avatarUrl}
                alt={profile.full_name || "Profile photo"}
                width={40}
                height={40}
                onError={() => setAvatarUrl("")}
                className="h-9 w-9 rounded-full border border-slate-200 object-cover shadow-sm sm:h-10 sm:w-10"
              />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-full border border-indigo-200 bg-indigo-100 text-xs font-bold text-indigo-700 shadow-sm sm:h-10 sm:w-10">
                {profile.full_name || profile.email ? (
                  getInitials(profile.full_name || profile.email)
                ) : (
                  <UserRound className="h-5 w-5" />
                )}
              </div>
            )}
          </Link>
        </div>
      </div>
    </header>
  );
}