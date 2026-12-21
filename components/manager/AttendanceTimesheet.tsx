"use client";

import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  FileText,
  GitCompareArrows,
  Plus,
  RefreshCw,
  Search,
  Send,
  Users,
  X,
  Laptop,
  Clock3,
  UserRound,
  BriefcaseBusiness,
  Clock,
} from "lucide-react";
import { createPortal } from "react-dom";

import { useCallback, useEffect, useMemo, useState } from "react";

type Tab = "attendance" | "reconciliation" | "tickets";

type Attendance = {
  id: string;
  employee: string;
  employeeId: string;
  employeeUuid: string;
  date: string;
  checkIn: string;
  checkOut: string;
  hours: number;
  status: string;
  workMode?: string;
  isLate?: boolean;
  isRegularized?: boolean;
  leaveApproved?: boolean;
  timesheetSubmitted?: boolean;

  // Employee profile details returned by the attendance API
  firstName?: string;
  lastName?: string;
  skills?: string[] | string;
  certifications?: string[] | string;
  designation?: string;
  shift?: string;
  shiftName?: string;
  shiftStartTime?: string;
  shiftEndTime?: string;
  assignedProjectName?: string;
};
type EmployeeSubmissionStatus = {
  employeeUuid: string;
  employeeId: string;
  submittedDates: string[];
  employee?: string;
  projectName?: string;
  status?: string;
  submittedHours?: number;
};

type ProjectSearchResult = {
  employeeUuid: string;
  employeeId: string;
  employee: string;
  projectName: string;
  status: string;
  submittedHours: number;
};

type DailyStatus =
  | "Present"
  | "Absent"
  | "WFH"
  | "On Leave"
  | "Pending"
  | "Not Checked In"
  | "Raise Ticket to Employee"
  | "Raise Ticket to HR";


type DailyAttendanceRow = {
  employeeUuid: string;
  employeeId: string;
  employee: string;
  date: string;
  checkIn: string;
  checkOut: string;
  hours: number;
  workMode: string;
  status: DailyStatus;
  timesheetStatus: "Submitted" | "Not Submitted";
  remarks: string;
};


type Timesheet = {
  id: string;
  timesheetId: string;
  employee: string;
  employeeId: string;
  employeeUuid: string;
  date: string;
  weekStartDate: string;
  project: string;
  task: string;
  hours: number;
  status: string;
  submittedAt?: string | null;
  managerComments?: string | null;
  billable?: boolean;
};

type CorrectionTicket = {
  id: string;
  employee: string;
  employeeId: string;
  employeeUuid: string;
  date: string;
  reason: string;
  proposedCheckIn: string;
  proposedCheckOut: string;
  status: string;
  rejectionReason?: string | null;
  createdAt?: string | null;
};

type ReconciliationRow = {
  employeeUuid: string;
  employee: string;
  employeeId: string;
  date: string;
  attendanceHours: number;
  timesheetHours: number;
  attendanceAvailable: boolean;
  timesheetAvailable: boolean;
  attendanceStatus: string;
  attendance: Attendance | null;
  difference: number;
  result: string;
};

