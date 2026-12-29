"use client";

import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Plus,
  Save,
  Send,
  Timer,
  Trash2,
  X,
} from "lucide-react";

import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";

import type { Project } from "@/lib/types";

type TimesheetStatus = "draft" | "submitted";
type TimesheetViewMode = "day" | "week" | "month" | "list";
type TimesheetTab = "mine" | "team";

interface TimesheetEntry {
  id: string;
  task: string;
  description: string;
  projectId: string;
  billable: boolean;
  hours: Record<string, number>;
  statusByWeek: Record<string, TimesheetStatus>;
}

interface TimesheetViewProps {
  employeeId: string;
  projects: Project[];
}

interface TimesheetApiResponse {
  benchTasks?: Array<{ id: string; title: string; task_type?: string }>;
  success?: boolean;
  message?: string;
  error?: string;
  submittedDates?: string[];
  timesheet?: {
    id?: string;
    status?: string;
    timesheet_data?: {
      entries?: unknown[];
      comments?: Record<string, string> | string;
      submittedDates?: string[];
    };
  } | null;
}

const CUSTOM_PROJECT_PREFIX = "custom:";

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function localDateString(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}`;
}

function monthString(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

function addDays(dateString: string, amount: number) {
  const date = new Date(`${dateString}T12:00:00`);
  date.setDate(date.getDate() + amount);
  return localDateString(date);
}

function weekStart(dateString: string) {
  const date = new Date(`${dateString}T12:00:00`);

  return addDays(dateString, -((date.getDay() + 6) % 7));
}

function dateLabel(
  dateString: string,
  options: Intl.DateTimeFormatOptions
) {
  return new Date(`${dateString}T12:00:00`).toLocaleDateString(
    "en-US",
    options
  );
}

function datesInWeek(startDate: string) {
  return Array.from({ length: 7 }, (_, index) =>
    addDays(startDate, index)
  );
}

function datesInMonth(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const totalDays = new Date(year, monthNumber, 0).getDate();

  return Array.from({ length: totalDays }, (_, index) => {
    return `${month}-${pad(index + 1)}`;
  });
}

function hoursForDate(entry: TimesheetEntry, date: string) {
  return entry.hours[date] || 0;
}

function normalizeTimesheetEntry(
  value: unknown,
  index: number
): TimesheetEntry | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const entry = value as Record<string, unknown>;

  const rawHours =
    entry.hours &&
    typeof entry.hours === "object" &&
    !Array.isArray(entry.hours)
      ? (entry.hours as Record<string, unknown>)
      : {};

  const hours: Record<string, number> = {};

  Object.entries(rawHours).forEach(([date, value]) => {
    if (
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= 24
    ) {
      hours[date] = value;
    }
  });

  const rawStatuses =
    entry.statusByWeek &&
    typeof entry.statusByWeek === "object" &&
    !Array.isArray(entry.statusByWeek)
      ? (entry.statusByWeek as Record<string, unknown>)
      : {};

  const statusByWeek: Record<string, TimesheetStatus> = {};

  Object.entries(rawStatuses).forEach(([week, status]) => {
    if (status === "draft" || status === "submitted") {
      statusByWeek[week] = status;
    }
  });

  const task =
    typeof entry.task === "string"
      ? entry.task
      : typeof entry.description === "string"
        ? entry.description
        : "";
  const description =
    typeof entry.task === "string" &&
    typeof entry.description === "string"
      ? entry.description
      : "";

  const projectId =
    typeof entry.projectId === "string" ||
    typeof entry.projectId === "number"
      ? String(entry.projectId)
      : typeof entry.project === "string"
        ? entry.project
        : typeof entry.projectName === "string"
          ? `${CUSTOM_PROJECT_PREFIX}${entry.projectName}`
          : "";

  return {
    id:
      entry.id !== undefined && entry.id !== null
        ? String(entry.id)
        : `entry-${index}`,
    task,
    description,
    projectId,
    billable:
      typeof entry.billable === "boolean"
        ? entry.billable
        : false,
    hours,
    statusByWeek,
  };
}

function formatHours(hours: number) {
  return `${hours.toFixed(1)} hrs`;
}

function getProjectName(projectId: string, projects: Project[]) {
  if (projectId.startsWith(CUSTOM_PROJECT_PREFIX)) {
    return projectId.slice(CUSTOM_PROJECT_PREFIX.length);
  }

  return (
    projects.find((project) => project.id === projectId)?.name ||
    "Project"
  );
}

async function readApiResponse(
  response: Response
): Promise<TimesheetApiResponse> {
  const contentType = response.headers.get("content-type") || "";

  if (!contentType.includes("application/json")) {
    const responseText = await response.text();

    throw new Error(
      `Timesheet API returned a non-JSON response (${response.status}). Check app/api/employees/timesheets/route.ts. ${responseText.slice(
        0,
        150
      )}`
    );
  }

  return response.json();
}

export default function TimesheetView({
  employeeId,
  projects,
}: TimesheetViewProps) {
  const today = new Date();
  const todayString = localDateString(today);
  const currentMonth = monthString(today);

  const [month, setMonth] = useState(monthString(today));
  const [selectedDate, setSelectedDate] = useState(todayString);
  const [selectedWeek, setSelectedWeek] = useState(
    weekStart(todayString)
  );

  const [entries, setEntries] = useState<TimesheetEntry[]>([]);
  const [benchTasks, setBenchTasks] = useState<Array<{ id: string; title: string; task_type?: string }>>([]);
  const [comments, setComments] = useState<Record<string, string>>({});
  const [submittedDates, setSubmittedDates] = useState<string[]>([]);

  const [activeTab, setActiveTab] = useState<TimesheetTab>("mine");
  const [viewMode, setViewMode] = useState<TimesheetViewMode>("week");

  const [projectFilter, setProjectFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [appliedProjectFilter, setAppliedProjectFilter] =
    useState("all");
  const [appliedStatusFilter, setAppliedStatusFilter] =
    useState("all");

  const [isAddingEntry, setIsAddingEntry] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [newTask, setNewTask] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newProjectName, setNewProjectName] = useState(
    projects[0]?.name || ""
  );
  const [newEntryBillable, setNewEntryBillable] = useState(true);

  const [notice, setNotice] = useState("");
  const [storageError, setStorageError] = useState("");

  const [hasLoaded, setHasLoaded] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const weekDates = useMemo(
    () => datesInWeek(selectedWeek),
    [selectedWeek]
  );

  const visibleDates = useMemo(() => {
    if (viewMode === "day") return [selectedDate];
    if (viewMode === "month") return datesInMonth(month);
    return weekDates;
  }, [viewMode, selectedDate, month, weekDates]);

  // Calculate submission status separately for each date.
  const isSelectedDateSubmitted =
    submittedDates.includes(selectedDate);

  const isWeekFullySubmitted = weekDates.every((date) =>
    submittedDates.includes(date)
  );

  const isVisiblePeriodFullySubmitted =
    visibleDates.length > 0 &&
    visibleDates.every((date) =>
      submittedDates.includes(date)
    );

  const isCurrentPeriodSubmitted =
    viewMode === "day"
      ? isSelectedDateSubmitted
      : viewMode === "week"
        ? isWeekFullySubmitted
        : isVisiblePeriodFullySubmitted;

  const activeCommentKey =
    viewMode === "day" ? selectedDate : selectedWeek;

  // =====================================================
  // LOAD TIMESHEET FROM DATABASE
  // =====================================================

  useEffect(() => {
    let cancelled = false;

    async function loadTimesheet() {
      setHasLoaded(false);
      setStorageError("");
      setNotice("");

      try {
        const response = await fetch(
          `/api/employees/timesheets?weekStartDate=${encodeURIComponent(
            selectedWeek
          )}`,
          {
            method: "GET",
            cache: "no-store",
          }
        );

        const result = await readApiResponse(response);

        if (!response.ok || result.success === false) {
          throw new Error(
            result.error ||
              result.message ||
              "Unable to load your timesheet."
          );
        }

        if (cancelled) return;

        if (Array.isArray(result.benchTasks)) {
          setBenchTasks(result.benchTasks);
          if (!newProjectName && result.benchTasks.length > 0) {
            setNewProjectName(result.benchTasks[0].title);
          }
        }

        const databaseStatus = result.timesheet?.status;
        const savedData = result.timesheet?.timesheet_data;

        const savedComments =
          savedData?.comments &&
          typeof savedData.comments === "object" &&
          !Array.isArray(savedData.comments)
            ? savedData.comments
            : {};

        let savedSubmittedDates = Array.isArray(
          result.submittedDates
        )
          ? result.submittedDates
          : Array.isArray(savedData?.submittedDates)
            ? savedData.submittedDates
            : [];

        savedSubmittedDates = savedSubmittedDates.filter(
          (date): date is string =>
            typeof date === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(date)
        );

        // Support older weekly submissions.
        if (
          databaseStatus === "submitted" &&
          savedSubmittedDates.length === 0
        ) {
          savedSubmittedDates = [...weekDates];
        }

        setSubmittedDates((current) => {
          const datesFromOtherWeeks = current.filter(
            (date) => !weekDates.includes(date)
          );

          return Array.from(
            new Set([
              ...datesFromOtherWeeks,
              ...savedSubmittedDates,
            ])
          );
        });

        const savedEntries = Array.isArray(savedData?.entries)
          ? savedData.entries
              .map((entry, index) =>
                normalizeTimesheetEntry(entry, index)
              )
              .filter(
                (entry): entry is TimesheetEntry =>
                  entry !== null
              )
          : [];

        setEntries((current) => {
          const savedIds = new Set(
            savedEntries.map((entry) => entry.id)
          );

          // Remove the currently loaded week's old data
          // while retaining entries from other weeks.
          const existingWithoutWeek = current
            .map((entry) => {
              const nextHours = { ...entry.hours };

              weekDates.forEach((date) => {
                delete nextHours[date];
              });

              const nextStatuses = {
                ...entry.statusByWeek,
              };

              delete nextStatuses[selectedWeek];

              return {
                ...entry,
                hours: nextHours,
                statusByWeek: nextStatuses,
              };
            })
            .filter((entry) => {
              const hasOtherWeekHours =
                Object.keys(entry.hours).length > 0;

              return hasOtherWeekHours;
            });

          const merged = new Map<string, TimesheetEntry>();

          existingWithoutWeek.forEach((entry) => {
            merged.set(entry.id, entry);
          });

          savedEntries.forEach((savedEntry) => {
            const existingEntry = current.find(
              (entry) => entry.id === savedEntry.id
            );

            merged.set(savedEntry.id, {
              ...savedEntry,
              hours: {
                ...(existingEntry?.hours || {}),
                ...savedEntry.hours,
              },
              statusByWeek: {
                ...(existingEntry?.statusByWeek || {}),
                ...savedEntry.statusByWeek,
              },
            });
          });

          return Array.from(merged.values());
        });

        setComments((current) => ({
          ...current,
          ...savedComments,
        }));
      } catch (error) {
        if (!cancelled) {
          console.error("Timesheet load error:", error);

          setStorageError(
            error instanceof Error
              ? error.message
              : "Unable to load your timesheet."
          );
        }
      } finally {
        if (!cancelled) {
          setHasLoaded(true);
        }
      }
    }

    loadTimesheet();

    return () => {
      cancelled = true;
    };
  }, [employeeId, selectedWeek]);

  // =====================================================
  // PROJECT FILTERS
  // =====================================================

  const projectFilterOptions = useMemo(() => {
    const customProjects = entries
      .filter((entry) =>
        entry.projectId.startsWith(CUSTOM_PROJECT_PREFIX)
      )
      .map((entry) => ({
        id: entry.projectId,
        name: getProjectName(entry.projectId, projects),
      }));

    const uniqueCustomProjects = Array.from(
      new Map(
        customProjects.map((project) => [project.id, project])
      ).values()
    );

    return [
      ...projects,
      ...benchTasks.map((t) => ({ id: `task:${t.id}`, name: t.title })),
      ...uniqueCustomProjects,
    ];
  }, [entries, projects, benchTasks]);

  const filteredEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (
        appliedProjectFilter !== "all" &&
        entry.projectId !== appliedProjectFilter
      ) {
        return false;
      }

      if (appliedStatusFilter !== "all") {
        const datesWithHours = visibleDates.filter(
          (date) => hoursForDate(entry, date) > 0
        );

        const matchesStatus = datesWithHours.some((date) => {
          const status = submittedDates.includes(date)
            ? "submitted"
            : "draft";

          return status === appliedStatusFilter;
        });

        if (!matchesStatus) return false;
      }

      return true;
    });
  }, [
    appliedProjectFilter,
    appliedStatusFilter,
    entries,
    visibleDates,
    submittedDates,
  ]);

  // =====================================================
  // STATISTICS
  // =====================================================

  const periodStats = useMemo(() => {
    return filteredEntries.reduce(
      (totals, entry) => {
        for (const date of visibleDates) {
          const hours = hoursForDate(entry, date);

          if (!hours) continue;

          totals.total += hours;

          if (entry.billable) {
            totals.billable += hours;
          }

          if (submittedDates.includes(date)) {
            totals.submitted += hours;
          } else {
            totals.pending += hours;
          }
        }

        return totals;
      },
      {
        total: 0,
        submitted: 0,
        pending: 0,
        billable: 0,
      }
    );
  }, [filteredEntries, visibleDates, submittedDates]);

  const totalsByDate = visibleDates.map((date) =>
    filteredEntries.reduce(
      (total, entry) => total + hoursForDate(entry, date),
      0
    )
  );

  const totalVisibleHours = totalsByDate.reduce(
    (total, hours) => total + hours,
    0
  );

  // =====================================================
  // UPDATE HOURS
  // =====================================================

  const updateHours = (
    entryId: string,
    date: string,
    value: string
  ) => {
    if (!hasLoaded || isSaving || date > todayString) return;

    // Lock only the submitted date.
    if (submittedDates.includes(date)) {
      setNotice("This date has already been submitted.");
      return;
    }

    const parsed = Number(value);

    const hours =
      value === "" || !Number.isFinite(parsed)
        ? 0
        : Math.min(Math.max(parsed, 0), 24);

    setEntries((current) =>
      current.map((entry) => {
        if (entry.id !== entryId) return entry;

        const nextHours = { ...entry.hours };

        if (hours === 0) {
          delete nextHours[date];
        } else {
          nextHours[date] = hours;
        }

        return {
          ...entry,
          hours: nextHours,
        };
      })
    );
  };

  // =====================================================
  // ADD ENTRY
  // =====================================================

  const addEntry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (
      !hasLoaded ||
      isSaving ||
      isCurrentPeriodSubmitted
    ) {
      return;
    }

    const task = newTask.trim();
    const description = newDescription.trim();
    const projectName = newProjectName.trim();

    if (!task || !projectName) {
      setNotice("Enter a task name and project name.");
      return;
    }

    const existingProject = projects.find(
      (project) =>
        project.name.trim().toLowerCase() ===
        projectName.toLowerCase()
    );

    const projectId = existingProject
      ? existingProject.id
      : `${CUSTOM_PROJECT_PREFIX}${projectName}`;

    const entry: TimesheetEntry = {
      id: crypto.randomUUID(),
      task,
      description,
      projectId,
      billable: newEntryBillable,
      hours: {},
      statusByWeek: {},
    };

    setEntries((current) => [...current, entry]);

    setProjectFilter("all");
    setAppliedProjectFilter("all");
    setStatusFilter("all");
    setAppliedStatusFilter("all");

    setNewTask("");
    setNewDescription("");
    setNewProjectName(projects[0]?.name || "");
    setIsAddingEntry(false);

    setNotice(
      existingProject
        ? "Time entry added. Enter your hours, then save."
        : `Time entry added with custom project "${projectName}". Enter your hours, then save.`
    );
  };

  // =====================================================
  // REMOVE ENTRY
  // =====================================================

  const removeEntry = (entryId: string) => {
    if (!hasLoaded || isSaving) return;

    const entry = entries.find(
      (item) => item.id === entryId
    );

    if (!entry) return;

    // Do not remove an entry that contains submitted hours.
    const hasSubmittedHours = submittedDates.some(
      (date) => hoursForDate(entry, date) > 0
    );

    if (hasSubmittedHours) {
      setNotice(
        "This task contains submitted hours and cannot be removed."
      );
      return;
    }

    setEntries((current) =>
      current.filter((item) => item.id !== entryId)
    );

    setNotice(
      "Time entry removed. Save your timesheet to keep this change."
    );
  };

  // =====================================================
  // SAVE OR SUBMIT DAILY/WEEKLY TIMESHEET
  // =====================================================

  const saveTimesheet = async (
    action: "save" | "submit"
  ) => {
    if (!hasLoaded || isSaving) return;

    const isDailyMode = viewMode === "day";

    if (
      isDailyMode &&
      submittedDates.includes(selectedDate)
    ) {
      setNotice("This date has already been submitted.");
      return;
    }

    if (!isDailyMode && isWeekFullySubmitted) {
      setNotice(
        "All days in this week have already been submitted."
      );
      return;
    }

    // Day mode sends only one date.
    // Week, month and list modes use the selected week.
    const targetDates = isDailyMode
      ? [selectedDate]
      : weekDates;

    const requestEntries = entries
      .map((entry) => {
        const selectedHours: Record<string, number> = {};

        targetDates.forEach((date) => {
          const hours = entry.hours[date];

          if (
            typeof hours === "number" &&
            hours > 0
          ) {
            selectedHours[date] = hours;
          }
        });

        return {
          ...entry,
          hours: selectedHours,
          statusByWeek: {
            ...entry.statusByWeek,
            [selectedWeek]:
              action === "submit" ? "submitted" : "draft",
          },
        };
      })
      .filter(
        (entry) => Object.keys(entry.hours).length > 0
      );

    const hasHours = requestEntries.some((entry) =>
      Object.values(entry.hours).some(
        (hours) => hours > 0
      )
    );

    if (action === "submit" && !hasHours) {
      setNotice(
        isDailyMode
          ? "Add hours for this date before submitting."
          : "Add hours to at least one task before submitting."
      );
      return;
    }

    setIsSaving(true);
    setNotice("");
    setStorageError("");

    try {
      const response = await fetch(
        "/api/employees/timesheets",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            weekStartDate: selectedWeek,

            viewMode: isDailyMode ? "day" : "week",

            selectedDate: isDailyMode
              ? selectedDate
              : undefined,

            action,

            timesheetData: {
              version: 1,

              entries: requestEntries,

              comments: {
                [activeCommentKey]:
                  comments[activeCommentKey] || "",
              },
            },
          }),
        }
      );

      const result = await readApiResponse(response);

      if (!response.ok || result.success === false) {
        throw new Error(
          result.error ||
            result.message ||
            "Unable to save your timesheet."
        );
      }

      // Use the dates returned by the server.
      // This keeps the UI synchronized with the database.
      const serverSubmittedDates =
        result.submittedDates ??
        result.timesheet?.timesheet_data?.submittedDates;

      let finalSubmittedDates: string[];

      if (Array.isArray(serverSubmittedDates)) {
        finalSubmittedDates = serverSubmittedDates;
      } else if (action === "submit" && isDailyMode) {
        finalSubmittedDates = [
          ...submittedDates,
          selectedDate,
        ];
      } else if (action === "submit") {
        finalSubmittedDates = [
          ...submittedDates,
          ...weekDates,
        ];
      } else {
        finalSubmittedDates = submittedDates;
      }

      finalSubmittedDates = Array.from(
        new Set(finalSubmittedDates)
      );

      setSubmittedDates((current) => {
        const otherDates = current.filter(
          (date) => !weekDates.includes(date)
        );

        const currentWeekDates =
          finalSubmittedDates.filter((date) =>
            weekDates.includes(date)
          );

        return Array.from(
          new Set([...otherDates, ...currentWeekDates])
        );
      });

      // Refresh the server-returned entry data locally.
      const returnedEntries = result.timesheet?.timesheet_data
        ?.entries;

      if (Array.isArray(returnedEntries)) {
        const normalizedEntries = returnedEntries
          .map((entry, index) =>
            normalizeTimesheetEntry(entry, index)
          )
          .filter(
            (entry): entry is TimesheetEntry =>
              entry !== null
          );

        setEntries((current) => {
          const merged = new Map<string, TimesheetEntry>();

          current.forEach((entry) => {
            const nextHours = { ...entry.hours };

            weekDates.forEach((date) => {
              delete nextHours[date];
            });

            merged.set(entry.id, {
              ...entry,
              hours: nextHours,
            });
          });

          normalizedEntries.forEach((entry) => {
            const previous = merged.get(entry.id);

            merged.set(entry.id, {
              ...entry,
              hours: {
                ...(previous?.hours || {}),
                ...entry.hours,
              },
            });
          });

          return Array.from(merged.values()).filter(
            (entry) =>
              Object.keys(entry.hours).length > 0 ||
              normalizedEntries.some(
                (saved) => saved.id === entry.id
              )
          );
        });
      }

      setNotice(
        action === "submit"
          ? isDailyMode
            ? "Your daily timesheet has been submitted successfully."
            : "Your weekly timesheet has been submitted successfully."
          : isDailyMode
            ? "Your daily timesheet draft has been saved successfully."
            : "Your weekly timesheet draft has been saved successfully."
      );
    } catch (error) {
      console.error("Timesheet save error:", error);

      setStorageError(
        error instanceof Error
          ? error.message
          : "Unable to save your timesheet."
      );
    } finally {
      setIsSaving(false);
    }
  };

  const saveDraft = () => saveTimesheet("save");

  const submitForApproval = () =>
    saveTimesheet("submit");

  // =====================================================
  // NAVIGATION
  // =====================================================

  const movePeriod = (direction: -1 | 1) => {
    if (viewMode === "day") {
      const nextDate = addDays(
        selectedDate,
        direction
      );

      if (direction === 1 && nextDate > todayString) return;

      setSelectedDate(nextDate);
      setSelectedWeek(weekStart(nextDate));
      setMonth(nextDate.slice(0, 7));
      return;
    }

    if (viewMode === "week" || viewMode === "list") {
      const nextWeek = addDays(
        selectedWeek,
        direction * 7
      );

      if (direction === 1 && nextWeek > todayString) return;

      setSelectedWeek(nextWeek);
      setSelectedDate(nextWeek);
      setMonth(nextWeek.slice(0, 7));
      return;
    }

    const [year, monthNumber] = month
      .split("-")
      .map(Number);

    const nextMonth = new Date(
      year,
      monthNumber - 1 + direction,
      1
    );

    const nextMonthString = monthString(nextMonth);
    if (direction === 1 && nextMonthString > currentMonth) return;

    const firstDate = `${nextMonthString}-01`;

    setMonth(nextMonthString);
    setSelectedWeek(weekStart(firstDate));
    setSelectedDate(firstDate);
  };

  const periodLabel =
    viewMode === "day"
      ? dateLabel(selectedDate, {
          weekday: "long",
          month: "short",
          day: "numeric",
          year: "numeric",
        })
      : viewMode === "week" || viewMode === "list"
        ? `${dateLabel(weekDates[0], {
            month: "short",
            day: "numeric",
          })} – ${dateLabel(weekDates[6], {
            month: "short",
            day: "numeric",
            year: "numeric",
          })}`
        : dateLabel(`${month}-01`, {
            month: "long",
            year: "numeric",
          });

  const stats = [
    {
      label: "Total Hours",
      value: periodStats.total,
      icon: Clock3,
      color: "text-sky-700",
      iconBg: "bg-sky-50",
    },
    {
      label: "Submitted Hours",
      value: periodStats.submitted,
      icon: CheckCircle2,
      color: "text-emerald-700",
      iconBg: "bg-emerald-50",
    },
    {
      label: "Pending Approval",
      value: periodStats.pending,
      icon: Timer,
      color: "text-amber-700",
      iconBg: "bg-amber-50",
    },
    {
      label: "Billable Hours",
      value: periodStats.billable,
      icon: CalendarDays,
      color: "text-indigo-700",
      iconBg: "bg-indigo-50",
    },
  ];

  // =====================================================
  // UI
  // =====================================================

  return (
    <div className="mx-auto max-w-[1500px] space-y-5 pb-8">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Timesheet
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Log your work hours, tasks, and project activities.
          </p>
        </div>

        <button
          type="button"
          disabled={
            !hasLoaded ||
            isSaving ||
            isCurrentPeriodSubmitted
          }
          onClick={() => {
            if (isCurrentPeriodSubmitted) return;

            setNotice("");
            setNewTask("");
            setNewDescription("");
            setNewProjectName(projects[0]?.name || "");
            setIsAddingEntry(true);
          }}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          Add Time Entry
        </button>
      </header>

      {projects.length === 0 && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
          No existing projects are assigned to your account.
          You can still type a project name manually.
        </div>
      )}

      {storageError && (
        <div
          role="alert"
          className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        >
          {storageError}
        </div>
      )}

      {!hasLoaded && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
          Loading your timesheet...
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;

          return (
            <div
              key={stat.label}
              className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${stat.iconBg} ${stat.color}`}
              >
                <Icon className="h-5 w-5" />
              </span>

              <div>
                <p className="text-xs font-medium text-slate-500">
                  {stat.label}
                </p>
                <p className="mt-0.5 text-xl font-bold text-slate-900">
                  {formatHours(stat.value)}
                </p>
              </div>
            </div>
          );
        })}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto] md:items-end">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">
              Period
            </span>

            <input
              type="month"
              value={month}
              onChange={(event) => {
                const nextMonth = event.target.value;
                if (!nextMonth || nextMonth > currentMonth) return;

                const firstDate = `${nextMonth}-01`;

                setMonth(nextMonth);
                setSelectedDate(firstDate);
                setSelectedWeek(weekStart(firstDate));
              }}
              max={currentMonth}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">
              Project
            </span>

            <select
              value={projectFilter}
              onChange={(event) =>
                setProjectFilter(event.target.value)
              }
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            >
              <option value="all">All Projects</option>

              {projectFilterOptions.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">
              Status
            </span>

            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value)
              }
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            >
              <option value="all">All</option>
              <option value="draft">Draft</option>
              <option value="submitted">Submitted</option>
            </select>
          </label>

          <button
            type="button"
            onClick={() => {
              setAppliedProjectFilter(projectFilter);
              setAppliedStatusFilter(statusFilter);
            }}
            className="h-10 rounded-lg bg-indigo-600 px-6 text-sm font-semibold text-white transition hover:bg-indigo-700"
          >
            Apply
          </button>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-5">
            <button
              type="button"
              onClick={() => setActiveTab("mine")}
              className={`border-b-2 px-1 pb-2 pt-1 text-sm font-semibold ${
                activeTab === "mine"
                  ? "border-indigo-600 text-indigo-700"
                  : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              My Timesheet
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("team")}
              className={`border-b-2 px-1 pb-2 pt-1 text-sm font-semibold ${
                activeTab === "team"
                  ? "border-indigo-600 text-indigo-700"
                  : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              Team Timesheet
            </button>
          </div>

          {activeTab === "mine" && (
            <div className="flex flex-wrap items-center gap-2">
              {viewMode === "day" && (
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(event) => {
                    const nextDate = event.target.value;
                    if (!nextDate || nextDate > todayString) return;

                    setSelectedDate(nextDate);
                    setSelectedWeek(weekStart(nextDate));
                    setMonth(nextDate.slice(0, 7));
                  }}
                  max={todayString}
                  className="h-9 rounded-lg border border-slate-200 px-2 text-sm text-slate-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                />
              )}

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => movePeriod(-1)}
                  aria-label="Previous period"
                  className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>

                <span className="min-w-[155px] text-center text-sm font-medium text-slate-700">
                  {periodLabel}
                </span>

                <button
                  type="button"
                  disabled={
                    viewMode === "day"
                      ? selectedDate >= todayString
                      : viewMode === "week" || viewMode === "list"
                        ? addDays(selectedWeek, 7) > todayString
                        : month >= currentMonth
                  }
                  onClick={() => movePeriod(1)}
                  aria-label="Next period"
                  className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              <div className="inline-flex rounded-lg border border-slate-200 p-1">
                {(["day", "week", "month", "list"] as const).map(
                  (mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setViewMode(mode)}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition ${
                        viewMode === mode
                          ? "bg-indigo-600 text-white shadow-sm"
                          : "text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {mode === "day" ? "Day" : mode}
                    </button>
                  )
                )}
              </div>
            </div>
          )}
        </div>

        {activeTab === "team" ? (
          <div className="px-6 py-16 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
              <CalendarDays className="h-5 w-5" />
            </div>

            <h2 className="mt-4 text-base font-semibold text-slate-900">
              Team timesheets aren&apos;t available here yet
            </h2>

            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
              This view is for your personal timesheet. Team timesheets
              require a separate reporting manager workflow.
            </p>
          </div>
        ) : viewMode === "list" ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">
                    Task / Project
                  </th>
                  <th className="px-5 py-3 font-semibold">
                    Date
                  </th>
                  <th className="px-5 py-3 font-semibold">
                    Hours
                  </th>
                  <th className="px-5 py-3 font-semibold">
                    Type
                  </th>
                  <th className="px-5 py-3 font-semibold">
                    Status
                  </th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {filteredEntries.flatMap((entry) => {
                  const datesWithHours = visibleDates.filter(
                    (date) => hoursForDate(entry, date) > 0
                  );

                  const datesToShow: (string | null)[] =
                    datesWithHours.length > 0
                      ? datesWithHours
                      : [null];

                  return datesToShow.map((date) => (
                    <tr
                      key={`${entry.id}-${date ?? "empty"}`}
                      className="text-slate-700"
                    >
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">
                          {entry.task}
                        </p>

                        {entry.description && (
                          <p className="mt-1 text-xs text-slate-500">
                            {entry.description}
                          </p>
                        )}

                        <p className="mt-0.5 text-xs text-slate-500">
                          {getProjectName(entry.projectId, projects)}
                        </p>
                      </td>

                      <td className="px-5 py-3">
                        {date
                          ? dateLabel(date, {
                              weekday: "short",
                              month: "short",
                              day: "numeric",
                            })
                          : "No hours entered"}
                      </td>

                      <td className="px-5 py-3 font-semibold">
                        {date
                          ? formatHours(hoursForDate(entry, date))
                          : "—"}
                      </td>

                      <td className="px-5 py-3">
                        {entry.billable
                          ? "Billable"
                          : "Non-billable"}
                      </td>

                      <td className="px-5 py-3">
                        <StatusBadge
                          status={
                            date && submittedDates.includes(date)
                              ? "submitted"
                              : "draft"
                          }
                        />
                      </td>

                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          disabled={!hasLoaded || isSaving}
                          onClick={() => removeEntry(entry.id)}
                          aria-label={`Remove ${entry.task}`}
                          className="rounded-md p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ));
                })}
              </tbody>
            </table>

            {filteredEntries.length === 0 && (
              <EmptyTimesheet
                onAdd={() => {
                  if (isCurrentPeriodSubmitted) return;
                  setNotice("");
                  setIsAddingEntry(true);
                }}
              />
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table
              className={`w-full text-sm ${
                viewMode === "day"
                  ? "min-w-[650px]"
                  : viewMode === "week"
                    ? "min-w-[900px]"
                    : "min-w-[1600px]"
              }`}
            >
              <thead>
                <tr className="bg-slate-50 text-slate-600">
                  <th className="sticky left-0 z-10 min-w-[250px] border-b border-r border-slate-200 bg-slate-50 px-4 py-3 text-left font-semibold">
                    Task / Project
                  </th>

                  {visibleDates.map((date) => (
                    <th
                      key={date}
                      className="min-w-[88px] border-b border-slate-200 px-2 py-2 text-center"
                    >
                      <span className="block text-xs font-semibold">
                        {dateLabel(date, { weekday: "short" })}
                      </span>

                      <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                        {dateLabel(date, {
                          month: "short",
                          day: "numeric",
                        })}
                      </span>

                      {submittedDates.includes(date) && (
                        <span className="mt-1 block text-[10px] font-semibold text-emerald-700">
                          Submitted
                        </span>
                      )}
                    </th>
                  ))}

                  <th className="min-w-[105px] border-b border-l border-slate-200 bg-slate-50 px-3 py-3 text-right font-semibold">
                    Total
                  </th>

                  <th className="w-12 border-b border-slate-200" />
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {filteredEntries.map((entry) => {
                  const entryTotal = visibleDates.reduce(
                    (total, date) =>
                      total + hoursForDate(entry, date),
                    0
                  );

                  return (
                    <tr
                      key={entry.id}
                      className="hover:bg-slate-50/60"
                    >
                      <td className="sticky left-0 z-[1] border-r border-slate-100 bg-white px-4 py-3">
                        <div className="flex items-start gap-2.5">
                          <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-indigo-500" />

                          <div className="min-w-0">
                            <p className="font-medium text-slate-800">
                              {entry.task}
                            </p>

                            {entry.description && (
                              <p className="mt-1 text-xs text-slate-500">
                                {entry.description}
                              </p>
                            )}

                            <p className="mt-0.5 truncate text-xs text-slate-500">
                              {getProjectName(entry.projectId, projects)} ·{" "}
                              {entry.billable
                                ? "Billable"
                                : "Non-billable"}
                            </p>
                          </div>
                        </div>
                      </td>

                      {visibleDates.map((date) => {
                        const dateIsSubmitted =
                          submittedDates.includes(date);

                        return (
                          <td
                            key={date}
                            className="px-2 py-2 text-center"
                          >
                            <input
                              type="number"
                              min="0"
                              max="24"
                              step="0.25"
                              value={
                                hoursForDate(entry, date) || ""
                              }
                              onChange={(event) =>
                                updateHours(
                                  entry.id,
                                  date,
                                  event.target.value
                                )
                              }
                              disabled={
                                !hasLoaded ||
                                isSaving ||
                                dateIsSubmitted ||
                                date > todayString
                              }
                              aria-label={`${entry.task}, ${dateLabel(
                                date,
                                {
                                  weekday: "long",
                                  month: "long",
                                  day: "numeric",
                                }
                              )} hours`}
                              className="h-9 w-[72px] rounded-md border border-slate-200 bg-white px-2 text-center text-sm text-slate-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-100 disabled:text-slate-500"
                            />
                          </td>
                        );
                      })}

                      <td className="border-l border-slate-100 px-3 py-3 text-right font-semibold text-slate-800">
                        {formatHours(entryTotal)}
                      </td>

                      <td className="px-2 text-center">
                        <button
                          type="button"
                          disabled={!hasLoaded || isSaving}
                          onClick={() => removeEntry(entry.id)}
                          aria-label={`Remove ${entry.task}`}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {filteredEntries.length > 0 && (
                  <tr className="bg-indigo-50/70 font-semibold text-slate-800">
                    <td className="sticky left-0 z-[1] border-r border-indigo-100 bg-indigo-50/70 px-4 py-3">
                      {viewMode === "day"
                        ? "Daily Total Hours"
                        : viewMode === "week"
                          ? "Weekly Total Hours"
                          : "Monthly Total Hours"}
                    </td>

                    {totalsByDate.map((total, index) => (
                      <td
                        key={visibleDates[index]}
                        className="px-2 py-3 text-center"
                      >
                        {total.toFixed(1)}
                      </td>
                    ))}

                    <td className="border-l border-indigo-100 px-3 py-3 text-right">
                      {formatHours(totalVisibleHours)}
                    </td>

                    <td />
                  </tr>
                )}
              </tbody>
            </table>

            {filteredEntries.length === 0 && (
              <EmptyTimesheet
                onAdd={() => {
                  if (isCurrentPeriodSubmitted) return;
                  setNotice("");
                  setIsAddingEntry(true);
                }}
              />
            )}
          </div>
        )}

        {activeTab === "mine" && (
          <div className="border-t border-slate-200 bg-slate-50/50 p-4 sm:p-5">
            <label
              htmlFor="timesheet-comments"
              className="mb-2 block text-sm font-semibold text-slate-700"
            >
              Comments{" "}
              <span className="font-normal text-slate-400">
                (Optional)
              </span>
            </label>

            <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
              <textarea
                id="timesheet-comments"
                rows={3}
                value={comments[activeCommentKey] || ""}
                disabled={
                  !hasLoaded ||
                  isSaving ||
                  isCurrentPeriodSubmitted
                }
                onChange={(event) => {
                  setComments((current) => ({
                    ...current,
                    [activeCommentKey]: event.target.value,
                  }));
                }}
                placeholder={
                  viewMode === "day"
                    ? "Add notes for your selected date..."
                    : "Add any notes for this week..."
                }
                className="min-h-[82px] flex-1 resize-y rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-100"
              />

              <div className="flex flex-col-reverse gap-2 sm:flex-row lg:pb-0.5">
                <button
                  type="button"
                  onClick={saveDraft}
                  disabled={
                    !hasLoaded ||
                    isSaving ||
                    (viewMode === "day"
                      ? isSelectedDateSubmitted
                      : isWeekFullySubmitted)
                  }
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {isSaving ? "Saving..." : "Save as Draft"}
                </button>

                <button
                  type="button"
                  onClick={submitForApproval}
                  disabled={
                    !hasLoaded ||
                    isSaving ||
                    (viewMode === "day"
                      ? isSelectedDateSubmitted
                      : isWeekFullySubmitted)
                  }
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  {isSaving
                    ? "Submitting..."
                    : "Submit for Approval"}
                </button>
              </div>
            </div>

            {isCurrentPeriodSubmitted && (
              <p className="mt-3 text-sm font-medium text-emerald-700">
                {viewMode === "day"
                  ? "This day's timesheet has been submitted and is locked for editing."
                  : viewMode === "week"
                    ? "All seven days of this week's timesheet have been submitted."
                    : "All dates in this displayed period have been submitted."}
              </p>
            )}

            {notice && (
              <p
                className="mt-3 text-sm text-indigo-700"
                role="status"
              >
                {notice}
              </p>
            )}

            <p className="mt-3 text-xs text-slate-400">
              Your timesheet is saved in the company database.
            </p>
          </div>
        )}
      </section>

      {isAddingEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setIsAddingEntry(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-timesheet-entry-title"
            className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="add-timesheet-entry-title"
                  className="text-lg font-bold text-slate-900"
                >
                  Add time entry
                </h2>

                <p className="mt-1 text-sm text-slate-500">
                  Create a task row, then enter hours for each day.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsAddingEntry(false)}
                aria-label="Close"
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={addEntry}
              className="mt-5 space-y-4"
            >
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">
                  Task
                </span>

                <input
                  autoFocus
                  value={newTask}
                  onChange={(event) =>
                    setNewTask(event.target.value)
                  }
                  maxLength={100}
                  required
                  placeholder="e.g. Feature development"
                  className="h-11 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">
                  Description
                </span>

                <textarea
                  value={newDescription}
                  onChange={(event) =>
                    setNewDescription(event.target.value)
                  }
                  maxLength={500}
                  rows={3}
                  placeholder="Describe the work completed..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">
                  Project
                </span>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setProjectMenuOpen((prev) => !prev)}
                    className="flex h-11 w-full items-center justify-between rounded-xl border border-slate-300 bg-white px-3.5 text-left text-sm font-medium text-slate-700 shadow-sm transition hover:border-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  >
                    <span className={newProjectName ? "text-slate-800" : "text-slate-400"}>
                      {newProjectName || "Select a project or task..."}
                    </span>
                    <svg
                      className={`h-4 w-4 text-slate-400 transition-transform ${
                        projectMenuOpen ? "rotate-180" : ""
                      }`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  {projectMenuOpen && (
                    <div className="absolute left-0 right-0 z-50 mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
                      {projects.length === 0 && benchTasks.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-slate-400">
                          No projects or tasks assigned
                        </div>
                      ) : (
                        <>
                          {projects.map((project) => (
                            <button
                              key={project.id}
                              type="button"
                              onClick={() => {
                                setNewProjectName(project.name);
                                if (!newTask) setNewTask(project.name);
                                setProjectMenuOpen(false);
                              }}
                              className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition ${
                                newProjectName === project.name
                                  ? "bg-indigo-50 font-semibold text-indigo-700"
                                  : "text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              {project.name}
                            </button>
                          ))}
                          {benchTasks.map((task) => (
                            <button
                              key={`task-${task.id}`}
                              type="button"
                              onClick={() => {
                                setNewProjectName(task.title);
                                if (!newTask) setNewTask(task.title);
                                setProjectMenuOpen(false);
                              }}
                              className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition ${
                                newProjectName === task.title
                                  ? "bg-indigo-50 font-semibold text-indigo-700"
                                  : "text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              {task.title}
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </div>

                <p className="mt-1.5 text-xs text-slate-500">
                  Select an existing project or type a new project name.
                </p>
              </label>

              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={newEntryBillable}
                  onChange={(event) =>
                    setNewEntryBillable(event.target.checked)
                  }
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Billable work
              </label>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setIsAddingEntry(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-4 w-4" />
                  Add Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusBadge({
  status,
}: {
  status: TimesheetStatus;
}) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
        status === "submitted"
          ? "bg-emerald-50 text-emerald-700"
          : "bg-slate-100 text-slate-600"
      }`}
    >
      {status === "submitted" ? "Submitted" : "Draft"}
    </span>
  );
}

function EmptyTimesheet({
  onAdd,
}: {
  onAdd: () => void;
}) {
  return (
    <div className="px-6 py-12 text-center">
      <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
        <Timer className="h-5 w-5" />
      </span>

      <h2 className="mt-3 text-sm font-semibold text-slate-900">
        No time entries for this period
      </h2>

      <p className="mt-1 text-sm text-slate-500">
        Add a task or project activity to start filling in your timesheet.
      </p>

      <button
        type="button"
        onClick={onAdd}
        className="mt-4 inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-white px-3.5 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
      >
        <Plus className="h-4 w-4" />
        Add Time Entry
      </button>
    </div>
  );
}
