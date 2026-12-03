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
} from "lucide-react";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

type Tab =
  | "attendance"
  | "timesheets"
  | "reconciliation"
  | "tickets";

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
};

type DailyAttendanceRow = {
  employeeUuid: string;
  employeeId: string;
  employee: string;
  date: string;
  checkIn: string;
  checkOut: string;
  hours: number;
  workMode: string;
  status: "Present" | "Absent" | "WFH" | "On Leave";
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
  if (!value) return "-";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getWeekStart(value: string) {
  const date = new Date(`${value}T00:00:00`);
  const day = date.getDay();

  date.setDate(date.getDate() + (day === 0 ? -6 : 1 - day));

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function normalizeAttendance(item: any): Attendance {
  return {
    id: String(item.id ?? item.employeeUuid ?? item.employeeId),
    employee: item.employee || "Unknown employee",
    employeeId: item.employeeId || "-",
    employeeUuid: String(item.employeeUuid ?? item.employee_id ?? ""),
    date: String(item.date ?? item.attendance_date ?? "").slice(0, 10),
    checkIn:
      item.checkInFormatted ||
      item.checkIn ||
      formatTime(item.check_in_time),
    checkOut:
      item.checkOutFormatted ||
      item.checkOut ||
      formatTime(item.check_out_time),
    hours: Number(
      item.workingHours ?? item.hours ?? item.total_hours ?? 0
    ),
    status: item.status || "Not Checked In",
    workMode: item.workMode || item.work_mode || "WFO",
    isLate: Boolean(item.isLate ?? item.is_late),
    isRegularized: Boolean(
      item.isRegularized ?? item.is_regularized
    ),
  };
}

function normalizeTimesheet(item: any): Timesheet {
  return {
    id: String(item.id),
    timesheetId: String(item.timesheetId ?? item.id),
    employee: item.employee || "Unknown employee",
    employeeId: item.employeeId || "-",
    employeeUuid: String(item.employeeUuid ?? item.employee_id ?? ""),
    date: String(item.date ?? "").slice(0, 10),
    weekStartDate: item.weekStartDate || item.week_start_date || "",
    project: item.project || "",
    task: item.task || "",
    hours: Number(item.hours ?? 0),
    status: item.status || "submitted",
    submittedAt: item.submittedAt ?? item.submitted_at ?? null,
    managerComments:
      item.managerComments ?? item.manager_comments ?? null,
    billable: Boolean(item.billable),
  };
}

function normalizeTicket(item: any): CorrectionTicket {
  return {
    id: String(item.id),
    employee: item.employee || "Unknown employee",
    employeeId: item.employeeId || "-",
    employeeUuid: String(item.employeeUuid ?? item.employee_id ?? ""),
    date: String(item.date ?? item.attendance_date ?? "").slice(0, 10),
    reason: item.reason || "",
    proposedCheckIn:
      item.proposedCheckIn ?? item.proposed_check_in ?? "",
    proposedCheckOut:
      item.proposedCheckOut ?? item.proposed_check_out ?? "",
    status: item.status || "pending",
    rejectionReason:
      item.rejectionReason ?? item.rejection_reason ?? null,
    createdAt: item.createdAt ?? item.created_at ?? null,
  };
}

function getDailyStatus(item: Attendance): DailyAttendanceRow["status"] {
  const status = String(item.status || "")
    .toLowerCase()
    .replace(/[_-]/g, " ")
    .trim();

  const workMode = String(item.workMode || "")
    .toLowerCase()
    .replace(/[_-]/g, " ")
    .trim();

  if (status.includes("leave")) return "On Leave";

  if (
    status === "wfh" ||
    status.includes("work from home") ||
    workMode === "wfh" ||
    workMode.includes("work from home")
  ) {
    return "WFH";
  }

  if (status === "absent" || status === "not checked in") {
    return "Absent";
  }

  if (
    status === "present" ||
    status === "half day" ||
    status === "checked in" ||
    status === "checked out" ||
    Boolean(item.checkIn && item.checkIn !== "-")
  ) {
    return "Present";
  }

  return "Absent";
}

export default function AttendanceTimesheet() {
  const [activeTab, setActiveTab] = useState<Tab>("attendance");

  const [selectedDate, setSelectedDate] = useState(localDate());
  const [searchTerm, setSearchTerm] = useState("");

  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [timesheets, setTimesheets] = useState<Timesheet[]>([]);
  const [tickets, setTickets] = useState<CorrectionTicket[]>([]);

  const [loadingAttendance, setLoadingAttendance] = useState(false);
  const [loadingTimesheets, setLoadingTimesheets] = useState(false);
  const [loadingTickets, setLoadingTickets] = useState(false);

  const [attendanceError, setAttendanceError] = useState("");
  const [timesheetError, setTimesheetError] = useState("");
  const [ticketError, setTicketError] = useState("");

  const [refreshKey, setRefreshKey] = useState(0);

  const [selectedTimesheet, setSelectedTimesheet] =
    useState<Timesheet | null>(null);

  const [ticketEmployee, setTicketEmployee] =
    useState<Attendance | null>(null);

  const [ticketReason, setTicketReason] = useState("");
  const [proposedCheckIn, setProposedCheckIn] = useState("");
  const [proposedCheckOut, setProposedCheckOut] = useState("");
  const [savingTicket, setSavingTicket] = useState(false);
  const [ticketFormError, setTicketFormError] = useState("");
  const [ticketSuccess, setTicketSuccess] = useState("");

  // Daily attendance popup state

  const [showDailyAttendanceModal, setShowDailyAttendanceModal] =
    useState(false);

  const [submittingDailyReport, setSubmittingDailyReport] =
    useState(false);

  const [dailyReportSubmitted, setDailyReportSubmitted] =
    useState(false);

  const [dailyReportMessage, setDailyReportMessage] = useState("");
  const [dailyReportError, setDailyReportError] = useState("");
  const [submittedReportId, setSubmittedReportId] = useState("");

  const refresh = useCallback(() => {
    setRefreshKey((value) => value + 1);
  }, []);

  // Load team attendance

  useEffect(() => {
    const controller = new AbortController();

    async function loadAttendance() {
      setLoadingAttendance(true);
      setAttendanceError("");

      try {
        const response = await fetch(
          `/api/manager/attendance?date=${encodeURIComponent(selectedDate)}`,
          {
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.error || "Unable to load team attendance."
          );
        }

        const rows = result.attendance ?? result.records ?? [];
        setAttendance(rows.map(normalizeAttendance));
      } catch (error) {
        if (
          error instanceof Error &&
          error.name === "AbortError"
        ) {
          return;
        }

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

  // Load timesheets

  useEffect(() => {
    const controller = new AbortController();

    async function loadTimesheets() {
      setLoadingTimesheets(true);
      setTimesheetError("");

      try {
        const response = await fetch(
          `/api/manager/timesheets?date=${encodeURIComponent(selectedDate)}`,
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
      } catch (error) {
        if (
          error instanceof Error &&
          error.name === "AbortError"
        ) {
          return;
        }

        setTimesheets([]);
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

  // Load regularization tickets

  useEffect(() => {
    const controller = new AbortController();

    async function loadTickets() {
      setLoadingTickets(true);
      setTicketError("");

      try {
        const response = await fetch(
          `/api/manager/regularization-tickets?date=${encodeURIComponent(selectedDate)}`,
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
        if (
          error instanceof Error &&
          error.name === "AbortError"
        ) {
          return;
        }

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

  const filteredTimesheets = useMemo(
    () =>
      timesheets.filter(
        (item) =>
          item.date === selectedDate &&
          (!search ||
            item.employee.toLowerCase().includes(search) ||
            item.employeeId.toLowerCase().includes(search) ||
            item.project.toLowerCase().includes(search) ||
            item.task.toLowerCase().includes(search))
      ),
    [timesheets, selectedDate, search]
  );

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

  // Daily attendance data

  const dailyAttendanceRows = useMemo<DailyAttendanceRow[]>(() => {
    return attendance
      .filter((item) => item.date === selectedDate)
      .map((item) => {
        const status = getDailyStatus(item);

        let remarks = "-";

        if (status === "Absent") {
          remarks = "No attendance recorded";
        } else if (status === "On Leave") {
          remarks = "Leave recorded";
        } else if (status === "WFH") {
          remarks = "Working from home";
        } else if (item.isLate) {
          remarks = "Late check-in";
        } else if (item.isRegularized) {
          remarks = "Attendance regularized";
        }

        return {
          employeeUuid: item.employeeUuid,
          employeeId: item.employeeId,
          employee: item.employee,
          date: item.date,
          checkIn: item.checkIn,
          checkOut: item.checkOut,
          hours: item.hours,
          workMode: item.workMode || "-",
          status,
          remarks,
        };
      });
  }, [attendance, selectedDate]);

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
          item.status.toLowerCase().includes(search)
      ),
    [dailyAttendanceRows, search]
  );

  // Reconciliation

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
      .filter((item) => item.date === selectedDate)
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
          attendanceRecord!.status.toLowerCase() !== "not checked in";

        const timesheetAvailable = employeeTimesheets.length > 0;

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

  const presentCount = filteredAttendance.filter((item) =>
    ["Present", "WFH"].includes(getDailyStatus(item))
  ).length;

  const absentCount = filteredAttendance.filter(
    (item) => getDailyStatus(item) === "Absent"
  ).length;

  const mismatchCount = reconciliation.filter(
    (item) => item.result !== "Matched"
  ).length;

  // Submit daily attendance to HR

  async function submitDailyAttendanceToHR() {
    if (dailyReportSubmitted || submittingDailyReport) return;

    if (loadingAttendance) {
      setDailyReportError(
        "Please wait until attendance loading is complete."
      );
      return;
    }

    if (attendanceError) {
      setDailyReportError(attendanceError);
      return;
    }

    if (dailyAttendanceRows.length === 0) {
      setDailyReportError(
        "No team attendance records are available for this date."
      );
      return;
    }

    setSubmittingDailyReport(true);
    setDailyReportError("");
    setDailyReportMessage("");

    try {
      const response = await fetch(
        "/api/manager/daily-attendance",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            attendanceDate: selectedDate,
            summary: dailySummary,
            employees: dailyAttendanceRows,
          }),
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error ||
            "Unable to submit daily attendance to HR."
        );
      }

      setDailyReportSubmitted(true);
      setSubmittedReportId(result.report?.id || "");

      setDailyReportMessage(
        "Daily attendance report successfully submitted to HR."
      );
    } catch (error) {
      setDailyReportError(
        error instanceof Error
          ? error.message
          : "Unable to submit daily attendance."
      );
    } finally {
      setSubmittingDailyReport(false);
    }
  }

  // Regularization ticket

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
        "/api/manager/regularization-tickets",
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
        "HR regularization ticket raised successfully."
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
      id: "timesheets" as Tab,
      label: "Team Timesheets",
      icon: FileText,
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
  }

  return (
    <div className="h-full min-h-0 max-h-[calc(100vh-2rem)] overflow-y-auto overflow-x-hidden manager-scrollbar pr-2">
      <div className="space-y-6 pb-6">
        {/* Page heading */}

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

        {/* Summary cards */}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            title="Assigned Team"
            value={loadingAttendance ? "..." : String(attendance.length)}
            description="Employees returned by manager attendance API"
            icon={<Users size={20} />}
          />

          <StatCard
            title="Present Employees"
            value={loadingAttendance ? "..." : String(presentCount)}
            description="Present / WFH employees"
            icon={<CheckCircle2 size={20} />}
          />

          <StatCard
            title="Absent"
            value={loadingAttendance ? "..." : String(absentCount)}
            description="Employees absent on selected date"
            icon={<AlertCircle size={20} />}
          />

          <StatCard
            title="Mismatches"
            value={String(mismatchCount)}
            description="Missing or different records"
            icon={<GitCompareArrows size={20} />}
          />
        </div>

        {/* Search, date and Daily Attendance button */}

        <div className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 md:flex-row md:items-center md:justify-between">
          <div className="relative w-full md:max-w-sm">
            <Search
              size={18}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
            />

            <input
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search employee, project or task..."
              className="w-full rounded-lg border border-gray-300 py-2 pl-10 pr-3 text-sm outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <CalendarDays size={18} className="text-gray-500" />

            <input
              type="date"
              value={selectedDate}
              onChange={(event) => changeDate(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />

            <button
              type="button"
              onClick={() => {
                setDailyReportError("");
                setShowDailyAttendanceModal(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700"
            >
              <CalendarDays size={16} />
              Daily Attendance
            </button>
          </div>
        </div>

        {/* Navigation tabs */}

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

        {/* Team Attendance */}

        {activeTab === "attendance" && (
          <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            <SectionHeader
              title="Assigned Team Attendance"
              description={`Attendance and team status for ${formatDate(selectedDate)}.`}
            />

            {loadingAttendance ? (
              <LoadingState label="Loading team attendance..." />
            ) : attendanceError ? (
              <ErrorState message={attendanceError} />
            ) : filteredAttendance.length === 0 ? (
              <EmptyState
                title="No team members or attendance returned"
                description="Check that the manager attendance API returns all assigned employees, including employees who have not checked in."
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
                        "Clock In",
                        "Clock Out",
                        "Hours",
                        "Work Mode",
                        "Status",
                      ].map((label) => (
                        <th key={label} className="px-5 py-3 font-medium">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-gray-100">
                    {filteredAttendance.map((item) => (
                      <tr key={item.id} className="hover:bg-gray-50">
                        <td className="px-5 py-3 font-medium text-gray-900">
                          {item.employee}
                        </td>
                        <td className="px-5 py-3 text-gray-600">
                          {item.employeeId}
                        </td>
                        <td className="px-5 py-3 text-gray-600">
                          {formatDate(item.date)}
                        </td>
                        <td className="px-5 py-3 text-gray-600">
                          {item.checkIn}
                        </td>
                        <td className="px-5 py-3 text-gray-600">
                          {item.checkOut}
                        </td>
                        <td className="px-5 py-3 text-gray-600">
                          {item.hours.toFixed(2)} hrs
                        </td>
                        <td className="px-5 py-3 text-gray-600">
                          {item.workMode || "-"}
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge status={item.status} />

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
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <FooterCount
              count={filteredAttendance.length}
              label="team members"
            />
          </section>
        )}

        {/* Team Timesheets */}

        {activeTab === "timesheets" && (
          <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            <SectionHeader
              title="Employee Timesheets"
              description={`Submitted timesheet entries for ${formatDate(selectedDate)}. Week starts ${formatDate(getWeekStart(selectedDate))}.`}
            />

            {loadingTimesheets ? (
              <LoadingState label="Loading team timesheets..." />
            ) : timesheetError ? (
              <ErrorState message={timesheetError} />
            ) : filteredTimesheets.length === 0 ? (
              <EmptyState
                title="No submitted timesheets found"
                description="No submitted timesheet entries were returned for your assigned team on this date."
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
                        "Project",
                        "Task",
                        "Hours",
                        "Billable",
                        "Status",
                        "Action",
                      ].map((label) => (
                        <th key={label} className="px-5 py-3 font-medium">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-gray-100">
                    {filteredTimesheets.map((item) => (
                      <tr key={item.id} className="hover:bg-gray-50">
                        <td className="px-5 py-3 font-medium text-gray-900">
                          {item.employee}
                        </td>
                        <td className="px-5 py-3 text-gray-600">
                          {item.employeeId}
                        </td>
                        <td className="px-5 py-3 text-gray-600">
                          {formatDate(item.date)}
                        </td>
                        <td className="px-5 py-3 text-gray-600">
                          {item.project || "-"}
                        </td>
                        <td className="max-w-[220px] truncate px-5 py-3 text-gray-600">
                          {item.task || "-"}
                        </td>
                        <td className="px-5 py-3 font-medium">
                          {item.hours.toFixed(1)} hrs
                        </td>
                        <td className="px-5 py-3 text-gray-600">
                          {item.billable ? "Yes" : "No"}
                        </td>
                        <td className="px-5 py-3">
                          <StatusBadge status={item.status} />
                        </td>
                        <td className="px-5 py-3">
                          <button
                            type="button"
                            onClick={() => setSelectedTimesheet(item)}
                            className="font-medium text-blue-600 hover:text-blue-800"
                          >
                            View details
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <FooterCount
              count={filteredTimesheets.length}
              label="timesheet entries"
            />
          </section>
        )}

        {/* Reconciliation */}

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
                description="The attendance API must return all employees assigned to this reporting manager."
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
                        <th key={label} className="px-5 py-3 font-medium">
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

        {/* HR Regularization Tickets */}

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
                        <th key={label} className="px-5 py-3 font-medium">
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

        {/* Daily Attendance Popup */}

        {showDailyAttendanceModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-5"
            onClick={() => {
              if (!submittingDailyReport) {
                setShowDailyAttendanceModal(false);
              }
            }}
          >
            <div
              className="flex max-h-[95vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              {/* Popup header */}

              <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-5 py-4 sm:px-6">
                <div>
                  <h2 className="text-xl font-semibold text-gray-900">
                    Daily Attendance Report
                  </h2>

                  <p className="mt-1 text-sm text-gray-500">
                    Review your team's attendance for{" "}
                    <span className="font-medium text-gray-700">
                      {formatDate(selectedDate)}
                    </span>
                    .
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowDailyAttendanceModal(false)}
                  disabled={submittingDailyReport}
                  aria-label="Close daily attendance"
                  className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-50"
                >
                  <X size={22} />
                </button>
              </div>

              {/* Popup body */}

              <div className="flex-1 space-y-5 overflow-y-auto manager-scrollbar p-5 sm:p-6">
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

                {/* Daily attendance summary */}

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

                {/* Employee attendance table */}

                <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                  <SectionHeader
                    title="Employee Daily Attendance"
                    description={`Employee-wise attendance for ${formatDate(selectedDate)}.`}
                  />

                  {loadingAttendance ? (
                    <LoadingState label="Loading daily attendance..." />
                  ) : attendanceError ? (
                    <ErrorState message={attendanceError} />
                  ) : filteredDailyAttendance.length === 0 ? (
                    <EmptyState
                      title="No team attendance data"
                      description="No employee records were returned by the manager attendance API for this date."
                    />
                  ) : (
                    <div className="max-h-[420px] overflow-auto manager-scrollbar">
                      <table className="w-full min-w-[950px] text-left text-sm">
                        <thead className="sticky top-0 z-10 bg-gray-50 text-gray-600">
                          <tr>
                            {[
                              "S.No",
                              "Employee ID",
                              "Employee Name",
                              "Check In",
                              "Check Out",
                              "Work Mode",
                              "Status",
                              "Remarks",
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
                          {filteredDailyAttendance.map((item, index) => (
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

                              <td className="px-5 py-3 text-gray-600">
                                {item.checkIn}
                              </td>

                              <td className="px-5 py-3 text-gray-600">
                                {item.checkOut}
                              </td>

                              <td className="px-5 py-3 text-gray-600">
                                {item.workMode}
                              </td>

                              <td className="px-5 py-3">
                                <StatusBadge status={item.status} />
                              </td>

                              <td className="px-5 py-3 text-gray-600">
                                {item.remarks}
                              </td>
                            </tr>
                          ))}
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

              {/* Popup footer */}

              <div className="flex flex-col-reverse gap-3 border-t border-gray-200 bg-gray-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <p className="text-xs text-gray-500">
                  Review the attendance details before submitting this report to HR.
                </p>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDailyAttendanceModal(false)}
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
                      Boolean(attendanceError) ||
                      dailyAttendanceRows.length === 0 ||
                      dailyReportSubmitted
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {dailyReportSubmitted ? (
                      <CheckCircle2 size={17} />
                    ) : (
                      <Send size={17} />
                    )}

                    {submittingDailyReport
                      ? "Submitting..."
                      : dailyReportSubmitted
                        ? "Submitted to HR"
                        : "Submit to HR"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Timesheet details modal */}

        {selectedTimesheet && (
          <Modal
            onClose={() => setSelectedTimesheet(null)}
            title="Timesheet Details"
          >
            <div className="space-y-4">
              <DetailRow
                label="Employee"
                value={selectedTimesheet.employee}
              />
              <DetailRow
                label="Employee ID"
                value={selectedTimesheet.employeeId}
              />
              <DetailRow
                label="Date"
                value={formatDate(selectedTimesheet.date)}
              />
              <DetailRow
                label="Project"
                value={selectedTimesheet.project || "-"}
              />
              <DetailRow
                label="Task"
                value={selectedTimesheet.task || "-"}
              />
              <DetailRow
                label="Hours"
                value={`${selectedTimesheet.hours.toFixed(2)} hrs`}
              />
              <DetailRow
                label="Billable"
                value={selectedTimesheet.billable ? "Yes" : "No"}
              />
              <DetailRow
                label="Status"
                value={selectedTimesheet.status}
              />
              <DetailRow
                label="Submitted At"
                value={formatTime(selectedTimesheet.submittedAt)}
              />
              <DetailRow
                label="Manager Comments"
                value={
                  selectedTimesheet.managerComments || "No comments"
                }
              />
            </div>
          </Modal>
        )}

        {/* Raise HR ticket modal */}

        {ticketEmployee && (
          <Modal
            onClose={() => setTicketEmployee(null)}
            title="Raise HR Regularization Ticket"
          >
            <form onSubmit={submitTicket} className="space-y-4">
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
                  {savingTicket ? "Submitting..." : "Submit HR Ticket"}
                </button>
              </div>
            </form>
          </Modal>
        )}
      </div>

      {/* Scrollbar styling */}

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

/* Summary card */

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

/* Daily attendance summary card */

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

function SectionHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="border-b border-gray-200 px-5 py-4">
      <h2 className="font-semibold text-gray-900">{title}</h2>

      <p className="mt-1 text-sm text-gray-500">
        {description}
      </p>
    </div>
  );
}

function LoadingState({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-2 px-5 py-12 text-sm text-gray-500">
      <RefreshCw size={18} className="animate-spin" />
      {label}
    </div>
  );
}

function ErrorState({ message }: { message: string }) {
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

      <h3 className="font-medium text-gray-900">{title}</h3>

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

function StatusBadge({ status }: { status: string }) {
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
    normalized === "resolved"
  ) {
    styles = "bg-green-100 text-green-700";
  } else if (
    normalized.includes("mismatch") ||
    normalized.includes("missing") ||
    normalized.includes("rejected") ||
    normalized === "absent"
  ) {
    styles = "bg-red-100 text-red-700";
  } else if (
    normalized.includes("pending") ||
    normalized.includes("submitted") ||
    normalized.includes("incomplete") ||
    normalized.includes("not checked")
  ) {
    styles = "bg-amber-100 text-amber-700";
  }

  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${styles}`}
    >
      {status}
    </span>
  );
}

function DetailRow({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <p className="text-sm text-gray-500">{label}</p>

      <p className="max-w-[65%] break-words text-right text-sm font-medium text-gray-900">
        {value}
      </p>
    </div>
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
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
          <h2 className="font-semibold text-gray-900">{title}</h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}