function localDate() {
  const date = new Date();

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function formatDate(value: string) {
  if (!value) return "-";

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
  if (!value || value === "-") return "-";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

type ApiRecord = Record<string, unknown>;

function getApiValue(item: ApiRecord, ...keys: string[]): unknown {
  for (const key of keys) {
    if (item[key] !== undefined && item[key] !== null) {
      return item[key];
    }
  }

  return undefined;
}

function getApiString(item: ApiRecord, ...keys: string[]): string {
  const value = getApiValue(item, ...keys);
  return value === undefined ? "" : String(value);
}

function getApiListOrString(
  item: ApiRecord,
  ...keys: string[]
): string[] | string {
  const value = getApiValue(item, ...keys);

  if (Array.isArray(value)) {
    return value.map(String);
  }

  return typeof value === "string" ? value : [];
}


function normalizeAttendance(item: ApiRecord): Attendance {
  const firstName = getApiString(
    item,
    "firstName",
    "first_name",
    "employeeFirstName",
    "employee_first_name"
  );

  const lastName = getApiString(
    item,
    "lastName",
    "last_name",
    "employeeLastName",
    "employee_last_name"
  );

  const fullName =
    getApiString(item, "employee", "employeeName", "employee_name") ||
    `${firstName} ${lastName}`.trim() ||
    "Unknown employee";

  const shiftName = getApiString(
    item,
    "shiftName",
    "shift_name",
    "shift",
    "shiftTitle"
  );

  return {
    id: getApiString(item, "id", "employeeUuid", "employeeId"),
    employee: fullName,
    employeeId:
      getApiString(item, "employeeId", "employee_id_display") || "-",
    employeeUuid:
      getApiString(item, "employeeUuid", "employee_id", "employeeId"),
    date: getApiString(item, "date", "attendance_date").slice(0, 10),
    checkIn:
      getApiString(item, "checkInFormatted", "checkIn") ||
      formatTime(getApiString(item, "check_in_time") || null),
    checkOut:
      getApiString(item, "checkOutFormatted", "checkOut") ||
      formatTime(getApiString(item, "check_out_time") || null),
    hours: Number(
      getApiValue(item, "workingHours", "hours", "total_hours") ?? 0
    ),
    status: getApiString(item, "status") || "Not Checked In",
    workMode: getApiString(item, "workMode", "work_mode") || "WFO",
    isLate: Boolean(getApiValue(item, "isLate", "is_late")),
    isRegularized: Boolean(
      getApiValue(item, "isRegularized", "is_regularized")
    ),
    firstName,
    lastName,
    skills: getApiListOrString(
      item,
      "skills",
      "technicalSkills",
      "technical_skills",
      "employeeSkills"
    ),
    certifications: getApiListOrString(
      item,
      "certifications",
      "professionalCertifications",
      "professional_certifications",
      "professional_certification_name"
    ),
    designation:
      getApiString(
        item,
        "designation",
        "job_title",
        "position",
        "employeeDesignation",
        "employee_designation"
      ),
    shift: shiftName,
    shiftName,
    shiftStartTime: getApiString(
      item,
      "shiftStartTime",
      "shift_start_time",
      "shiftStart",
      "shift_start"
    ),
    shiftEndTime: getApiString(
      item,
      "shiftEndTime",
      "shift_end_time",
      "shiftEnd",
      "shift_end"
    ),
    assignedProjectName: getApiString(
      item,
      "assignedProjectName",
      "assigned_project_name"
    ),
      leaveApproved: Boolean(
      getApiValue(item, "leaveApproved", "leave_approved")
    ),

      timesheetSubmitted: Boolean(
      getApiValue(item, "timesheetSubmitted", "timesheet_submitted")
    ),
  };
}

function normalizeTimesheet(item: ApiRecord): Timesheet {
  return {
    id: getApiString(item, "id"),
    timesheetId: getApiString(item, "timesheetId", "id"),
    employee: getApiString(item, "employee") || "Unknown employee",
    employeeId: getApiString(item, "employeeId") || "-",
    employeeUuid: getApiString(item, "employeeUuid", "employee_id"),
    date: getApiString(item, "date", "work_date").slice(0, 10),
    weekStartDate: getApiString(item, "weekStartDate", "week_start_date"),
    project: getApiString(item, "project"),
    task: getApiString(item, "task"),
    hours: Number(getApiValue(item, "hours") ?? 0),
    status: getApiString(item, "status") || "submitted",
    submittedAt:
      getApiString(item, "submittedAt", "submitted_at") || null,
    managerComments:
      getApiString(item, "managerComments", "manager_comments") || null,
    billable: Boolean(getApiValue(item, "billable")),
  };
}

function normalizeTicket(item: ApiRecord): CorrectionTicket {
  return {
    id: getApiString(item, "id"),
    employee: getApiString(item, "employee") || "Unknown employee",
    employeeId: getApiString(item, "employeeId") || "-",
    employeeUuid: getApiString(item, "employeeUuid", "employee_id"),
    date: getApiString(item, "date", "attendance_date").slice(0, 10),
    reason: getApiString(item, "reason"),
    proposedCheckIn: getApiString(
      item,
      "proposedCheckIn",
      "proposed_check_in"
    ),
    proposedCheckOut: getApiString(
      item,
      "proposedCheckOut",
      "proposed_check_out"
    ),
    status: getApiString(item, "status") || "pending",
    rejectionReason:
      getApiString(item, "rejectionReason", "rejection_reason") || null,
    createdAt: getApiString(item, "createdAt", "created_at") || null,
  };
}


function isSubmitted(status?: string) {
  return (
    String(status || "")
      .toLowerCase()
      .replace(/[_-]/g, " ")
      .trim() === "submitted"
  );
}

function hasTime(value?: string | null) {
  return Boolean(value && value !== "-");
}

// function isLeave(item: Attendance) {
//   const status = String(item.status || "").toLowerCase();
//   return status.includes("leave");
// }

// function isWfh(item: Attendance) {
//   const status = String(item.status || "").toLowerCase();
//   const mode = String(item.workMode || "").toLowerCase();

//   return (
//     status === "wfh" ||
//     status.includes("work from home") ||
//     mode === "wfh" ||
//     mode.includes("work from home")
//   );
// }

function formatProfileList(value?: string[] | string | null) {
  if (!value) return [];

  if (Array.isArray(value)) {
    return value
      .map((item) => String(item).trim())
      .filter(Boolean);
  }

  const text = String(value).trim();

  if (!text) return [];

  // Support JSON arrays stored as strings.
  try {
    const parsed = JSON.parse(text);

    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => String(item).trim())
        .filter(Boolean);
    }
  } catch {
    // Continue with normal text.
  }

  return text
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatShiftTime(value?: string) {
  if (!value) return "";

  if (/^\d{2}:\d{2}(:\d{2})?$/.test(value)) {
    const [hours, minutes] = value.split(":");
    const date = new Date();
    date.setHours(Number(hours), Number(minutes), 0, 0);

    return date.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  return formatTime(value);
}
type AttendanceTimesheetProps = {
  apiBase?: string;
};

export default function AttendanceTimesheet({
  apiBase = "/api/manager",
}: AttendanceTimesheetProps) {
  const [activeTab, setActiveTab] = useState<Tab>("attendance");
  const [selectedDate, setSelectedDate] = useState(localDate());
  const [searchTerm, setSearchTerm] = useState("");

  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [timesheets, setTimesheets] = useState<Timesheet[]>([]);
  const [employeeStatuses, setEmployeeStatuses] =
  useState<EmployeeSubmissionStatus[]>([]);
  const [tickets, setTickets] = useState<CorrectionTicket[]>([]);

  const [loadingAttendance, setLoadingAttendance] = useState(false);
  const [loadingTimesheets, setLoadingTimesheets] = useState(false);
  const [loadingTickets, setLoadingTickets] = useState(false);

  const [attendanceError, setAttendanceError] = useState("");
  const [timesheetError, setTimesheetError] = useState("");
  const [ticketError, setTicketError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const [selectedAttendanceTimesheet, setSelectedAttendanceTimesheet] =
    useState<Attendance | null>(null);

  // Employee details popup state
  const [selectedEmployeeDetails, setSelectedEmployeeDetails] =
    useState<Attendance | null>(null);

  const [ticketEmployee, setTicketEmployee] = useState<Attendance | null>(null);

  const [ticketReason, setTicketReason] = useState("");
  const [proposedCheckIn, setProposedCheckIn] = useState("");
  const [proposedCheckOut, setProposedCheckOut] = useState("");
  const [savingTicket, setSavingTicket] = useState(false);
  const [ticketFormError, setTicketFormError] = useState("");
  const [ticketSuccess, setTicketSuccess] = useState("");

  const [showDailyAttendanceModal, setShowDailyAttendanceModal] =
    useState(false);
  const [submittingDailyReport, setSubmittingDailyReport] = useState(false);
  const [dailyReportSubmitted, setDailyReportSubmitted] = useState(false);
  const [dailyReportMessage, setDailyReportMessage] = useState("");
  const [dailyReportError, setDailyReportError] = useState("");
  const [submittedReportId, setSubmittedReportId] = useState("");

  const [creatingTimesheetTicket, setCreatingTimesheetTicket] =
    useState<string | null>(null);

  const [timesheetTicketMessage, setTimesheetTicketMessage] = useState("");
  const [timesheetTicketError, setTimesheetTicketError] = useState("");

  const refresh = useCallback(() => {
    setRefreshKey((value) => value + 1);
  }, []);

  // Refresh attendance and timesheets automatically.
// This picks up employee timesheet submissions without requiring
// the manager to reload the page manually.
// useEffect(() => {
//   const interval = window.setInterval(() => {
//     if (document.visibilityState === "visible") {
//       refresh();
//     }
//   }, 30000);

//   return () => window.clearInterval(interval);
// }, [refresh]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadAttendance() {
      setLoadingAttendance(true);
      setAttendanceError("");

      try {
        const response = await fetch(
          `${apiBase}/attendance?date=${encodeURIComponent(selectedDate)}`,
          {
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.message || result.error || "Unable to load team attendance."
          );
        }

        const rows = result.attendance ?? result.records ?? [];

        setAttendance(rows.map(normalizeAttendance));
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;

        setAttendance([]);
        setAttendanceError(
          error instanceof Error
            ? error.message
            : "Unable to load attendance."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoadingAttendance(false);
        }
      }
    }

    loadAttendance();

    return () => controller.abort();
  }, [selectedDate, refreshKey]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadTimesheets() {
      setLoadingTimesheets(true);
      setTimesheetError("");

      try {
        const response = await fetch(
          `${apiBase}/timesheets?date=${encodeURIComponent(selectedDate)}`,
          {
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.error || "Unable to load team timesheets."
          );
        }

      setTimesheets(
        (result.timesheets ?? []).map(normalizeTimesheet)
      );

      setTimesheets(
        (result.timesheets ?? []).map(normalizeTimesheet)
      );

      setEmployeeStatuses(result.employeeStatuses ?? []);
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;

      setTimesheets([]);
      setEmployeeStatuses([]);

      setTimesheetError(
        error instanceof Error
          ? error.message
          : "Unable to load timesheets."
      );
    } finally {
      if (!controller.signal.aborted) {
        setLoadingTimesheets(false);
      }
    }
  }

    loadTimesheets();

    return () => controller.abort();
  }, [selectedDate, refreshKey]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadTickets() {
      setLoadingTickets(true);
      setTicketError("");

      try {
        const response = await fetch(
          `${apiBase}/regularization-tickets?date=${encodeURIComponent(selectedDate)}`,
          {
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.error || "Unable to load HR tickets."
          );
        }

        setTickets(
          (result.tickets ?? []).map(normalizeTicket)
        );
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;

        setTickets([]);
        setTicketError(
          error instanceof Error
            ? error.message
            : "Unable to load tickets."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoadingTickets(false);
        }
      }
    }

    loadTickets();

    return () => controller.abort();
  }, [selectedDate, refreshKey]);

  const search = searchTerm.trim().toLowerCase();

  const filteredAttendance = useMemo(
    () =>
      attendance.filter(
        (item) =>
          item.date === selectedDate &&
          (!search ||
            item.employee.toLowerCase().includes(search) ||
            item.employeeId.toLowerCase().includes(search))
      ),
    [attendance, selectedDate, search]
  );

  const projectSearchResults = useMemo(() => {
    if (!search) return [];

    const results = new Map<string, ProjectSearchResult>();
    const timesheetResultKeys = new Set<string>();

    employeeStatuses.forEach((status) => {
      if (!status.projectName?.toLowerCase().includes(search)) return;

      const key = status.employeeUuid || status.employeeId;
      if (!key) return;

      results.set(key, {
        employeeUuid: status.employeeUuid,
        employeeId: status.employeeId,
        employee: status.employee || status.employeeId || "Unknown employee",
        projectName: status.projectName,
        status: status.status || "Not Submitted",
        submittedHours: Number(status.submittedHours) || 0,
      });
    });

    timesheets
      .filter(
        (item) =>
          item.date === selectedDate &&
          [item.project, item.task].some((value) =>
            value.toLowerCase().includes(search)
          )
      )
      .forEach((item) => {
        const key = item.employeeUuid || item.employeeId;
        if (!key) return;

        const existing = results.get(key);
        if (existing) {
          if (timesheetResultKeys.has(key)) {
            existing.submittedHours += item.hours;
          }
          return;
        }

        results.set(key, {
          employeeUuid: item.employeeUuid,
          employeeId: item.employeeId,
          employee: item.employee,
          projectName: item.project || item.task || "Not specified",
          status: item.status,
          submittedHours: item.hours,
        });
        timesheetResultKeys.add(key);
      });

    return Array.from(results.values()).sort((a, b) =>
      a.employee.localeCompare(b.employee)
    );
  }, [employeeStatuses, search, selectedDate, timesheets]);

  const filteredTickets = useMemo(
    () =>
      tickets.filter(
        (item) =>
          item.date === selectedDate &&
          (!search ||
            item.employee.toLowerCase().includes(search) ||
            item.employeeId.toLowerCase().includes(search) ||
            item.reason.toLowerCase().includes(search) ||
            item.status.toLowerCase().includes(search))
      ),
    [tickets, selectedDate, search]
  );

  // Group timesheet entries by employee for the selected date.
  const attendanceTimesheetMap = useMemo(() => {
    const map = new Map<string, Timesheet[]>();

    timesheets
      .filter((item) => item.date === selectedDate)
      .forEach((item) => {
        const key = item.employeeUuid || item.employeeId;

        if (!key) return;

        const rows = map.get(key) ?? [];

        rows.push(item);
        map.set(key, rows);
      });

    return map;
  }, [timesheets, selectedDate]);

  // const getAttendanceTimesheets = useCallback(
  //   (item: Attendance): Timesheet[] => {
  //     const key = item.employeeUuid || item.employeeId;
  //     return attendanceTimesheetMap.get(key) ?? [];
  //   },
  //   [attendanceTimesheetMap]
  // );

  const getSubmittedTimesheets = useCallback(
    (item: Attendance): Timesheet[] => {
      const key = item.employeeUuid || item.employeeId;

      return (attendanceTimesheetMap.get(key) ?? []).filter(
        (entry: Timesheet) => isSubmitted(entry.status)
      );
    },
    [attendanceTimesheetMap]
  );

  function hasAttendanceLogs(item: Attendance) {
    return (
      Boolean(item.checkIn) &&
      item.checkIn !== "-" &&
      Boolean(item.checkOut) &&
      item.checkOut !== "-"
    );
  }

function hasSubmittedTimesheet(item: Attendance) {
  return getSubmittedTimesheets(item).length > 0;
}

function getTimesheetStatus(item: Attendance) {
  const hasCheckIn = hasTime(item.checkIn);
  const hasCheckOut = hasTime(item.checkOut);
  const hasTimesheet = hasSubmittedTimesheet(item);

  // Approved leave and employee has not logged in
  if (item.leaveApproved && !hasCheckIn) {
    return "On Leave";
  }

  // Employee has not completed attendance or timesheet
  if (!hasCheckIn || !hasCheckOut || !hasTimesheet) {
    return "Pending";
  }

  return "Present";
}

  function getTimesheetHours(item: Attendance) {
      return getSubmittedTimesheets(item).reduce(
        (total, entry) => total + entry.hours,
        0
      );
  }



const getDailyReportStatus = useCallback(
  (item: Attendance): DailyStatus => {
    const status = String(item.status || "")
      .toLowerCase()
      .replace(/[_-]/g, " ")
      .trim();

    const workMode = String(item.workMode || "")
      .toLowerCase()
      .trim();

    const hasCheckIn = hasTime(item.checkIn);
    const hasCheckOut = hasTime(item.checkOut);
    const hasTimesheet = getSubmittedTimesheets(item).length > 0;

    // Approved leave
    if (
      item.leaveApproved ||
      status === "on leave" ||
      status === "leave"
    ) {
      if (!hasCheckIn) {
        return "On Leave";
      }
    }

    // Explicit absent status
    if (status === "absent" && !hasCheckIn) {
      return "Absent";
    }

    // Employee has completed attendance and submitted timesheet
    if (hasCheckIn && hasCheckOut && hasTimesheet) {
      if (
        workMode === "wfh" ||
        workMode.includes("work from home") ||
        status === "wfh" ||
        status === "work from home"
      ) {
        return "WFH";
      }

      return "Present";
    }

    // Employee has not checked in
    if (!hasCheckIn) {
      return status === "not checked in"
        ? "Not Checked In"
        : "Pending";
    }

    // Login, logout or timesheet is incomplete
    return "Pending";
  },
  [getSubmittedTimesheets]
);


const dailyAttendanceRows = useMemo<DailyAttendanceRow[]>(() => {
  return attendance
    .filter((item) => item.date === selectedDate)
    .map((item) => {
      const timesheetStatus = getSubmittedTimesheets(item).length
        ? "Submitted"
        : "Not Submitted";

      return {
        employeeUuid: item.employeeUuid,
        employeeId: item.employeeId,
        employee: item.employee,
        date: item.date,
        checkIn: item.checkIn || "",
        checkOut: item.checkOut || "",
        hours: Number(item.hours) || 0,
        workMode: item.workMode || "-",
        timesheetStatus,
        status: getDailyReportStatus(item),
        remarks: "",
      };
    });
}, [
  attendance,
  selectedDate,
  getSubmittedTimesheets,
  getDailyReportStatus,
]);

  const dailySummary = useMemo(
    () => ({
      total: dailyAttendanceRows.length,

      present: dailyAttendanceRows.filter(
        (item) => item.status === "Present"
      ).length,

      absent: dailyAttendanceRows.filter(
        (item) => item.status === "Absent"
      ).length,

      wfh: dailyAttendanceRows.filter(
        (item) => item.status === "WFH"
      ).length,

      leave: dailyAttendanceRows.filter(
        (item) => item.status === "On Leave"
      ).length,

      raiseTicketToEmployee: dailyAttendanceRows.filter(
        (item) => item.status === "Raise Ticket to Employee"
      ).length,

      raiseTicketToHR: dailyAttendanceRows.filter(
        (item) => item.status === "Raise Ticket to HR"
      ).length,
    }),
    [dailyAttendanceRows]
  );

  const filteredDailyAttendance = useMemo(
    () =>
      dailyAttendanceRows.filter(
        (item) =>
          !search ||
          item.employee.toLowerCase().includes(search) ||
          item.employeeId.toLowerCase().includes(search) ||
          item.status.toLowerCase().includes(search) ||
          item.timesheetStatus.toLowerCase().includes(search)
      ),
    [dailyAttendanceRows, search]
  );

  const reconciliation = useMemo<ReconciliationRow[]>(() => {
    const team = new Map<string, Attendance>();

    attendance
      .filter((item) => item.date === selectedDate)
      .forEach((item) => {
        const key = item.employeeUuid || item.employeeId;

        if (key) team.set(key, item);
      });

    const timesheetByEmployee = new Map<string, Timesheet[]>();

    timesheets
      .filter(
        (item) =>
          item.date === selectedDate && isSubmitted(item.status)
      )
      .forEach((item) => {
        const key = item.employeeUuid || item.employeeId;

        if (!key) return;

        const rows = timesheetByEmployee.get(key) ?? [];

        rows.push(item);
        timesheetByEmployee.set(key, rows);
      });

    const employeeKeys = new Set([
      ...team.keys(),
      ...timesheetByEmployee.keys(),
    ]);

    return Array.from(employeeKeys)
      .map((key) => {
        const attendanceRecord = team.get(key) ?? null;
        const employeeTimesheets =
          timesheetByEmployee.get(key) ?? [];

        const attendanceAvailable =
          Boolean(attendanceRecord) &&
          hasTime(attendanceRecord!.checkIn) &&
          hasTime(attendanceRecord!.checkOut);

        const timesheetAvailable =
          employeeTimesheets.length > 0;

        const attendanceHours = attendanceAvailable
          ? attendanceRecord!.hours
          : 0;

        const timesheetHours = employeeTimesheets.reduce(
          (sum, item) => sum + item.hours,
          0
        );

        const difference = attendanceHours - timesheetHours;

        let result = "Matched";

        if (!attendanceAvailable && !timesheetAvailable) {
          result = "No Records";
        } else if (!attendanceAvailable) {
          result = "Missing Attendance";
        } else if (!timesheetAvailable) {
          result = "Missing Timesheet";
        } else if (Math.abs(difference) >= 0.01) {
          result = "Mismatch";
        }

        return {
          employeeUuid: key,
          employee:
            attendanceRecord?.employee ??
            employeeTimesheets[0]?.employee ??
            "Unknown employee",
          employeeId:
            attendanceRecord?.employeeId ??
            employeeTimesheets[0]?.employeeId ??
            "-",
          date: selectedDate,
          attendanceHours,
          timesheetHours,
          attendanceAvailable,
          timesheetAvailable,
          attendanceStatus:
            attendanceRecord?.status ?? "No Attendance",
          attendance: attendanceRecord,
          difference,
          result,
        };
      })
      .filter(
        (item) =>
          !search ||
          item.employee.toLowerCase().includes(search) ||
          item.employeeId.toLowerCase().includes(search)
      );
  }, [attendance, timesheets, selectedDate, search]);

const presentCount = filteredAttendance.filter(
  (item) =>
    Boolean(item.checkIn) &&
    item.checkIn !== "-"
).length;

 const absentCount = filteredAttendance.filter(
  (item) => item.status === "Absent"
).length;

  // const mismatchCount = reconciliation.filter(
  //   (item) => item.result !== "Matched"
  // ).length;

 
async function raiseAttendanceTimesheetTicket(
  item: Attendance,
  ticketType:
    | "timesheet_not_submitted"
    | "attendance_missing"
) {
  const key = `${item.employeeUuid}-${item.date}-${ticketType}`;

  if (creatingTimesheetTicket) return;

  setCreatingTimesheetTicket(key);
  setTimesheetTicketError("");
  setTimesheetTicketMessage("");

  try {
    const response = await fetch(
      `${apiBase}/attendance-timesheet-tickets`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          employeeId: item.employeeUuid,
          attendanceDate: item.date,
          ticketType,
          attendanceHours: Number(item.hours) || 0,
          timesheetHours: Number(getTimesheetHours(item)) || 0,
        }),
      }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(
        result.message ||
          result.error ||
          "Unable to raise attendance/timesheet ticket."
      );
    }

    setTimesheetTicketMessage(
      result.notificationSent === false
        ? `Ticket raised successfully for ${item.employee}, but notification could not be sent.`
        : ticketType === "timesheet_not_submitted"
          ? `Ticket raised successfully for ${item.employee}. Employee notification sent.`
          : `Ticket raised successfully for ${item.employee}. HR notification sent.`
    );

    // Refresh team attendance and ticket information.
    await refresh();

  } catch (error) {
    setTimesheetTicketError(
      error instanceof Error
        ? error.message
        : "Unable to raise ticket."
    );
  } finally {
    setCreatingTimesheetTicket(null);
  }
}




async function submitDailyAttendanceToHR() {
  if (submittingDailyReport) {
    return;
  }

  if (loadingAttendance || loadingTimesheets) {
    setDailyReportError(
      "Please wait until attendance and timesheets finish loading."
    );
    return;
  }

  if (attendanceError || timesheetError) {
    setDailyReportError(
      [attendanceError, timesheetError]
        .filter(Boolean)
        .join(" ")
    );
    return;
  }

  if (dailyAttendanceRows.length === 0) {
    setDailyReportError(
      "No team attendance records are available for this date."
    );
    return;
  }

  const invalidEmployee = dailyAttendanceRows.find(
    (employee) =>
      !employee.employeeUuid ||
      !employee.employeeId
  );

  if (invalidEmployee) {
    setDailyReportError(
      `Employee ID is missing for ${invalidEmployee.employee || "an employee"}. Please refresh attendance data.`
    );
    return;
  }

  const employeeIds = dailyAttendanceRows.map(
    (employee) => employee.employeeUuid
  );

  if (new Set(employeeIds).size !== employeeIds.length) {
    setDailyReportError(
      "Duplicate employee records found. Please refresh attendance data."
    );
    return;
  }

  setSubmittingDailyReport(true);
  setDailyReportError("");
  setDailyReportMessage("");

  try {
    const employees = dailyAttendanceRows.map((employee) => ({
      employeeUuid: String(employee.employeeUuid).trim(),
      employeeId: String(employee.employeeId).trim(),
      employee: employee.employee || "",
      date: selectedDate,
      checkIn: employee.checkIn || "",
      checkOut: employee.checkOut || "",
      hours: Number(employee.hours) || 0,
      workMode: employee.workMode || "",
      status: employee.status,
      remarks: employee.remarks || "",
    }));

    console.log("DAILY ATTENDANCE DEBUG:", {
  selectedDate,
  totalEmployees: employees.length,
  employees: employees.map((employee) => ({
    employeeUuid: employee.employeeUuid,
    employeeId: employee.employeeId,
    employee: employee.employee,
    status: employee.status,
  })),
});

    const response = await fetch(
      `${apiBase}/daily-attendance`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        cache: "no-store",
        body: JSON.stringify({
          attendanceDate: selectedDate,
          employees,
        }),
      }
    );

    // Read response safely, even if the API returns non-JSON.
    const responseText = await response.text();

    console.log(
      "Daily Attendance HTTP Status:",
      response.status
    );

    console.log(
      "Daily Attendance Raw Response:",
      responseText
    );

    let result: {
      success?: boolean;
      error?: string;
      message?: string;
      report?: { id?: string };
      notificationSent?: boolean;
      updated?: boolean;
    } = {};

    try {
      result = responseText.trim()
        ? JSON.parse(responseText)
        : {};
    } catch {
      throw new Error(
        `Invalid API response. HTTP ${response.status}: ${responseText}`
      );
    }

    // if (response.status === 409) {
    //   setDailyReportSubmitted(true);
    //   setSubmittedReportId(result.report?.id || "");

    //   throw new Error(
    //     result.error ||
    //       "Daily attendance has already been submitted to HR."
    //   );
    // }

    if (!response.ok || !result.success) {
      console.error(
        "Daily attendance submission failed:",
        {
          status: response.status,
          result,
        }
      );

      throw new Error(
        result.error ||
          result.message ||
          `Unable to submit daily attendance. HTTP ${response.status}`
      );
    }

    setDailyReportSubmitted(true);
    setSubmittedReportId(result.report?.id || "");

    setDailyReportMessage(
      result.notificationSent === false
        ? result.updated
          ? "Attendance report updated, but HR notification was not sent."
          : "Attendance report saved, but HR notification was not sent."
        : result.updated
          ? "Daily attendance report successfully updated. HR and CEO have been notified."
          : "Daily attendance report successfully submitted to HR."
    );
  } catch (error) {
    console.error(
      "Daily attendance submission error:",
      error
    );

    setDailyReportError(
      error instanceof Error
        ? error.message
        : "Unable to submit daily attendance."
    );
  } finally {
    setSubmittingDailyReport(false);
  }
}



  function openTicket(row: ReconciliationRow) {
    if (!row.attendance) {
      setTicketFormError(
        "An attendance record is required before raising a regularization ticket."
      );
      return;
    }

    setTicketEmployee(row.attendance);
    setProposedCheckIn("");
    setProposedCheckOut("");
    setTicketReason("");
    setTicketFormError("");
    setTicketSuccess("");
  }

  async function submitTicket(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!ticketEmployee) return;

    if (!ticketReason.trim()) {
      setTicketFormError(
        "Please enter the reason for this ticket."
      );
      return;
    }

    if (!proposedCheckIn || !proposedCheckOut) {
      setTicketFormError(
        "Please enter the proposed check-in and check-out times."
      );
      return;
    }

    setSavingTicket(true);
    setTicketFormError("");

    try {
      const response = await fetch(
        `${apiBase}/regularization-tickets`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            employeeId: ticketEmployee.employeeUuid,
            attendanceDate: ticketEmployee.date,
            proposedCheckIn,
            proposedCheckOut,
            reason: ticketReason.trim(),
          }),
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Unable to create HR ticket."
        );
      }

      setTicketEmployee(null);
      setTicketSuccess(
        result.notificationSent === false
          ? "Regularization ticket saved successfully, but HR notification could not be sent."
          : "HR regularization ticket raised successfully."
      );

      setActiveTab("tickets");
      refresh();
    } catch (error) {
      setTicketFormError(
        error instanceof Error
          ? error.message
          : "Unable to create ticket."
      );
    } finally {
      setSavingTicket(false);
    }
  }

  const tabs = [
    {
      id: "attendance" as Tab,
      label: "Team Attendance",
      icon: CalendarDays,
    },
    {
      id: "reconciliation" as Tab,
      label: "Reconciliation",
      icon: GitCompareArrows,
    },
    {
      id: "tickets" as Tab,
      label: "HR Regularization Tickets",
      icon: AlertCircle,
    },
  ];

  function changeDate(value: string) {
    setSelectedDate(value);
    setDailyReportSubmitted(false);
    setSubmittedReportId("");
    setDailyReportMessage("");
    setDailyReportError("");
    setTimesheetTicketMessage("");
    setTimesheetTicketError("");
  }

  // function dailyEmployeeAttendance(row: DailyAttendanceRow) {
  //   return attendance.find(
  //     (item) =>
  //       item.date === row.date &&
  //       (item.employeeUuid === row.employeeUuid ||
  //         item.employeeId === row.employeeId)
  //   );
  // }

  // Get project names from submitted timesheet entries for this employee.
  function getEmployeeProjects(item: Attendance) {
    const entries = getSubmittedTimesheets(item);

    return Array.from(
      new Set(
        [
          item.assignedProjectName || "",
          ...entries.map((entry) => entry.project),
        ]
          .map((project) => project.trim())
          .filter(Boolean)
      )
    );
  }

return (
  <div className="attendance-timesheet-page relative block w-full min-w-0 max-w-full box-border">
    <div className="flex w-full min-w-0 max-w-full flex-col gap-5 overflow-x-hidden pb-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">
              Attendance & Timesheet
            </h1>

            <p className="mt-1 text-sm text-gray-500">
              Manage your assigned team attendance, timesheets,
              reconciliation, and HR regularization tickets.
            </p>
          </div>

          <button
            type="button"
            onClick={refresh}
            disabled={
              loadingAttendance ||
              loadingTimesheets ||
              loadingTickets
            }
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw
              size={16}
              className={
                loadingAttendance ||
                loadingTimesheets ||
                loadingTickets
                  ? "animate-spin"
                  : ""
              }
            />
            Refresh
          </button>
        </div>

        {ticketSuccess && (
          <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
            {ticketSuccess}

            <button
              type="button"
              className="ml-3 font-semibold underline"
              onClick={() => setTicketSuccess("")}
            >
              Dismiss
            </button>
          </div>
        )}

        {timesheetTicketMessage && (
          <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
            <div className="flex items-center justify-between gap-3">
              <span>{timesheetTicketMessage}</span>

              <button
                type="button"
                onClick={() => setTimesheetTicketMessage("")}
                aria-label="Dismiss"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}

        {timesheetTicketError && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {timesheetTicketError}
          </div>
        )}

<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">          <StatCard
            title="Assigned Team"
            value={
              loadingAttendance
                ? "..."
                : String(attendance.length)
            }
            description="Employees assigned to you"
            icon={<Users size={20} />}
          />

          <StatCard
            title="Present Employees"
            value={
              loadingAttendance || loadingTimesheets
                ? "..."
                : String(presentCount)
            }
            description="Present / WFH employees"
            icon={<CheckCircle2 size={20} />}
          />

          <StatCard
            title="Absent"
            value={
              loadingAttendance
                ? "..."
                : String(absentCount)
            }
            description="Employees absent on selected date"
            icon={<AlertCircle size={20} />}
          />

          {/* <StatCard
            title="Mismatches"
            value={String(mismatchCount)}
            description="Missing or different records"
            icon={<GitCompareArrows size={20} />}
          /> */}
        </div>

        <div className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 md:flex-row md:items-center md:justify-between">
          <div className="relative w-full md:max-w-sm">
            <Search
              size={18}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
            />

            <input
              value={searchTerm}
              onChange={(event) =>
                setSearchTerm(event.target.value)
              }
              placeholder="Search employee, project or task..."
              className="w-full rounded-lg border border-gray-300 py-2 pl-10 pr-3 text-sm outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <CalendarDays size={18} className="text-gray-500" />

            <input
              type="date"
              value={selectedDate}
              onChange={(event) =>
                changeDate(event.target.value)
              }
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />

            <button
              type="button"
              onClick={() => {
                setDailyReportError("");
                setShowDailyAttendanceModal(true);
                refresh();
                setShowDailyAttendanceModal(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700"
            >
              <CalendarDays size={16} />
              Daily Attendance
            </button>
          </div>
        </div>

        <div className="overflow-x-auto manager-scrollbar border-b border-gray-200">
          <div className="flex min-w-max gap-6">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 border-b-2 px-1 pb-3 text-sm font-medium ${
                    active
                      ? "border-blue-600 text-blue-600"
                      : "border-transparent text-gray-500 hover:text-gray-800"
                  }`}
                >
                  <Icon size={17} />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {activeTab === "attendance" && (
          <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            <SectionHeader
              title="Assigned Team Attendance"
              description={`Attendance and timesheet status for ${formatDate(selectedDate)}.`}
            />

            {loadingAttendance || loadingTimesheets ? (
              <LoadingState label="Loading team attendance and timesheets..." />
            ) : attendanceError || timesheetError ? (
              <ErrorState
                message={[attendanceError, timesheetError]
                  .filter(Boolean)
                  .join(" ")}
              />
            ) : filteredAttendance.length === 0 &&
              projectSearchResults.length === 0 ? (
              <EmptyState
                title="No team members found"
                description="No employees were returned by the manager attendance API."
              />
            ) : (
              <>
              {filteredAttendance.length > 0 && (
              <div className="max-h-[550px] overflow-auto manager-scrollbar">
                <table className="w-full min-w-[1450px] text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-gray-50 text-gray-600">
                    <tr>
                      {[
                        "Employee",
                        "Employee ID",
                        "Date",
                        "LogIn",
                        "LogOut",
                        "Total Hours",
                        "Timesheet Hours",
                        "Work Mode",
                        // "Attendance Status",
                        " Status",
                        // "Action",
                      ].map((label) => (
                        <th
                          key={label}
                          className="whitespace-nowrap px-5 py-3 font-medium"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-gray-100">
                    {filteredAttendance.map((item) => {
                      const timesheetStatus =
                        getTimesheetStatus(item);

                      const timesheetHours =
                        getTimesheetHours(item);

                     const submitted = hasSubmittedTimesheet(item);

                      const attendanceComplete =
                        hasTime(item.checkIn) &&
                        hasTime(item.checkOut);

                      const attendanceMissing =
                        !attendanceComplete;

                      const ticketType =
                        attendanceComplete && !submitted
                          ? "timesheet_not_submitted"
                          : submitted && attendanceMissing
                            ? "attendance_missing"
                            : null;

                      const ticketKey =
                        `${item.employeeUuid}-${ticketType}`;

                      return (
                        <tr
                          key={`${item.employeeUuid}-${item.date}`}
                          className="hover:bg-gray-50"
                        >
                          <td className="px-5 py-3 font-medium">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedEmployeeDetails(item)
                              }
                              className="text-left font-semibold text-blue-700 underline-offset-2 hover:text-blue-900 hover:underline"
                              title="View employee details"
                            >
                              {item.employee}
                            </button>
                          </td>

                          <td className="px-5 py-3 text-gray-600">
                            {item.employeeId}
                          </td>

                          <td className="whitespace-nowrap px-5 py-3 text-gray-600">
                            {formatDate(item.date)}
                          </td>

                          <td className="whitespace-nowrap px-5 py-3 text-gray-600">
                            {item.checkIn}
                          </td>

                          <td className="whitespace-nowrap px-5 py-3 text-gray-600">
                            {item.checkOut}
                          </td>

                          <td className="whitespace-nowrap px-5 py-3 font-medium text-gray-700">
                            {item.hours.toFixed(2)} hrs
                          </td>

                          <td className="whitespace-nowrap px-5 py-3 font-medium text-gray-700">
                            {timesheetHours.toFixed(2)} hrs
                          </td>

                          <td className="px-5 py-3 text-gray-600">
                            {item.workMode || "-"}
                          </td>

                          {/* <td className="px-5 py-3">
                            <div className="flex flex-col items-start gap-1">
                              <StatusBadge
                              status={getDailyReportStatus(item, timesheetStatus)}
                            />
                              {item.isLate && (
                                <span className="text-xs text-amber-600">
                                  Late check-in
                                </span>
                              )}

                              {item.isRegularized && (
                                <span className="text-xs text-blue-600">
                                  Regularized
                                </span>
                              )}
                            </div>
                          </td> */}

                          {/* <td className="px-5 py-3">
                            <div className="flex flex-col items-start gap-2">
                              <StatusBadge status={timesheetStatus} />

                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedAttendanceTimesheet(item)
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-600 hover:bg-blue-100"
                              >
                                <Eye size={14} />
                                View
                              </button>
                            </div>
                          </td> */}

                      <td className="px-5 py-3">
  {item.leaveApproved && !hasTime(item.checkIn) ? (
    <StatusBadge status="On Leave" />
  ) : hasTime(item.checkIn) &&
    hasTime(item.checkOut) &&
    !hasSubmittedTimesheet(item) ? (
    <button
      type="button"
      disabled={creatingTimesheetTicket !== null}
      onClick={() =>
        raiseAttendanceTimesheetTicket(
          item,
          "timesheet_not_submitted"
        )
      }
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-600 px-3 py-2 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
    >
      {creatingTimesheetTicket ===
      `${item.employeeUuid}-timesheet_not_submitted` ? (
        <RefreshCw size={14} className="animate-spin" />
      ) : (
        <Send size={14} />
      )}
      Raise Ticket to Employee
    </button>
  ) : hasSubmittedTimesheet(item) &&
    (!hasTime(item.checkIn) || !hasTime(item.checkOut)) ? (
    <button
      type="button"
      disabled={creatingTimesheetTicket !== null}
      onClick={() =>
        raiseAttendanceTimesheetTicket(
          item,
          "attendance_missing"
        )
      }
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
    >
      {creatingTimesheetTicket ===
      `${item.employeeUuid}-attendance_missing` ? (
        <RefreshCw size={14} className="animate-spin" />
      ) : (
        <Send size={14} />
      )}
      Raise Ticket to HR
    </button>
  ) : (
    <StatusBadge status={getTimesheetStatus(item)} />
  )}
</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              )}
              {projectSearchResults.length > 0 && (
                <div className="max-h-[550px] overflow-auto manager-scrollbar">
                  <table className="w-full min-w-[900px] text-left text-sm">
                    <thead className="sticky top-0 z-10 bg-gray-50 text-gray-600">
                      <tr>
                        {[
                          "Employee",
                          "Employee ID",
                          "Project",
                          "Date",
                          "Timesheet Status",
                          "Timesheet Hours",
                        ].map((label) => (
                          <th
                            key={label}
                            className="whitespace-nowrap px-5 py-3 font-medium"
                          >
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {projectSearchResults.map((result) => (
                        <tr
                          key={result.employeeUuid || result.employeeId}
                          className="hover:bg-gray-50"
                        >
                          <td className="px-5 py-3 font-medium">
                            <button
                              type="button"
                              onClick={() => {
                                const employeeRecord = attendance.find(
                                  (item) =>
                                    (result.employeeUuid &&
                                      item.employeeUuid === result.employeeUuid) ||
                                    (result.employeeId &&
                                      item.employeeId === result.employeeId)
                                );
                                setSelectedEmployeeDetails(
                                  employeeRecord || {
                                    id: result.employeeUuid || result.employeeId,
                                    employee: result.employee,
                                    employeeId: result.employeeId,
                                    employeeUuid: result.employeeUuid,
                                    date: selectedDate,
                                    checkIn: "-",
                                    checkOut: "-",
                                    hours: 0,
                                    status: result.status,
                                    assignedProjectName: result.projectName,
                                  }
                                );
                              }}
                              className="text-left font-semibold text-blue-700 underline-offset-2 hover:text-blue-900 hover:underline"
                              title="View employee details"
                            >
                              {result.employee}
                            </button>
                          </td>
                          <td className="px-5 py-3 text-gray-600">
                            {result.employeeId || "-"}
                          </td>
                          <td className="px-5 py-3 text-gray-700">
                            {result.projectName}
                          </td>
                          <td className="whitespace-nowrap px-5 py-3 text-gray-600">
                            {formatDate(selectedDate)}
                          </td>
                          <td className="px-5 py-3">
                            <StatusBadge status={result.status} />
                          </td>
                          <td className="whitespace-nowrap px-5 py-3 text-gray-700">
                            {result.submittedHours.toFixed(2)} hrs
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              </>
            )}

            {filteredAttendance.length > 0 && (
              <FooterCount
                count={filteredAttendance.length}
                label="team members"
              />
            )}
            {projectSearchResults.length > 0 && (
              <FooterCount
                count={projectSearchResults.length}
                label="project employees"
              />
            )}
          </section>
        )}

        {activeTab === "reconciliation" && (
          <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            <SectionHeader
              title="Attendance & Timesheet Reconciliation"
              description="Compare actual attendance hours with employee-submitted timesheet hours."
            />

            {loadingAttendance || loadingTimesheets ? (
              <LoadingState label="Comparing attendance and timesheets..." />
            ) : attendanceError || timesheetError ? (
              <ErrorState
                message={[attendanceError, timesheetError]
                  .filter(Boolean)
                  .join(" ")}
              />
            ) : reconciliation.length === 0 ? (
              <EmptyState
                title="No assigned team records available"
                description="No attendance or timesheet records were returned for the selected date."
              />
            ) : (
              <div className="max-h-[500px] overflow-auto manager-scrollbar">
                <table className="w-full min-w-[1000px] text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-gray-50 text-gray-600">
                    <tr>
                      {[
                        "Employee",
                        "Employee ID",
                        "Attendance",
                        "Attendance Hours",
                        "Timesheet Hours",
                        "Difference",
                        "Result",
                        "Action",
                      ].map((label) => (
                        <th
                          key={label}
                          className="px-5 py-3 font-medium"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-gray-100">
                    {reconciliation.map((item) => {
                      const existingTicket = tickets.some(
                        (ticket) =>
                          ticket.employeeUuid === item.employeeUuid &&
                          ticket.date === selectedDate &&
                          !["rejected", "resolved"].includes(
                            ticket.status.toLowerCase()
                          )
                      );

                      return (
                        <tr
                          key={item.employeeUuid}
                          className="hover:bg-gray-50"
                        >
                          <td className="px-5 py-3 font-medium text-gray-900">
                            {item.employee}
                          </td>

                          <td className="px-5 py-3 text-gray-600">
                            {item.employeeId}
                          </td>

                          <td className="px-5 py-3">
                            <StatusBadge status={item.attendanceStatus} />
                          </td>

                          <td className="px-5 py-3 text-gray-600">
                            {item.attendanceAvailable
                              ? `${item.attendanceHours.toFixed(2)} hrs`
                              : "Not available"}
                          </td>

                          <td className="px-5 py-3 text-gray-600">
                            {item.timesheetAvailable
                              ? `${item.timesheetHours.toFixed(2)} hrs`
                              : "Not available"}
                          </td>

                          <td className="px-5 py-3 text-gray-600">
                            {item.attendanceAvailable &&
                            item.timesheetAvailable
                              ? `${Math.abs(item.difference).toFixed(2)} hrs`
                              : "-"}
                          </td>

                          <td className="px-5 py-3">
                            <StatusBadge status={item.result} />
                          </td>

                          <td className="px-5 py-3">
                            {item.result === "Matched" ||
                            item.result === "No Records" ? (
                              <span className="text-xs text-gray-400">
                                No action
                              </span>
                            ) : existingTicket ? (
                              <span className="text-xs font-medium text-amber-700">
                                Ticket already raised
                              </span>
                            ) : !item.attendance ? (
                              <span className="text-xs text-gray-400">
                                Attendance required
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openTicket(item)}
                                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700"
                              >
                                <Plus size={14} />
                                Raise HR Ticket
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {activeTab === "tickets" && (
          <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            <SectionHeader
              title="HR Regularization Tickets"
              description="Track tickets raised by you for attendance corrections and review HR decisions."
            />

            {loadingTickets ? (
              <LoadingState label="Loading HR regularization tickets..." />
            ) : ticketError ? (
              <ErrorState message={ticketError} />
            ) : filteredTickets.length === 0 ? (
              <EmptyState
                title="No HR regularization tickets found"
                description="Tickets raised for the selected date will appear here with their latest HR status."
              />
            ) : (
              <div className="max-h-[500px] overflow-auto manager-scrollbar">
                <table className="w-full min-w-[950px] text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-gray-50 text-gray-600">
                    <tr>
                      {[
                        "Employee",
                        "Employee ID",
                        "Date",
                        "Proposed Check In",
                        "Proposed Check Out",
                        "Reason",
                        "Status",
                        "HR Remarks",
                      ].map((label) => (
                        <th
                          key={label}
                          className="px-5 py-3 font-medium"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-gray-100">
                    {filteredTickets.map((ticket) => (
                      <tr key={ticket.id}>
                        <td className="px-5 py-3 font-medium text-gray-900">
                          {ticket.employee}
                        </td>

                        <td className="px-5 py-3 text-gray-600">
                          {ticket.employeeId}
                        </td>

                        <td className="px-5 py-3 text-gray-600">
                          {formatDate(ticket.date)}
                        </td>

                        <td className="px-5 py-3 text-gray-600">
                          {ticket.proposedCheckIn || "-"}
                        </td>

                        <td className="px-5 py-3 text-gray-600">
                          {ticket.proposedCheckOut || "-"}
                        </td>

                        <td className="max-w-[240px] px-5 py-3 text-gray-600">
                          {ticket.reason}
                        </td>

                        <td className="px-5 py-3">
                          <StatusBadge status={ticket.status} />
                        </td>

                        <td className="max-w-[220px] px-5 py-3 text-gray-600">
                          {ticket.rejectionReason || "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <FooterCount
              count={filteredTickets.length}
              label="HR tickets"
            />
          </section>
        )}

        {/* Daily Attendance Modal */}
        {showDailyAttendanceModal &&
          typeof document !== "undefined" &&
          createPortal(
            <div
              className="fixed inset-0 z-[9999] flex items-start justify-center overflow-y-auto bg-black/60 p-2 sm:items-center sm:p-4"
              onClick={() => {
                if (!submittingDailyReport) {
                  setShowDailyAttendanceModal(false);
                }
              }}
            >
              <div
                className="my-auto flex max-h-[calc(100dvh-1rem)] w-full max-w-[96vw] min-w-0 flex-col overflow-hidden rounded-xl bg-white shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl"
                onClick={(event) => event.stopPropagation()}
              >
              <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-5 py-4 sm:px-6">
                <div>
                  <h2 className="text-xl font-semibold text-gray-900">
                    Daily Attendance Report
                  </h2>

                  <p className="mt-1 text-sm text-gray-500">
                    Review your team&apos;s attendance for{" "}
                    <span className="font-medium text-gray-700">
                      {formatDate(selectedDate)}
                    </span>
                    .
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setShowDailyAttendanceModal(false)
                  }
                  disabled={submittingDailyReport}
                  aria-label="Close daily attendance"
                  className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-50"
                >
                  <X size={22} />
                </button>
              </div>

              <div className="min-h-0 flex-1 space-y-4 overflow-x-auto overflow-y-auto manager-scrollbar p-3 sm:space-y-5 sm:p-5">
                {dailyReportMessage && (
                  <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 size={18} />
                      <span>{dailyReportMessage}</span>
                    </div>

                    {submittedReportId && (
                      <p className="mt-1 text-xs">
                        Report ID: {submittedReportId}
                      </p>
                    )}
                  </div>
                )}

                {dailyReportError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                    {dailyReportError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <DailyStatCard
                    title="Total Team Members"
                    value={dailySummary.total}
                    icon={<Users size={22} />}
                    color="blue"
                  />

                  <DailyStatCard
                    title="Present"
                    value={dailySummary.present}
                    icon={<CheckCircle2 size={22} />}
                    color="green"
                  />

                  <DailyStatCard
                    title="Absent"
                    value={dailySummary.absent}
                    icon={<AlertCircle size={22} />}
                    color="orange"
                  />

                  <DailyStatCard
                    title="Working From Home"
                    value={dailySummary.wfh}
                    icon={<Laptop size={22} />}
                    color="purple"
                  />

                  <DailyStatCard
                    title="On Leave"
                    value={dailySummary.leave}
                    icon={<CalendarDays size={22} />}
                    color="cyan"
                  />
                </div>

                <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                  <SectionHeader
                    title="Employee Daily Attendance"
                    description={`Employee-wise attendance for ${formatDate(selectedDate)}.`}
                  />

                  {loadingAttendance || loadingTimesheets ? (
                    <LoadingState label="Loading daily attendance and timesheets..." />
                  ) : attendanceError || timesheetError ? (
                    <ErrorState
                      message={[attendanceError, timesheetError]
                        .filter(Boolean)
                        .join(" ")}
                    />
                  ) : filteredDailyAttendance.length === 0 ? (
                    <EmptyState
                      title="No team attendance data"
                      description="No employee records were returned for this date."
                    />
                  ) : (
                    <div className="max-h-[55vh] w-full overflow-auto manager-scrollbar">
                      <table className="w-full min-w-[1150px] text-left text-sm">
                        <thead className="sticky top-0 z-10 bg-gray-50 text-gray-600">
                          <tr>
                            {[
                              "S.No",
                              "Employee ID",
                              "Employee Name",
                              "Login",
                              "Logout",
                              "Work Mode",
                              "Timesheet",
                              "Status",
                              // "Action",
                            ].map((label) => (
                              <th
                                key={label}
                                className="whitespace-nowrap px-5 py-3 font-medium"
                              >
                                {label}
                              </th>
                            ))}
                          </tr>
                        </thead>

                        <tbody className="divide-y divide-gray-100">
                          {filteredDailyAttendance.map(
                            (item, index) => {
                              // const employeeAttendance =
                              //   dailyEmployeeAttendance(item);
                              //   const ticketType =
                              //     item.status === "Raise Ticket to Employee"
                              //       ? "timesheet_not_submitted"
                              //       : item.status === "Raise Ticket to HR"
                              //         ? "attendance_missing"
                              //         : null;

                              // const ticketKey = employeeAttendance
                              //   ? `${employeeAttendance.employeeUuid}-${ticketType}`
                              //   : "";

                              return (
                                <tr
                                  key={`${item.employeeUuid || item.employeeId}-${item.date}`}
                                  className="hover:bg-gray-50"
                                >
                                  <td className="px-5 py-3">
                                    {index + 1}
                                  </td>

                                  <td className="px-5 py-3 text-gray-600">
                                    {item.employeeId}
                                  </td>

                                  <td className="px-5 py-3 font-medium text-gray-900">
                                    {item.employee}
                                  </td>

                                  <td className="whitespace-nowrap px-5 py-3 text-gray-600">
                                    {item.checkIn}
                                  </td>

                                  <td className="whitespace-nowrap px-5 py-3 text-gray-600">
                                    {item.checkOut}
                                  </td>

                                  <td className="px-5 py-3 text-gray-600">
                                    {item.workMode}
                                  </td>

                                  <td className="px-5 py-3">
                                    <StatusBadge
                                      status={item.timesheetStatus}
                                    />
                                  </td>

                                  <td className="px-5 py-3">
                                    <StatusBadge status={item.status} />
                                  </td>

                                  {/* <td className="px-5 py-3">
                                    {ticketType &&
                                    employeeAttendance ? (
                                      <button
                                        type="button"
                                        disabled={
                                          creatingTimesheetTicket !== null
                                        }
                                        onClick={() =>
                                          raiseAttendanceTimesheetTicket(
                                            employeeAttendance,
                                            ticketType
                                          )
                                        }
                                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium text-white disabled:opacity-50 ${
                                          ticketType ===
                                          "timesheet_not_submitted"
                                            ? "bg-amber-600 hover:bg-amber-700"
                                            : "bg-blue-600 hover:bg-blue-700"
                                        }`}
                                      >
                                        {creatingTimesheetTicket ===
                                        ticketKey ? (
                                          <RefreshCw
                                            size={14}
                                            className="animate-spin"
                                          />
                                        ) : (
                                          <Send size={14} />
                                        )}

                                        {ticketType ===
                                        "timesheet_not_submitted"
                                          ? "Raise Ticket to Employee"
                                          : "Raise Ticket to HR"}
                                      </button>
                                    ) : item.status === "Present" ||
                                      item.status === "WFH" ? (
                                      <span className="text-xs font-medium text-green-700">
                                        Completed
                                      </span>
                                    ) : (
                                      <span className="text-xs text-gray-400">
                                        -
                                      </span>
                                    )}
                                  </td> */}
                                </tr>
                              );
                            }
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <FooterCount
                    count={filteredDailyAttendance.length}
                    label="team members"
                  />
                </div>
              </div>

              <div className="flex flex-col-reverse gap-3 border-t border-gray-200 bg-gray-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <p className="text-xs text-gray-500">
                  Review the attendance details before submitting this
                  report to HR.
                </p>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setShowDailyAttendanceModal(false)
                    }
                    disabled={submittingDailyReport}
                    className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50"
                  >
                    Close
                  </button>

                  <button
                    type="button"
                    onClick={submitDailyAttendanceToHR}
                    disabled={
                      submittingDailyReport ||
                      loadingAttendance ||
                      loadingTimesheets ||
                      Boolean(attendanceError) ||
                      Boolean(timesheetError) ||
                      dailyAttendanceRows.length === 0
                      // dailyReportSubmitted
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {dailyReportSubmitted ? (
                      <CheckCircle2 size={17} />
                    ) : (
                      <Send size={17} />
                    )}

                    {submittingDailyReport
                      ? dailyReportSubmitted
                        ? "Updating..."
                        : "Submitting..."
                      : dailyReportSubmitted
                        ? "Resubmit Updated Report"
                        : "Submit to HR"}
                  </button>
                </div>
              </div>
              </div>
            </div>,
            document.body
          )}

        {/* Employee Details Modal */}
        {selectedEmployeeDetails && (
          <Modal
            onClose={() => setSelectedEmployeeDetails(null)}
            title="Employee Details"
          >
            {(() => {
              const employee = selectedEmployeeDetails;

              const skills = formatProfileList(employee.skills);
              const certifications = formatProfileList(
                employee.certifications
              );

              const projects = getEmployeeProjects(employee);

              const firstName =
                employee.firstName ||
                employee.employee.trim().split(/\s+/)[0] ||
                "";

              const lastName =
                employee.lastName ||
                employee.employee
                  .trim()
                  .split(/\s+/)
                  .slice(1)
                  .join(" ") ||
                "";

              const shiftName =
                employee.shiftName || employee.shift || "";

              const shiftStart = formatShiftTime(
                employee.shiftStartTime
              );

              const shiftEnd = formatShiftTime(
                employee.shiftEndTime
              );

              // const shiftDisplay =
              //   shiftName ||
              //   (shiftStart || shiftEnd
              //     ? `${shiftStart || "-"} - ${shiftEnd || "-"}`
              //     : "-");

              return (
                <div className="space-y-5">
                  {/* Employee heading */}
                  <div className="flex items-center gap-4 rounded-xl border border-blue-100 bg-blue-50 p-4">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xl font-semibold text-white">
                      {firstName?.charAt(0)?.toUpperCase() || "E"}
                      {lastName?.charAt(0)?.toUpperCase() || ""}
                    </div>

                    <div className="min-w-0">
                      <h3 className="text-lg font-semibold text-gray-900">
                        {employee.employee}
                      </h3>

                      <p className="mt-1 text-sm text-gray-600">
                        {employee.designation || "Designation not available"}
                      </p>

                      <p className="mt-1 text-xs text-gray-500">
                        Employee ID: {employee.employeeId}
                      </p>
                    </div>
                  </div>

                  {/* Basic details */}
                  <div>
                    <div className="mb-3 flex items-center gap-2">
                      <UserRound
                        size={18}
                        className="text-blue-600"
                      />

                      <h3 className="text-sm font-semibold text-gray-900">
                        Basic Information
                      </h3>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <InfoCard
                        label="Employee ID"
                        value={employee.employeeId || "-"}
                      />

                      <InfoCard
                        label="First Name"
                        value={firstName || "-"}
                      />

                      <InfoCard
                        label="Last Name"
                        value={lastName || "-"}
                      />

                      <InfoCard
                        label="Designation"
                        value={employee.designation || "-"}
                      />
                    </div>
                  </div>

                  {/* Skills */}
                  {/* <div>
                    <div className="mb-3 flex items-center gap-2">
                      <GraduationCap
                        size={18}
                        className="text-blue-600"
                      />

                      <h3 className="text-sm font-semibold text-gray-900">
                        Skills
                      </h3>
                    </div> */}

                    {/* {skills.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {skills.map((skill, index) => (
                          <span
                            key={`${skill}-${index}`}
                            className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <EmptyProfileValue message="No skills available." />
                    )}
                  </div> */}

                  {/* Certifications */}
                  {/* <div>
                    <div className="mb-3 flex items-center gap-2">
                      <Award
                        size={18}
                        className="text-blue-600"
                      />

                      <h3 className="text-sm font-semibold text-gray-900">
                        Certifications
                      </h3>
                    </div>

                    {certifications.length > 0 ? (
                      <div className="space-y-2">
                        {certifications.map(
                          (certification, index) => (
                            <div
                              key={`${certification}-${index}`}
                              className="flex items-start gap-3 rounded-lg border border-gray-200 bg-white p-3"
                            >
                              <Award
                                size={17}
                                className="mt-0.5 shrink-0 text-amber-600"
                              />

                              <p className="text-sm font-medium text-gray-800">
                                {certification}
                              </p>
                            </div>
                          )
                        )}
                      </div>
                    ) : (
                      <EmptyProfileValue message="No certifications available." />
                    )}
                  </div> */}
                  {/* Timesheet Details */}
<div>
  <div className="mb-3 flex items-center gap-2">
    <FileText size={18} className="text-blue-600" />

    <h3 className="text-sm font-semibold text-gray-900">
      Timesheet Details
    </h3>
  </div>

  {(() => {
    const entries = getSubmittedTimesheets(employee);

    const totalHours = entries.reduce(
      (sum, entry) => sum + entry.hours,
      0
    );

    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <InfoCard
            label="Timesheet Date"
            value={formatDate(selectedDate)}
          />

          <InfoCard
            label="Timesheet Status"
            value={
              entries.length > 0
                ? "Submitted"
                : "Not Submitted"
            }
          />

          <InfoCard
            label="Total Timesheet Hours"
            value={`${totalHours.toFixed(2)} hrs`}
          />

          <InfoCard
            label="Total Entries"
            value={String(entries.length)}
          />
        </div>

        {entries.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border border-gray-200">
            <table className="w-full min-w-[500px] text-left text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3">Task</th>
                  <th className="px-4 py-3">Hours</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-4 py-3 font-medium text-gray-800">
                      {entry.project || "-"}
                    </td>

                    <td className="px-4 py-3 text-gray-600">
                      {entry.task || "-"}
                    </td>

                    <td className="px-4 py-3">
                      {entry.hours.toFixed(2)} hrs
                    </td>

                    <td className="px-4 py-3">
                      <StatusBadge status={entry.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyProfileValue message="No submitted timesheet entries for this date." />
        )}
      </div>
    );
  })()}
</div>

                  {/* Projects */}
                  <div>
                    <div className="mb-3 flex items-center gap-2">
                      <BriefcaseBusiness
                        size={18}
                        className="text-blue-600"
                      />

                      <h3 className="text-sm font-semibold text-gray-900">
                        Projects Worked On
                      </h3>
                    </div>

                    {projects.length > 0 ? (
                      <div className="space-y-2">
                        {projects.map((project, index) => (
                          <div
                            key={`${project}-${index}`}
                            className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white p-3"
                          >
                            <BriefcaseBusiness
                              size={17}
                              className="shrink-0 text-blue-600"
                            />

                            <span className="text-sm font-medium text-gray-800">
                              {project}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <EmptyProfileValue message="No submitted project entries found for the selected date." />
                    )}
                  </div>

                  {/* Shift */}
                  <div>
                    <div className="mb-3 flex items-center gap-2">
                      <Clock
                        size={18}
                        className="text-blue-600"
                      />

                      <h3 className="text-sm font-semibold text-gray-900">
                        Shift Details
                      </h3>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <InfoCard
                        label="Shift"
                        value={shiftName || "-"}
                      />

                      <InfoCard
                        label="Shift Timing"
                        value={
                          shiftStart || shiftEnd
                            ? `${shiftStart || "-"} - ${shiftEnd || "-"}`
                            : "-"
                        }
                      />
                    </div>
                  </div>

                  <div className="flex justify-end border-t border-gray-200 pt-4">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedEmployeeDetails(null)
                      }
                      className="rounded-lg border border-gray-300 bg-white px-5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                    >
                      Close
                    </button>
                  </div>
                </div>
              );
            })()}
          </Modal>
        )}

        {/* Timesheet Details Modal */}
        {selectedAttendanceTimesheet && (
          <Modal
            onClose={() =>
              setSelectedAttendanceTimesheet(null)
            }
            title={`Timesheet Details - ${selectedAttendanceTimesheet.employee}`}
          >
            {(() => {
              const entries = getSubmittedTimesheets(
                selectedAttendanceTimesheet
              );

              const totalHours = entries.reduce(
                (sum, entry) => sum + entry.hours,
                0
              );

              const overallStatus =
                entries.length > 0
                  ? "Submitted"
                  : "Not Submitted";

              return (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <InfoCard
                      label="Employee ID"
                      value={selectedAttendanceTimesheet.employeeId}
                    />

                    <InfoCard
                      label="Employee"
                      value={selectedAttendanceTimesheet.employee}
                    />

                    <InfoCard
                      label="Date"
                      value={formatDate(selectedDate)}
                    />

                    <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                      <p className="text-xs text-gray-500">
                        Timesheet Status
                      </p>

                      <div className="mt-2">
                        <StatusBadge status={overallStatus} />
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-gray-900">
                        Submitted Project and Task Details
                      </h3>

                      <span className="text-xs text-gray-500">
                        {entries.length} submitted entries
                      </span>
                    </div>

                    {entries.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-gray-300 px-4 py-8 text-center">
                        <Clock3
                          size={28}
                          className="mx-auto mb-2 text-gray-400"
                        />

                        <p className="text-sm font-semibold text-gray-700">
                          Not Submitted
                        </p>

                        <p className="mt-1 text-xs text-gray-500">
                          This employee has not submitted a timesheet
                          for the selected date.
                        </p>
                      </div>
                    ) : (
                      <div className="max-h-[350px] overflow-auto rounded-lg border border-gray-200">
                        <table className="w-full min-w-[600px] text-left text-sm">
                          <thead className="sticky top-0 bg-gray-50 text-gray-600">
                            <tr>
                              {[
                                "Employee ID",
                                "Project",
                                "Task",
                                "Hours",
                                "Status",
                              ].map((label) => (
                                <th
                                  key={label}
                                  className="whitespace-nowrap px-4 py-3 font-medium"
                                >
                                  {label}
                                </th>
                              ))}
                            </tr>
                          </thead>

                          <tbody className="divide-y divide-gray-100">
                            {entries.map((entry) => (
                              <tr
                                key={entry.id}
                                className="hover:bg-gray-50"
                              >
                                <td className="whitespace-nowrap px-4 py-3 text-gray-600">
                                  {entry.employeeId ||
                                    selectedAttendanceTimesheet.employeeId}
                                </td>

                                <td className="px-4 py-3 font-medium text-gray-900">
                                  {entry.project || "-"}
                                </td>

                                <td className="px-4 py-3 text-gray-600">
                                  {entry.task || "-"}
                                </td>

                                <td className="whitespace-nowrap px-4 py-3 font-medium text-gray-900">
                                  {entry.hours.toFixed(2)} hrs
                                </td>

                                <td className="px-4 py-3">
                                  <StatusBadge status={entry.status} />
                                </td>
                              </tr>
                            ))}
                          </tbody>

                          <tfoot className="border-t border-gray-200 bg-gray-50">
                            <tr>
                              <td
                                colSpan={3}
                                className="px-4 py-3 text-right font-semibold text-gray-700"
                              >
                                Total
                              </td>

                              <td className="whitespace-nowrap px-4 py-3 font-semibold text-gray-900">
                                {totalHours.toFixed(2)} hrs
                              </td>

                              <td />
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end border-t border-gray-200 pt-4">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedAttendanceTimesheet(null)
                      }
                      className="rounded-lg border border-gray-300 bg-white px-5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                    >
                      Close
                    </button>
                  </div>
                </div>
              );
            })()}
          </Modal>
        )}

        {/* HR Regularization Ticket Modal */}
        {ticketEmployee && (
          <Modal
            onClose={() => setTicketEmployee(null)}
            title="Raise HR Regularization Ticket"
          >
            <form
              onSubmit={submitTicket}
              className="space-y-4"
            >
              <div className="rounded-lg bg-gray-50 p-3">
                <p className="text-sm font-medium text-gray-900">
                  {ticketEmployee.employee}
                </p>

                <p className="mt-1 text-xs text-gray-500">
                  {ticketEmployee.employeeId} ·{" "}
                  {formatDate(ticketEmployee.date)}
                </p>

                <p className="mt-1 text-xs text-gray-500">
                  Recorded time: {ticketEmployee.checkIn} –{" "}
                  {ticketEmployee.checkOut}
                </p>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  Proposed Check In
                </label>

                <input
                  type="time"
                  required
                  value={proposedCheckIn}
                  onChange={(event) =>
                    setProposedCheckIn(event.target.value)
                  }
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  Proposed Check Out
                </label>

                <input
                  type="time"
                  required
                  value={proposedCheckOut}
                  onChange={(event) =>
                    setProposedCheckOut(event.target.value)
                  }
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  Reason for Regularization
                </label>

                <textarea
                  required
                  rows={4}
                  value={ticketReason}
                  onChange={(event) =>
                    setTicketReason(event.target.value)
                  }
                  placeholder="Explain why attendance needs correction..."
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>

              {ticketFormError && (
                <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  {ticketFormError}
                </p>
              )}

              <div className="flex justify-end gap-2 border-t pt-4">
                <button
                  type="button"
                  onClick={() => setTicketEmployee(null)}
                  className="rounded-lg border px-4 py-2 text-sm"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={savingTicket}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {savingTicket
                    ? "Submitting..."
                    : "Submit HR Ticket"}
                </button>
              </div>
            </form>
          </Modal>
        )}
      </div>

      <style jsx global>{`
        .manager-scrollbar {
          scrollbar-width: auto;
          scrollbar-color: #94a3b8 #f1f5f9;
        }

        .manager-scrollbar::-webkit-scrollbar {
          width: 10px;
          height: 10px;
        }

        .manager-scrollbar::-webkit-scrollbar-track {
          background: #f1f5f9;
          border-radius: 9999px;
        }

        .manager-scrollbar::-webkit-scrollbar-thumb {
          background: #94a3b8;
          border: 2px solid #f1f5f9;
          border-radius: 9999px;
        }

        .manager-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #64748b;
        }
      `}</style>
    </div>
  );
}

function StatCard({
  title,
  value,
  description,
  icon,
}: {
  title: string;
  value: string;
  description: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-gray-500">
          {title}
        </p>

        <span className="rounded-lg bg-blue-50 p-2 text-blue-600">
          {icon}
        </span>
      </div>

      <p className="mt-3 text-2xl font-semibold text-gray-900">
        {value}
      </p>

      <p className="mt-1 text-xs text-gray-500">
        {description}
      </p>
    </div>
  );
}

function DailyStatCard({
  title,
  value,
  icon,
  color,
}: {
  title: string;
  value: number;
  icon: React.ReactNode;
  color: "blue" | "green" | "orange" | "purple" | "cyan";
}) {
  const colors = {
    blue: "bg-blue-50 text-blue-600",
    green: "bg-green-50 text-green-600",
    orange: "bg-orange-50 text-orange-600",
    purple: "bg-purple-50 text-purple-600",
    cyan: "bg-cyan-50 text-cyan-600",
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-gray-500">
          {title}
        </p>

        <span className={`rounded-lg p-2 ${colors[color]}`}>
          {icon}
        </span>
      </div>

      <p className="mt-3 text-2xl font-semibold text-gray-900">
        {value}
      </p>
    </div>
  );
}

function InfoCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
      <p className="text-xs text-gray-500">{label}</p>

      <p className="mt-1 text-sm font-semibold text-gray-900">
        {value || "-"}
      </p>
    </div>
  );
}

function EmptyProfileValue({
  message,
}: {
  message: string;
}) {
  return (
    <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-5 text-center">
      <p className="text-sm text-gray-500">{message}</p>
    </div>
  );
}

function SectionHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="border-b border-gray-200 px-5 py-4">
      <h2 className="font-semibold text-gray-900">
        {title}
      </h2>

      <p className="mt-1 text-sm text-gray-500">
        {description}
      </p>
    </div>
  );
}

function LoadingState({
  label,
}: {
  label: string;
}) {
  return (
    <div className="flex items-center justify-center gap-2 px-5 py-12 text-sm text-gray-500">
      <RefreshCw size={18} className="animate-spin" />
      {label}
    </div>
  );
}

function ErrorState({
  message,
}: {
  message: string;
}) {
  return (
    <div className="m-5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
      <AlertCircle size={18} className="mt-0.5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-5 py-14 text-center">
      <div className="mb-3 rounded-full bg-gray-100 p-4 text-gray-500">
        <FileText size={28} />
      </div>

      <h3 className="font-medium text-gray-900">
        {title}
      </h3>

      <p className="mt-1 max-w-md text-sm text-gray-500">
        {description}
      </p>
    </div>
  );
}

function FooterCount({
  count,
  label,
}: {
  count: number;
  label: string;
}) {
  return (
    <div className="border-t border-gray-200 px-5 py-3 text-sm text-gray-500">
      Showing {count} {label}.
    </div>
  );
}

function StatusBadge({
  status,
}: {
  status: string;
}) {
  const normalized = status
    .toLowerCase()
    .replace(/[_-]/g, " ");

  let styles = "bg-gray-100 text-gray-700";

  if (
    normalized.includes("matched") ||
    normalized.includes("approved") ||
    normalized === "present" ||
    normalized === "wfh" ||
    normalized === "leave" ||
    normalized === "on leave" ||
    normalized === "resolved" ||
    normalized === "submitted" ||
    normalized === "completed"
  ) {
    styles = "bg-green-100 text-green-700";
  } else if (
    normalized.includes("mismatch") ||
    normalized.includes("missing") ||
    normalized.includes("rejected") ||
    normalized === "absent" ||
    normalized.includes("raise ticket to hr")
  ) {
    styles = "bg-red-100 text-red-700";
  } else if (
    normalized.includes("pending") ||
    normalized.includes("incomplete") ||
    normalized.includes("not checked") ||
    normalized.includes("not submitted") ||
    normalized.includes("raise ticket to employee")
  ) {
    styles = "bg-amber-100 text-amber-700";
  }

  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${styles}`}
    >
      {status}
    </span>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[calc(100dvh-2rem)] w-full min-w-0 max-w-3xl overflow-y-auto rounded-xl bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-4 sm:px-5">
          <h2 className="min-w-0 break-words font-semibold text-gray-900">
            {title}
          </h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-gray-100"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-4 sm:p-5">{children}</div>
      </div>
    </div>,
    document.body
  );
}