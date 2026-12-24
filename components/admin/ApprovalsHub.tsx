"use client";

import { useState, useEffect, startTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient as createSupabaseBrowserClient } from "@/lib/supabase-browser";
import {
  ProfileChangeRequest,
  LeaveRequest,
  AttendanceRegularization,
  ResignationRequest,
  WfhRequest,
} from "@/lib/types";
import Image from "next/image";
import {
  CheckSquare,
  UserCheck,
  Calendar,
  Clock,
  CheckCircle,
  XCircle,
  FileText,
  Loader2,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  RotateCcw,
  House,
} from "lucide-react";

type AttendanceTicket = {
  id: string;
  employee_id: string;
  manager_id: string;
  attendance_date: string;
  ticket_type: "attendance_missing";
  recipient_type: "hr";
  attendance_hours: number | null;
  timesheet_hours: number | null;
  status: "pending" | "resolved" | "rejected";
  created_at: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  rejection_reason?: string | null;
  employee?: {
    id: string;
    employee_id: string | null;
    first_name: string | null;
    last_name: string | null;
  } | null;
  manager?: {
    id: string;
    employee_id: string | null;
    first_name: string | null;
    last_name: string | null;
  } | null;
  reviewer?: {
    id: string;
    full_name: string | null;
  } | null;
};

interface ApprovalsHubProps {
  initialProfileRequests: ProfileChangeRequest[];
  initialLeaveRequests: LeaveRequest[];
  initialRegularizations: AttendanceRegularization[];
  initialAttendanceTickets: AttendanceTicket[];
  initialResignationRequests: ResignationRequest[];
  initialWfhRequests: WfhRequest[];
  selectedLeaveId: string | null;
  initialLeaveStatus: string;
}

type Feedback = {
  msg: string;
  type: "success" | "error";
};

type DepartmentRecord = {
  employee?: {
    department?: { name?: string | null } | null;
    departments?: { name?: string | null } | null;
    department_name?: string | null;
  } | null;
};

function getIndiaDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function getEffectiveLeaveStatus(leave: LeaveRequest): string {
  const status = String(leave.status ?? "").toLowerCase();
  const startDate = String(leave.start_date ?? "").slice(0, 10);

  if (status === "pending" && startDate && startDate < getIndiaDate()) {
    return "expired";
  }

  return status;
}

function getEffectiveWfhStatus(request: WfhRequest): string {
  const status = String(request.status ?? "").toLowerCase();
  const requestDate = String(request.request_date ?? "").slice(0, 10);

  if (status === "pending" && requestDate && requestDate < getIndiaDate()) {
    return "expired";
  }

  return status;
}

export default function ApprovalsHub({
  initialProfileRequests,
  initialLeaveRequests,
  initialAttendanceTickets,
  initialResignationRequests,
  initialWfhRequests,
  selectedLeaveId,
  initialLeaveStatus,
}: ApprovalsHubProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedView = (searchParams.get("status")  ?? initialLeaveStatus ?? "pending").toLowerCase();
  const isHistoryView = requestedView === "history";
  const requestedLeaveType = (searchParams.get("leaveType") ?? "all").toUpperCase();
  const requestedTab = searchParams.get("tab");
  const [leaveTypeFilter, setLeaveTypeFilter] = useState(requestedLeaveType);
  const [activeTab, setActiveTab] = useState <"profile" | "leaves" | "attendance" | "attendance_history" | "documents" | "resignations" | "revert_resignations" | "wfh"> (selectedLeaveId || requestedTab === "leaves" || requestedLeaveType !== "ALL"? "leaves": "profile");
  const [profileRequests, setProfileRequests] = useState<ProfileChangeRequest[]>(initialProfileRequests);
  const [profileStatusFilter, setProfileStatusFilter] = useState("all");
  const [profileEmployeeSearch, setProfileEmployeeSearch] = useState("");
  const [profileRequestTypeFilter, setProfileRequestTypeFilter] = useState("all");
  const [profileFromDate, setProfileFromDate] = useState("");
  const [profileToDate, setProfileToDate] = useState("");
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>(initialLeaveRequests);
  const [leaveDepartmentFilter, setLeaveDepartmentFilter] = useState("all");
  const [leaveDurationFilter, setLeaveDurationFilter] = useState("all");
  const [leaveEmployeeSearch, setLeaveEmployeeSearch] = useState("");
  const [leaveHistoryStatusFilter, setLeaveHistoryStatusFilter] = useState("all");
  const [leaveFromDate, setLeaveFromDate] = useState("");
  const [leaveToDate, setLeaveToDate] = useState("");
  const [resignationDepartmentFilter, setResignationDepartmentFilter] = useState("all");
  const [resignationHistoryStatusFilter, setResignationHistoryStatusFilter] = useState("all");
  const [resignationEmployeeSearch, setResignationEmployeeSearch] = useState("");
  const [resignationFromDate, setResignationFromDate] = useState("");
  const [resignationToDate, setResignationToDate] = useState("");
  const [attendanceTickets, setAttendanceTickets] = useState<AttendanceTicket[]>(initialAttendanceTickets);
  const [zeroHoursApprovalTicket, setZeroHoursApprovalTicket] =
    useState<AttendanceTicket | null>(null);
  const [attendanceHistoryStatusFilter, setAttendanceHistoryStatusFilter] = useState("all");
  const [attendanceHistoryEmployeeSearch, setAttendanceHistoryEmployeeSearch] = useState("");
  const [attendanceHistoryManagerSearch, setAttendanceHistoryManagerSearch] = useState("");
  const [attendanceHistoryFromDate, setAttendanceHistoryFromDate] = useState("");
  const [attendanceHistoryToDate, setAttendanceHistoryToDate] = useState("");
  const [resignationRequests, setResignationRequests] = useState<ResignationRequest[]>(initialResignationRequests);
  const [noticePeriodValue, setNoticePeriodValue] = useState("30");
  const [noticePeriodUnit, setNoticePeriodUnit] = useState<"days" | "months">("days");
  const [temporaryLoginDays] = useState("0");
  const [hrResignationRemark, setHrResignationRemark] = useState("");
  const [approvingRevertRequest, setApprovingRevertRequest] = useState<{
    resignationRequestId: string;
    revertRequestId: string;
  } | null>(null);
  const [wfhRequests, setWfhRequests] = useState<WfhRequest[]>(initialWfhRequests);

  // Apply refreshed server data to the existing approval lists.
  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setProfileRequests(initialProfileRequests);
      setLeaveRequests(initialLeaveRequests);
      setAttendanceTickets(initialAttendanceTickets);
      setResignationRequests(initialResignationRequests);
      setWfhRequests(initialWfhRequests);
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [
    initialProfileRequests,
    initialLeaveRequests,
    initialAttendanceTickets,
    initialResignationRequests,
    initialWfhRequests,
  ]);

  const allRevertRequests = resignationRequests.flatMap((request) =>
    (request.revert_requests ?? []).map((revert) => ({
        ...revert,
        originalResignation: request,
      }))
  );


  // Rejection dialog state
  const [profileRejectionReason, setProfileRejectionReason] = useState("");

  const [rejectingRequest, setRejectingRequest] = useState<{
    id: string;
    type: "profile" | "attendance" | "leave" | "resignation" | "resignation_revert" | "wfh";
  } | null>(null);

  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [revertDepartmentFilter, setRevertDepartmentFilter] = useState("all");
  const [revertEmployeeSearch, setRevertEmployeeSearch] = useState("");
  const [revertHistoryStatusFilter, setRevertHistoryStatusFilter] = useState("all");
  const [revertFromDate, setRevertFromDate] = useState("");
  const [revertToDate, setRevertToDate] = useState("");

  //Approval dialog state for temp login access
  const [approvingResignationId, setApprovingResignationId] =
    useState<string | null>(null);
  const [approvalTemporaryLoginDays, setApprovalTemporaryLoginDays] =
    useState("0");


  useEffect(() => {
    startTransition(() => {
      setActiveTab(
        selectedLeaveId ||
          requestedTab === "leaves" ||
          requestedLeaveType !== "ALL"
          ? "leaves"
          : "profile"
      );
      setProfileStatusFilter("all");
      setLeaveDepartmentFilter("all");
      setLeaveDurationFilter("all");
      setLeaveEmployeeSearch("");
      setLeaveHistoryStatusFilter("all");
      setLeaveFromDate("");
      setLeaveToDate("");
      setLeaveTypeFilter(requestedLeaveType);
      setResignationDepartmentFilter("all");
      setResignationHistoryStatusFilter("all");
      setResignationEmployeeSearch("");
      setResignationFromDate("");
      setResignationToDate("");
    });
  }, [isHistoryView, selectedLeaveId, requestedLeaveType, requestedTab]);


  // Realtime synchronization for HR approval data.
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();

    const channel = supabase
      .channel("hr-approvals-realtime")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "profile_change_requests",
        },
        () => {
          router.refresh();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "leave_requests",
        },
        () => {
          router.refresh();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "resignation_requests",
        },
        () => {
          router.refresh();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "wfh_requests",
        },
        () => {
          router.refresh();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "attendance_timesheet_tickets",
        },() => {
          router.refresh();
        })
        .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
        },
        () => {
          router.refresh();
        }
      )
      .subscribe((status) => {
        console.log("HR Approvals Realtime status:", status);
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [router]);

  // Open rejection dialogs
  const openLeaveRejectionDialog = (id: string) => {
    setFeedback(null);
    setProfileRejectionReason("");
    setRejectingRequest({ id, type: "leave" });
  };


  // Profile Request Approval/Rejection.
  const handleProfileReview = async (
    id: string,
    status: "approved" | "rejected",
    rejectionReason?: string
  ) => {
    // History is read-only: reviews are allowed only in the Approval submenu.
    if (isHistoryView) return;
    const reason = rejectionReason?.trim() ?? "";

    if (status === "rejected" && !reason) {
      setFeedback({
        msg: "Please provide a reason for rejecting this profile-change request.",
        type: "error",
      });
      return;
    }

    setActionLoading(id);
    setFeedback(null);

    try {
      const res = await fetch(`/api/profile-change-requests/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          status,
          rejectionReason: status === "rejected" ? reason : null,
          reviewNotes: status === "rejected" ? reason : null,
        }),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        throw new Error(data?.error || "Action failed. Please try again.");
      }

      setProfileRequests((previous) =>
        previous.map((request) =>
          request.id === id ? { ...request, status } : request
        )
      );

      setFeedback({
        msg:
          status === "approved"
            ? "Profile change request approved. Linked supporting documents and profile changes have been reviewed together."
            : "Profile change request rejected.",
        type: "success",
      });

      setRejectingRequest(null);
      setProfileRejectionReason("");
    } catch (error) {
      setFeedback({
        msg:
          error instanceof Error
            ? error.message
            : "Action failed. Please try again.",
        type: "error",
      });
    } finally {
      setActionLoading(null);
    }
  };

  // Open the rejection dialog for a profile-change request.
  const openProfileRejectionDialog = (id: string) => {
    setFeedback(null);
    setProfileRejectionReason("");
    setRejectingRequest({ id, type: "profile" });
  };

  const openAttendanceRejectionDialog = (id: string) => {
    setFeedback(null);
    setProfileRejectionReason("");
    setRejectingRequest({ id, type: "attendance" });
  };

  const openWfhRejectionDialog = (id: string) => {
    setFeedback(null);
    setProfileRejectionReason("");
    setRejectingRequest({ id, type: "wfh" });
  };

  const closeProfileRejectionDialog = () => {
    if (rejectingRequest && actionLoading === rejectingRequest.id) {
      return;
    }

    setRejectingRequest(null);
    setProfileRejectionReason("");
  };



  // Leave Request Approval/Rejection.

  const handleLeaveReview = async (
    id: string,
    status: "approved" | "rejected",
    rejectionReason?: string
  ) => {
    // History is read-only: reviews are allowed only in the Approval submenu.
    if (isHistoryView) return;
    const reason = rejectionReason?.trim() ?? "";

    if (status === "rejected" && !reason) {
      setFeedback({
        msg: "Please provide a reason for rejecting this leave request.",
        type: "error",
      });
      return;
    }

    setActionLoading(id);
    setFeedback(null);

    try {
      const res = await fetch(`/api/leaves/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          status,
          rejectionReason: status === "rejected" ? reason : null,
        }),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        throw new Error(data?.error || "Leave review failed.");
      }

      setLeaveRequests((previous) =>
        previous.map((leave) =>
          leave.id === id
            ? {
                ...leave,
                status,
                ...(status === "rejected"
                  ? { rejection_reason: reason }
                  : {}),
              }
            : leave
        )
      );

      setFeedback({
        msg:
          status === "approved"
            ? "Leave request approved. Leave balances updated."
            : "Leave request rejected successfully.",
        type: "success",
      });

      setRejectingRequest(null);
      setProfileRejectionReason("");
    } catch (error) {
      setFeedback({
        msg:
          error instanceof Error ? error.message : "Leave review failed.",
        type: "error",
      });
    } finally {
      setActionLoading(null);
    }
  };



  const handleResignationReview = async (
    id: string,
    status: "approved" | "rejected",
    rejectionReason?: string,
    temporaryLoginDaysOverride?: number,
    hrRemark?: string
  ) => {
    // History is read-only: reviews are allowed only in the Approval submenu.
    if (isHistoryView) return;

    const reason = rejectionReason?.trim() ?? "";
    const remark = hrRemark?.trim() ?? "";

    if (!remark) {
      setFeedback({
        msg: "Please enter an HR resignation remark.",
        type: "error",
      });
      return;
    }

    if (remark.length > 2000) {
      setFeedback({
        msg: "HR resignation remark cannot exceed 2000 characters.",
        type: "error",
      });
      return;
    }

    if (status === "rejected" && !reason) {
      setFeedback({
        msg: "Please provide a reason for rejecting this resignation.",
        type: "error",
      });
      return;
    }

    const value = Number(noticePeriodValue);

    if (
      status === "approved" &&
      (!Number.isInteger(value) ||
        value < 1 ||
        (noticePeriodUnit === "days" && value > 365) ||
        (noticePeriodUnit === "months" && value > 12))
    ) {
      setFeedback({
        msg: "Enter a valid notice period.",
        type: "error",
      });

      setApprovingResignationId(null);
      setApprovalTemporaryLoginDays("0");
      return;
    }

    const loginDaysValue =
      temporaryLoginDaysOverride !== undefined
        ? temporaryLoginDaysOverride
        : Number(temporaryLoginDays);

    if (
      status === "approved" &&
      (!Number.isInteger(loginDaysValue) ||
        loginDaysValue < 0 ||
        loginDaysValue > 45)
    ) {
      setFeedback({
        msg: "Temporary login access must be between 0 and 45 days.",
        type: "error",
      });
      return;
    }

    setActionLoading(id);
    setFeedback(null);

    try {
      const response = await fetch(`/api/resignations/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          status,
          noticePeriodValue: status === "approved" ? value : null,
          noticePeriodUnit: status === "approved" ? noticePeriodUnit : null,
          temporaryLoginDays: status === "approved" ? loginDaysValue : null,
          rejectionReason: status === "rejected" ? reason : null,
          hrResignationRemark: remark,
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.error || "Failed to review resignation.");
      }

      setResignationRequests((previous) =>
        previous.map((request) =>
          request.id === id
            ? {
                ...request,
                status,
                rejection_reason: status === "rejected" ? reason : null,
                hr_resignation_remark: remark,
              }
            : request
        )
      );

      setFeedback({
        msg:
          status === "approved"
            ? "Resignation approved and employee notice period updated."
            : "Resignation rejected.",
        type: "success",
      });

      setRejectingRequest(null);
      setProfileRejectionReason("");
      setHrResignationRemark("");
      setApprovingResignationId(null);
      setApprovalTemporaryLoginDays("0");
    } catch (error) {
      setFeedback({
        msg:
          error instanceof Error
            ? error.message
            : "Failed to review resignation.",
        type: "error",
      });
    } finally {
      setActionLoading(null);
    }
  };



  const handleResignationRevertReview = async (
    resignationRequestId: string,
    revertRequestId: string,
    status: "approved" | "rejected",
    rejectionReason?: string,
    hrRemark?: string
  ) => {
    if (isHistoryView) return;

    const reason = rejectionReason?.trim() ?? "";
    const remark = hrRemark?.trim() ?? "";

    if (!remark) {
      setFeedback({
        msg: "Please provide an HR review remark.",
        type: "error",
      });
      return;
    }

    if (remark.length > 2000) {
      setFeedback({
        msg: "HR review remark cannot exceed 2000 characters.",
        type: "error",
      });
      return;
    }

    if (status === "rejected" && !reason) {
      setFeedback({
        msg: "Please provide a reason for rejecting this reversal request.",
        type: "error",
      });
      return;
    }

    setActionLoading(revertRequestId);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/resignations/${resignationRequestId}/revert`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            action: status === "approved" ? "approve" : "reject",
            revertRequestId,
            rejectionReason: status === "rejected" ? reason : null,
            hrResignationRemark: remark,
          }),
        }
      );

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          data?.error || "Failed to review resignation reversal."
        );
      }

      setResignationRequests((previous) =>
        previous.map((request) =>
          request.id !== resignationRequestId
            ? request
            : {
                ...request,
                revert_requests: (request.revert_requests ?? []).map(
                  (revert) =>
                    revert.id !== revertRequestId
                      ? revert
                      : {
                          ...revert,
                          status,
                          rejection_reason:
                            status === "rejected" ? reason : null,
                          hr_resignation_remark: remark,
                        }
                ),
                ...(status === "approved"
                  ? { status: "reverted" as const }
                  : {}),
              }
        )
      );

      setFeedback({
        msg:
          status === "approved"
            ? "Resignation reversal approved. Employee state restored."
            : "Resignation reversal rejected. Original resignation remains approved.",
        type: "success",
      });

      setRejectingRequest(null);
      setProfileRejectionReason("");
      setApprovingRevertRequest(null);
      setHrResignationRemark("");
    } catch (error) {
      setFeedback({
        msg:
          error instanceof Error
            ? error.message
            : "Failed to review resignation reversal.",
        type: "error",
      });
    } finally {
      setActionLoading(null);
    }
  };


  // Manager-submitted attendance-missing ticket review.
  // The database RPC performs the attendance update and ticket decision atomically.
  const handleAttendanceTicketReview = async (
    id: string,
    status: "approved" | "rejected",
    rejectionReason?: string
  ) => {
    if (isHistoryView) return;
    const reason = rejectionReason?.trim() ?? "";

    if (status === "rejected" && !reason) {
      setFeedback({
        msg: "Please provide a reason for rejecting this attendance ticket.",
        type: "error",
      });
      return;
    }

    setActionLoading(id);
    setFeedback(null);

    try {
      const response = await fetch(`/api/approvals/attendance-timesheet/${id}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          action: status === "approved" ? "approve" : "reject",
          rejectionReason: status === "rejected" ? reason : null,
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.error || data?.message || "Attendance ticket review failed.");
      }

      const reviewedAt = new Date().toISOString();
      setAttendanceTickets((previous) =>
        previous.map((ticket) =>
          ticket.id === id
            ? {
                ...ticket,
                status: status === "approved" ? "resolved" : "rejected",
                reviewed_at: reviewedAt,
                rejection_reason: status === "rejected" ? reason : null,
              }
            : ticket
        )
      );

      setFeedback({
        msg:
          status === "approved"
            ? "Attendance ticket approved. Attendance has been regularized as Present."
            : "Attendance ticket rejected successfully. Attendance was not changed.",
        type: "success",
      });
      setRejectingRequest(null);
      setProfileRejectionReason("");
    } catch (error) {
      setFeedback({
        msg: error instanceof Error ? error.message : "Attendance ticket review failed.",
        type: "error",
      });
    } finally {
      setActionLoading(null);
    }
  };

  // Show an additional confirmation when both reported hour values are exactly zero.
  const handleAttendanceTicketApproveClick = (ticket: AttendanceTicket) => {
    if (isHistoryView) return;

    const bothHoursAreZero =
      ticket.timesheet_hours !== null &&
      ticket.timesheet_hours !== undefined &&
      Number(ticket.timesheet_hours) === 0 &&
      ticket.attendance_hours !== null &&
      ticket.attendance_hours !== undefined &&
      Number(ticket.attendance_hours) === 0;

    if (bothHoursAreZero) {
      setFeedback(null);
      setZeroHoursApprovalTicket(ticket);
      return;
    }

    void handleAttendanceTicketReview(ticket.id, "approved");
  };

  const handleWfhReview = async ( id: string, status: "approved" | "rejected", rejectionReason?: string ) => 
  {
    if (isHistoryView) return;

    const reason = rejectionReason?.trim() ?? "";

    if (status === "rejected" && !reason) {
      setFeedback({
        msg: "Please provide a reason for rejecting this WFH request.",
        type: "error",
      });
      return;
    }

    setActionLoading(id);
    setFeedback(null);

    try {
      const response = await fetch(`/api/wfh/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          status,
          rejection_reason: status === "rejected" ? reason : null,
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.error || "Failed to review WFH request.");
      }

      setWfhRequests((previous) =>
        previous.map((request) =>
          request.id === id
            ? {
                ...request,
                status,
                rejection_reason: status === "rejected" ? reason : null,
                reviewed_at: new Date().toISOString(),
              }
            : request
        )
      );

      setFeedback({
        msg:
          status === "approved"
            ? "WFH request approved successfully."
            : "WFH request rejected successfully.",
        type: "success",
      });

      setRejectingRequest(null);
      setProfileRejectionReason("");
    } catch (error) {
      setFeedback({
        msg:
          error instanceof Error
            ? error.message
            : "Failed to review WFH request.",
        type: "error",
      });
    } finally {
      setActionLoading(null);
    }
  };


  const filteredProfileRequests = profileRequests.filter((request) => {
  const requestStatus = String(request.status ?? "").toLowerCase();

  const statusMatches = isHistoryView
    ? (requestStatus === "approved" || requestStatus === "rejected") &&
      (profileStatusFilter === "all" || requestStatus === profileStatusFilter.toLowerCase())
    : requestStatus === "pending";

  const employee = request.employee as
  {
    first_name?: string | null;
    last_name?: string | null;
    employee_id?: string | null;
    email?: string | null;
  } | undefined;

  const employeeName = [ employee?.first_name,employee?.last_name,].filter(Boolean).join(" ");

  const searchText = profileEmployeeSearch.trim().toLowerCase();

  const employeeMatches =
    !searchText || employeeName.toLowerCase().includes(searchText) ||
    String(employee?.employee_id ?? "")
      .toLowerCase()
      .includes(searchText) ||
    String(employee?.email ?? "").toLowerCase().includes(searchText) ||
    String(request.employee_id ?? "").toLowerCase().includes(searchText);

  const changes = Object.keys(request.requested_changes ?? {}).map((key) =>
    key.toLowerCase()
  );

  const requestTypeMatches =
      profileRequestTypeFilter === "all" ||
      changes.some((key) => {
        switch (profileRequestTypeFilter) {
          case "identity":
            return /aadhaar|aadhar|pan|passport/.test(key);
          case "bank":
            return /bank|account|ifsc|passbook/.test(key);
          case "address":
            return /address|city|state|country|pincode|postal/.test(key);
          case "personal":
            return /first_name|last_name|date_of_birth|gender|blood_group|marital_status|phone|email/.test(
              key
            );
          case "employment":
            return /department|project|designation|employment|joining_date|probation|confirmation|reporting_manager|work_location|client_type|company_name|salary/.test(
              key
            );
          default:
            return true;
        }
   });

    const requestDate = request.created_at
      ? new Date(request.created_at)
      : null;

    const fromDate = profileFromDate
      ? new Date(`${profileFromDate}T00:00:00`)
      : null;

    const toDate = profileToDate
      ? new Date(`${profileToDate}T23:59:59.999`)
      : null;

    const dateMatches =
      (!fromDate ||
        (requestDate !== null && requestDate >= fromDate)) &&
      (!toDate || (requestDate !== null && requestDate <= toDate));

    return (
      statusMatches &&
      employeeMatches &&
      requestTypeMatches &&
      dateMatches
    );
  });

  // Always show the department name, never a raw department ID.
  // The data query must include employee.department.name for this to populate.
  const getDepartmentKey = (record: DepartmentRecord): string => {
    const employee = record?.employee;
    const departmentName =
      employee?.department?.name ??
      employee?.departments?.name ??
      employee?.department_name;

    return typeof departmentName === "string" && departmentName.trim()
      ? departmentName.trim()
      : "Not specified";
  };

  const leaveDepartmentOptions = Array.from(
    new Set(leaveRequests.map((record) => getDepartmentKey(record)).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));
  const resignationDepartmentOptions = Array.from(
    new Set(resignationRequests.map((record) => getDepartmentKey(record)).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));

  const revertDepartmentOptions = Array.from(
    new Set(
      allRevertRequests
        .map((revert) => getDepartmentKey(revert.originalResignation))
        .filter(
          (department): department is string =>
            department !== "Not specified"
        )
    )
  ).sort((a, b) => a.localeCompare(b));

  const filteredLeaveRequests = leaveRequests.filter((leave) => {
    const status = getEffectiveLeaveStatus(leave);

    const statusMatches = isHistoryView
      ? (
          status === "approved" ||
          status === "rejected" ||
          status === "expired"
        ) &&
        (
          leaveHistoryStatusFilter === "all" ||
          status === leaveHistoryStatusFilter
        )
      : status === "pending";

    const departmentMatches =
      leaveDepartmentFilter === "all" ||
      getDepartmentKey(leave) === leaveDepartmentFilter;

    const employeeName =
      `${leave.employee?.first_name ?? ""} ${leave.employee?.last_name ?? ""}`
        .trim()
        .toLowerCase();

    const search = leaveEmployeeSearch.trim().toLowerCase();

    const employeeMatches =
      !search ||
      employeeName.includes(search) ||
      String(leave.employee?.employee_id ?? "")
        .toLowerCase()
        .includes(search);

    const duration = Number(leave.total_days ?? 0);

    const durationMatches =
      leaveDurationFilter === "all" ||
      (leaveDurationFilter === "1" && duration === 1) ||
      (leaveDurationFilter === "2-3" && duration >= 2 && duration <= 3) ||
      (leaveDurationFilter === "4-7" && duration >= 4 && duration <= 7) ||
      (leaveDurationFilter === "8+" && duration >= 8);

    const leaveDate = String(leave.start_date ?? "").slice(0, 10);

    const dateMatches =
      (!leaveFromDate || leaveDate >= leaveFromDate) &&
      (!leaveToDate || leaveDate <= leaveToDate);

    const leaveCode = String(leave.leave_type?.code ?? "").toUpperCase();

    const leaveTypeMatches =
      leaveTypeFilter === "ALL" || leaveCode === leaveTypeFilter;

    if (selectedLeaveId && leave.id === selectedLeaveId) {
      return isHistoryView ? status !== "pending" : status === "pending";
    }

    return (
      statusMatches &&
      departmentMatches &&
      employeeMatches &&
      durationMatches &&
      dateMatches &&
      leaveTypeMatches
    );
  });

  useEffect(() => {
    if (!selectedLeaveId || activeTab !== "leaves") return;

    const element = document.getElementById(
      `leave-request-${selectedLeaveId}`
    );

    element?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [selectedLeaveId, activeTab, filteredLeaveRequests.length]);

  const filteredAttendanceTickets = attendanceTickets.filter(
    (ticket) => String(ticket.status ?? "").toLowerCase() === "pending"
  );

  const filteredAttendanceHistory = attendanceTickets.filter((ticket) => {
    const status = String(ticket.status ?? "").toLowerCase();
    if (status !== "resolved" && status !== "rejected") return false;

    const displayStatus = status === "resolved" ? "approved" : "rejected";
    const statusMatches =
      attendanceHistoryStatusFilter === "all" ||
      displayStatus === attendanceHistoryStatusFilter;

    const employee = ticket.employee;
    const employeeName =
      `${employee?.first_name ?? ""} ${employee?.last_name ?? ""}`.trim().toLowerCase();
    const employeeId = String(employee?.employee_id ?? ticket.employee_id ?? "").toLowerCase();
    const employeeSearch = attendanceHistoryEmployeeSearch.trim().toLowerCase();
    const employeeMatches =
      !employeeSearch ||
      employeeName.includes(employeeSearch) ||
      employeeId.includes(employeeSearch);

    const manager = ticket.manager;
    const managerName =
      `${manager?.first_name ?? ""} ${manager?.last_name ?? ""}`.trim().toLowerCase();
    const managerId = String(manager?.employee_id ?? ticket.manager_id ?? "").toLowerCase();
    const managerSearch = attendanceHistoryManagerSearch.trim().toLowerCase();
    const managerMatches =
      !managerSearch ||
      managerName.includes(managerSearch) ||
      managerId.includes(managerSearch);

    const attendanceDate = String(ticket.attendance_date ?? "").slice(0, 10);
    const fromMatches =
      !attendanceHistoryFromDate || attendanceDate >= attendanceHistoryFromDate;
    const toMatches =
      !attendanceHistoryToDate || attendanceDate <= attendanceHistoryToDate;

    return statusMatches && employeeMatches && managerMatches && fromMatches && toMatches;
  });

  const filteredResignationRequests = resignationRequests.filter((request) => {
    const status = String(request.status ?? "").toLowerCase();
    const statusMatches = isHistoryView
      ? (status === "approved" || status === "rejected") &&
        (resignationHistoryStatusFilter === "all" || status === resignationHistoryStatusFilter)
      : status === "pending";
    const departmentMatches = resignationDepartmentFilter === "all" || getDepartmentKey(request) === resignationDepartmentFilter;
    const employeeName = `${request.employee?.first_name ?? ""} ${request.employee?.last_name ?? ""}`.trim().toLowerCase();
    const search = resignationEmployeeSearch.trim().toLowerCase();
    const employeeMatches = !search || employeeName.includes(search) ||
      String(request.employee?.employee_id ?? "").toLowerCase().includes(search) ||
      String(request.employee_id ?? "").toLowerCase().includes(search);
    const resignationDate = request.resignation_date ? new Date(`${request.resignation_date}T00:00:00`) : null;
    const fromDate = resignationFromDate ? new Date(`${resignationFromDate}T00:00:00`) : null;
    const toDate = resignationToDate ? new Date(`${resignationToDate}T23:59:59.999`) : null;
    const dateMatches = (!fromDate || (resignationDate !== null && resignationDate >= fromDate)) &&
      (!toDate || (resignationDate !== null && resignationDate <= toDate));
    return statusMatches && departmentMatches && employeeMatches && dateMatches ;
  });

  const pendingProfileCount = profileRequests.filter(
    (request) => request.status === "pending"
  ).length;

  const pendingLeaveCount = leaveRequests.filter(
    (request) => getEffectiveLeaveStatus(request) === "pending"
  ).length;

  const pendingAttendanceTicketCount = attendanceTickets.filter(
    (ticket) => ticket.status === "pending"
  ).length;

  const pendingResignationCount = resignationRequests.filter((request) => request.status === "pending").length;

  const pendingRevertRequests = resignationRequests.flatMap((request) =>
    (request.revert_requests ?? [])
      .filter((revert) => revert.status === "pending")
      .map((revert) => ({
        ...revert,
        originalResignation: request,
      }))
  );

//   const allRevertRequests = resignationRequests.flatMap((request) =>
//     (request.revert_requests ?? []).map((revert) => ({
//         ...revert,
//         originalResignation: request,
//       }))
//     );

  const displayedRevertRequests = allRevertRequests.filter((revert) => {
    const originalStatus = String(
      revert.originalResignation.status ?? ""
    ).toLowerCase();

    const requestStatus = String(revert.status ?? "").toLowerCase();

    const eligibleOriginalStatus =
      originalStatus === "approved" ||
      (isHistoryView && originalStatus === "reverted");

    const matchesStatus = isHistoryView
      ? revertHistoryStatusFilter === "all" ||
        requestStatus === revertHistoryStatusFilter
      : requestStatus === "pending";

    const department = getDepartmentKey(revert.originalResignation);
    const employee = revert.originalResignation.employee;
    const employeeName =
      `${employee?.first_name ?? ""} ${employee?.last_name ?? ""}`.trim();
    const employeeId = String(employee?.employee_id ?? "");

    const matchesDepartment =
      revertDepartmentFilter === "all" ||
      department === revertDepartmentFilter;

    const search = revertEmployeeSearch.trim().toLowerCase();
    const matchesEmployee =
      !search ||
      employeeName.toLowerCase().includes(search) ||
      employeeId.toLowerCase().includes(search);

    const resignationDate = String(
      revert.originalResignation.resignation_date ?? ""
    ).slice(0, 10);

    const matchesFromDate =
      !revertFromDate || resignationDate >= revertFromDate;

    const matchesToDate =
      !revertToDate || resignationDate <= revertToDate;

    return (
      eligibleOriginalStatus &&
      matchesStatus &&
      matchesDepartment &&
      matchesEmployee &&
      matchesFromDate &&
      matchesToDate
    );
  });


  const pendingRevertCount = pendingRevertRequests.length;
  const pendingWfhCount = wfhRequests.filter(
    (request) => getEffectiveWfhStatus(request) === "pending"
  ).length;


  const totalPending = pendingProfileCount + pendingLeaveCount + pendingAttendanceTicketCount + pendingResignationCount + pendingRevertCount + pendingWfhCount;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:p-7">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50 text-indigo-600">
              <CheckSquare className="h-5 w-5" />
            </div>

            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              {isHistoryView ? "Leaves / Profile History" : "Pending Approval Hub"}
            </h2>

            {totalPending > 0 && (
              <span className="rounded-full border border-amber-200/60 bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
                {totalPending} Action Items
              </span>
            )}
          </div>

          <p className="mt-1.5 pl-12 text-xs leading-relaxed text-slate-500">
            {isHistoryView
              ? "View completed profile changes, leave applications, resignations, and WFH requests."
              : "Review pending profile changes, leave applications, manager-submitted attendance tickets, resignations, and WFH requests."}
          </p>
        </div>
      </div>

      {/* Feedback */}
      {feedback && (
        <div
          role="status"
          className={`flex items-center gap-2.5 rounded-xl border p-4 text-xs font-semibold ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-900"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
          )}
          <span>{feedback.msg}</span>
        </div>
      )}

      {/* Shared filters: the same area adapts to the selected request tab */}
      {activeTab !== "attendance" && activeTab !== "attendance_history" && activeTab !== "documents" && activeTab !== "wfh" &&(
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-800">
              {activeTab === "profile" ? "Filter Profile Change Requests" : activeTab === "leaves" ? "Filter Leave Applications" : activeTab === "revert_resignations" ? "Filter Resignation Reversals" : "Filter Resignations"}
            </h3>
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              {activeTab === "profile" ? `${filteredProfileRequests.length} of ${profileRequests.length} requests` : activeTab === "leaves" ? `${filteredLeaveRequests.length} of ${leaveRequests.length} requests` : activeTab === "resignations" ? `${filteredResignationRequests.length} of ${resignationRequests.length} requests` : activeTab === "revert_resignations" ? `${displayedRevertRequests.length} of ${allRevertRequests.length} requests` : " "}
            </span>
          </div>

          {activeTab === "profile" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">Status</label>
                <select value={profileStatusFilter} onChange={(event) => setProfileStatusFilter(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500">
                  {isHistoryView ? <><option value="all">All completed requests</option><option value="approved">Approved</option><option value="rejected">Rejected</option></> : <option value="all">Pending requests</option>}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">Employee</label>
                <input value={profileEmployeeSearch} onChange={(event) => setProfileEmployeeSearch(event.target.value)} placeholder="Search name, employee ID or email" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">Request type</label>
                <select value={profileRequestTypeFilter} onChange={(event) => setProfileRequestTypeFilter(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500">
                  <option value="all">All request types</option><option value="identity">Aadhaar, PAN or Passport</option><option value="bank">Bank details</option><option value="address">Address</option><option value="personal">Personal details</option><option value="employment">Employment details</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">From date</label>
                <input type="date" value={profileFromDate} max={profileToDate || undefined} onChange={(event) => setProfileFromDate(event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">To date</label>
                <input type="date" value={profileToDate} min={profileFromDate || undefined} onChange={(event) => setProfileToDate(event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" />
              </div>
              <div className="flex items-end">
                <button type="button" onClick={() => { setProfileStatusFilter("all"); setProfileEmployeeSearch(""); setProfileRequestTypeFilter("all"); setProfileFromDate(""); setProfileToDate(""); }} className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Clear filters</button>
              </div>
            </div>
          )}

          {activeTab === "leaves" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Leave type
                </label>

                <div className="flex flex-wrap gap-2">
                  {[
                    { label: "All", value: "ALL" },
                    { label: "CL", value: "CL" },
                    { label: "SL", value: "SL" },
                    { label: "ML", value: "ML" },
                    { label: "PL", value: "PL" },
                  ].map((type) => (
                    <button
                      key={type.value}
                      type="button"
                      onClick={() => setLeaveTypeFilter(type.value)}
                      className={`rounded-lg border px-4 py-2.5 text-sm font-semibold transition ${
                        leaveTypeFilter === type.value
                          ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                          : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:bg-indigo-50"
                      }`}
                    >
                      {type.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">Department</label>
                <select value={leaveDepartmentFilter} onChange={(event) => setLeaveDepartmentFilter(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500">
                  <option value="all">All departments</option>{leaveDepartmentOptions.map((department) => <option key={department} value={department}>{department}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">Employee</label>
                <input value={leaveEmployeeSearch} onChange={(event) => setLeaveEmployeeSearch(event.target.value)} placeholder="Search name or employee ID" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">Leave duration</label>
                <select value={leaveDurationFilter} onChange={(event) => setLeaveDurationFilter(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500">
                  <option value="all">Any duration</option><option value="1">1 day</option><option value="2-3">2–3 days</option><option value="4-7">4–7 days</option><option value="8+">8+ days</option>
                </select>
              </div>
              {isHistoryView && <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">Status</label>               
                  <select
                    value={leaveHistoryStatusFilter}
                    onChange={(event) => setLeaveHistoryStatusFilter(event.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                  >
                    <option value="all">All history</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                    <option value="expired">Expired</option>
                  </select>

              </div>}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">From leave date</label>
                <input type="date" value={leaveFromDate} max={leaveToDate || undefined} onChange={(event) => setLeaveFromDate(event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">To leave date</label>
                <input type="date" value={leaveToDate} min={leaveFromDate || undefined} onChange={(event) => setLeaveToDate(event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" />
              </div>
              <div className="flex items-end"><button type="button" onClick={() => { setLeaveDepartmentFilter("all"); setLeaveTypeFilter("ALL"); setLeaveDurationFilter("all"); setLeaveEmployeeSearch(""); setLeaveHistoryStatusFilter("all"); setLeaveFromDate(""); setLeaveToDate(""); }} className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Clear filters</button></div>
            </div>
          )}

          {activeTab === "resignations" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">Department</label>
                <select value={resignationDepartmentFilter} onChange={(event) => setResignationDepartmentFilter(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500"><option value="all">All departments</option>{resignationDepartmentOptions.map((department) => <option key={department} value={department}>{department}</option>)}</select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">Employee</label>
                <input value={resignationEmployeeSearch} onChange={(event) => setResignationEmployeeSearch(event.target.value)} placeholder="Search name or employee ID" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" />
              </div>
              {isHistoryView && <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">Status</label>
                <select value={resignationHistoryStatusFilter} onChange={(event) => setResignationHistoryStatusFilter(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500"><option value="all">All history</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select>
              </div>}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">From resignation date</label>
                <input type="date" value={resignationFromDate} max={resignationToDate || undefined} onChange={(event) => setResignationFromDate(event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">To resignation date</label>
                <input type="date" value={resignationToDate} min={resignationFromDate || undefined} onChange={(event) => setResignationToDate(event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" />
              </div>
              <div className="flex items-end"><button type="button" onClick={() => { setResignationDepartmentFilter("all");setLeaveTypeFilter("ALL"); setResignationHistoryStatusFilter("all"); setResignationEmployeeSearch(""); setResignationFromDate(""); setResignationToDate(""); }} className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Clear filters</button></div>
            </div>
          )}

          {activeTab === "revert_resignations" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Department
                </label>
                <select
                  value={revertDepartmentFilter}
                  onChange={(event) => setRevertDepartmentFilter(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                >
                  <option value="all">All departments</option>
                  {revertDepartmentOptions.map((department) => (
                    <option key={department} value={department}>
                      {department}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Employee
                </label>
                <input
                  value={revertEmployeeSearch}
                  onChange={(event) => setRevertEmployeeSearch(event.target.value)}
                  placeholder="Search name or employee ID"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              {isHistoryView && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                    Status
                  </label>
                  <select
                    value={revertHistoryStatusFilter}
                    onChange={(event) => setRevertHistoryStatusFilter(event.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                  >
                    <option value="all">All history</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  From resignation date
                </label>
                <input
                  type="date"
                  value={revertFromDate}
                  max={revertToDate || undefined}
                  onChange={(event) => setRevertFromDate(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  To resignation date
                </label>
                <input
                  type="date"
                  value={revertToDate}
                  min={revertFromDate || undefined}
                  onChange={(event) => setRevertToDate(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setRevertDepartmentFilter("all");
                    setRevertEmployeeSearch("");
                    setRevertHistoryStatusFilter("all");
                    setRevertFromDate("");
                    setRevertToDate("");
                  }}
                  className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Clear filters
                </button>
              </div>
            </div>
          )}

        </div>
      )}

      {isHistoryView && activeTab === "attendance_history" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-800">
              Filter Attendance Ticket History
            </h3>
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              {filteredAttendanceHistory.length} of {attendanceTickets.filter((item) => ["resolved", "rejected"].includes(String(item.status ?? "").toLowerCase())).length} records
            </span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">Status</label>
              <select value={attendanceHistoryStatusFilter} onChange={(event) => setAttendanceHistoryStatusFilter(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500">
                <option value="all">All history</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">Employee</label>
              <input value={attendanceHistoryEmployeeSearch} onChange={(event) => setAttendanceHistoryEmployeeSearch(event.target.value)} placeholder="Search employee name or ID" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">Reporting Manager</label>
              <input value={attendanceHistoryManagerSearch} onChange={(event) => setAttendanceHistoryManagerSearch(event.target.value)} placeholder="Search manager name or ID" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">From attendance date</label>
              <input type="date" value={attendanceHistoryFromDate} max={attendanceHistoryToDate || undefined} onChange={(event) => setAttendanceHistoryFromDate(event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">To attendance date</label>
              <input type="date" value={attendanceHistoryToDate} min={attendanceHistoryFromDate || undefined} onChange={(event) => setAttendanceHistoryToDate(event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" />
            </div>
            <div className="flex items-end">
              <button type="button" onClick={() => { setAttendanceHistoryStatusFilter("all"); setAttendanceHistoryEmployeeSearch(""); setAttendanceHistoryManagerSearch(""); setAttendanceHistoryFromDate(""); setAttendanceHistoryToDate(""); }} className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Clear filters
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
        <div className="flex overflow-x-auto border-b border-slate-200/80 bg-slate-50/60">
          <button
            type="button"
            onClick={() => setActiveTab("profile")}
            className={`flex items-center gap-2.5 whitespace-nowrap border-b-2 px-6 py-4 text-xs font-bold transition-all ${
              activeTab === "profile"
                ? "border-indigo-600 bg-white text-indigo-600"
                : "border-transparent text-slate-500 hover:bg-slate-100/50 hover:text-slate-900"
            }`}
          >
            <UserCheck className="h-4 w-4" />
            <span>{isHistoryView ? "Profile History" : "Profile Change Requests"}</span>
            {!isHistoryView && pendingProfileCount > 0 && (
              <span className="rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                {pendingProfileCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("leaves")}
            className={`flex items-center gap-2.5 whitespace-nowrap border-b-2 px-6 py-4 text-xs font-bold transition-all ${
              activeTab === "leaves"
                ? "border-indigo-600 bg-white text-indigo-600"
                : "border-transparent text-slate-500 hover:bg-slate-100/50 hover:text-slate-900"
            }`}
          >
            <Calendar className="h-4 w-4" />
            <span>{isHistoryView ? "Leave History" : "Leave Applications"}</span>
            {!isHistoryView && pendingLeaveCount > 0 && (
              <span className="rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                {pendingLeaveCount}
              </span>
            )}
          </button>

          {!isHistoryView && (
          <button
            type="button"
            onClick={() => setActiveTab("attendance")}
            className={`flex items-center gap-2.5 whitespace-nowrap border-b-2 px-6 py-4 text-xs font-bold transition-all ${
              activeTab === "attendance"
                ? "border-indigo-600 bg-white text-indigo-600"
                : "border-transparent text-slate-500 hover:bg-slate-100/50 hover:text-slate-900"
            }`}
          >
            <Clock className="h-4 w-4" />
            <span>Attendance Missing Tickets</span>
            {pendingAttendanceTicketCount > 0 && (
              <span className="rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                {pendingAttendanceTicketCount}
              </span>
            )}
          </button>

          )}
          {isHistoryView && (
            <button
              type="button"
              onClick={() => setActiveTab("attendance_history")}
              className={`flex items-center gap-2.5 whitespace-nowrap border-b-2 px-6 py-4 text-xs font-bold transition-all ${
                activeTab === "attendance_history"
                  ? "border-indigo-600 bg-white text-indigo-600"
                  : "border-transparent text-slate-500 hover:bg-slate-100/50 hover:text-slate-900"
              }`}
            >
              <Clock className="h-4 w-4" />
              <span>Attendance Ticket History</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab("resignations")}
            className={`flex items-center gap-2.5 whitespace-nowrap border-b-2 px-6 py-4 text-xs font-bold transition-all ${
              activeTab === "resignations"
                ? "border-indigo-600 bg-white text-indigo-600"
                : "border-transparent text-slate-500 hover:bg-slate-100/50 hover:text-slate-900"
            }`}
          >
            <FileText className="h-4 w-4" />
            <span>{isHistoryView ? "Resignation History" : "Resignations"}</span>
            {!isHistoryView && pendingResignationCount > 0 && (
              <span className="rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                {pendingResignationCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("wfh")}
            className={`flex items-center gap-2.5 whitespace-nowrap border-b-2 px-6 py-4 text-xs font-bold transition-all ${
              activeTab === "wfh"
                ? "border-indigo-600 bg-white text-indigo-600"
                : "border-transparent text-slate-500 hover:bg-slate-100/50 hover:text-slate-900"
            }`}
          >
            <House className="h-4 w-4" />
            <span>{isHistoryView ? "WFH History" : "WFH Requests"}</span>

            {!isHistoryView && pendingWfhCount > 0 && (
              <span className="rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                {pendingWfhCount}
              </span>
            )}
          </button>

          
          <button
            type="button"
            onClick={() => setActiveTab("revert_resignations")}
            className={`flex items-center gap-2.5 whitespace-nowrap border-b-2 px-6 py-4 text-xs font-bold transition-all ${
              activeTab === "revert_resignations"
                ? "border-indigo-600 bg-white text-indigo-600"
                : "border-transparent text-slate-500 hover:bg-slate-100/50 hover:text-slate-900"
            }`}
          >
            <RotateCcw className="h-4 w-4" />
            <span>Revert Resignations</span>
            {!isHistoryView && pendingRevertCount > 0 && (
              <span className="rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                {pendingRevertCount}
              </span>
            )}
          </button>

        </div>

        {/* Profile Change Requests */}
        {activeTab === "profile" && (
          <div className="p-6">
            {profileRequests.length === 0 ? (
              <p className="py-12 text-center text-xs font-medium text-slate-400">
                No profile change requests found.
              </p>
            ) : filteredProfileRequests.length === 0 ? (
              <p className="py-12 text-center text-xs font-medium text-slate-400">
                {isHistoryView ? "No approved or rejected profile requests found." : "No pending profile requests found."}
              </p>
            ) : (
              <div className="space-y-4">
                {filteredProfileRequests.map((req) => {
                  const emp = req.employee;
                  const isPending = req.status === "pending";

                  const supportingDocuments = (
                    req as ProfileChangeRequest & {
                      supporting_documents?: Array<{
                        id: string;
                        document_type: string;
                        document_name: string;
                        document_url: string;
                        verification_status?: string;
                        profile_change_approved?: boolean;
                        review_notes?: string | null;
                        uploaded_at?: string;
                      }>;
                    }
                  ).supporting_documents ?? [];

                  const fieldSections: Record<string, string> = {
                    first_name: "Personal Information",
                    last_name: "Personal Information",
                    date_of_birth: "Personal Information",
                    gender: "Personal Information",
                    blood_group: "Personal Information",
                    marital_status: "Personal Information",

                    phone: "Contact Information",
                    email: "Contact Information",
                    address: "Contact Information",
                    city: "Contact Information",
                    state: "Contact Information",
                    country: "Contact Information",
                    pincode: "Contact Information",
                    permanent_address: "Contact Information",
                    permanent_city: "Contact Information",
                    permanent_state: "Contact Information",
                    permanent_pincode: "Contact Information",
                    communication_address: "Contact Information",
                    communication_city: "Contact Information",
                    communication_state: "Contact Information",
                    communication_pincode: "Contact Information",

                    employee_id: "Employment Information",
                    department_id: "Employment Information",
                    project_id: "Employment Information",
                    designation: "Employment Information",
                    employment_type: "Employment Information",
                    joining_date: "Employment Information",
                    probation_duration: "Employment Information",
                    probation_end_date: "Employment Information",
                    confirmation_date: "Employment Information",
                    reporting_manager: "Employment Information",
                    work_location: "Employment Information",
                    client_type: "Employment Information",
                    company_name: "Employment Information",
                    salary: "Employment Information",
                    status: "Employment Information",

                    bank_name: "Bank & Identity Information",
                    bank_account_number: "Bank & Identity Information",
                    ifsc_code: "Bank & Identity Information",
                    pan_number: "Bank & Identity Information",
                    aadhar_number: "Bank & Identity Information",
                    aadhaar_number: "Bank & Identity Information",
                    passport_number: "Bank & Identity Information",

                    pf: "Statutory Information",
                    pf_eligible: "Statutory Information",
                    pf_number: "Statutory Information",
                    esi: "Statutory Information",
                    esi_eligible: "Statutory Information",
                    esi_number: "Statutory Information",
                    pt: "Statutory Information",
                    pt_eligible: "Statutory Information",
                    pt_number: "Statutory Information",
                    tds: "Statutory Information",
                    tds_eligible: "Statutory Information",

                    professional_certification_name: "Professional Certification",
                    professional_certification_organization: "Professional Certification",
                    professional_certification_credential_id: "Professional Certification",
                    professional_certification_issue_date: "Professional Certification",
                    professional_certification_expiry_date: "Professional Certification",
                    technical_skills: "Professional Certification",

                    emergency_contact_name: "Emergency Contact Information",
                    emergency_contact_phone: "Emergency Contact Information",
                    emergency_contact_relation: "Emergency Contact Information",
                    emergency_contact_relationship: "Emergency Contact Information",
                    emergency_contact_address: "Emergency Contact Information",
                    emergency_contact_2_name: "Emergency Contact Information",
                    emergency_contact_2_phone: "Emergency Contact Information",
                    emergency_contact_2_relation: "Emergency Contact Information",
                    emergency_contact_2_relationship: "Emergency Contact Information",
                    emergency_contact_3_name: "Emergency Contact Information",
                    emergency_contact_3_phone: "Emergency Contact Information",
                    emergency_contact_3_relation: "Emergency Contact Information",
                    emergency_contact_3_relationship: "Emergency Contact Information",

                    profile_photo: "Documents",
                    aadhaar_document: "Documents",
                    pan_document: "Documents",
                    bank_document: "Documents",
                    address_proof: "Documents",
                    educational_documents: "Documents",
                    experience_documents: "Documents",
                    accessory_type: "Accessory Information",
                    accessory_serial: "Accessory Information",
                    peripherals: "Accessory Information",
                  };

                 const sectionOrder = [
                    "Personal Information",
                    "Contact Information",
                    "Employment Information",
                    "Professional Certification",
                    "Bank & Identity Information",
                    "Statutory Information",
                    "Emergency Contact Information",
                    "Accessory Information",
                    "Documents",
                  ];

                  const changes = Object.entries(req.requested_changes ?? {});

                  const renderFields = (fields: [string, unknown][]) => (
                    <table className="w-full table-fixed text-left text-xs">
                      <thead className="border-b border-slate-100 bg-white font-bold text-slate-500">
                        <tr>
                          <th className="w-1/3 px-4 py-2.5">
                            Information Type
                          </th>
                          <th className="w-1/3 px-4 py-2.5">
                            Current Detail
                          </th>
                          <th className="w-1/3 px-4 py-2.5 text-indigo-700">
                            Requested Detail
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {fields.map(([key, value]) => {
                          const formatValue = (item: unknown) => {
                            if (item === undefined) return "Not recorded";
                            if (item === null) return "(not set)";
                            if (typeof item === "string" && item.trim() === "") {
                              return "(empty)";
                            }
                           if (Array.isArray(item)) {
                              return item.length > 0 ? item.join(", ") : "(empty)";
                            }

                            return typeof item === "object"
                              ? JSON.stringify(item, null, 2)
                              : String(item);
                          };

                          return (
                            <tr key={key} className="hover:bg-slate-50/50">
                              <td className="break-words px-4 py-2.5 font-semibold capitalize text-slate-800">
                                {key.replace(/_/g, " ")}
                              </td>
                              <td className="break-words px-4 py-2.5 font-mono text-slate-600">
                                {formatValue(req.previous_values?.[key])}
                              </td>
                              <td className="break-words bg-emerald-50/30 px-4 py-2.5 font-mono font-bold text-emerald-700">
                                {formatValue(value)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  );

                  return (
                    <div
                      key={req.id}
                      className={`rounded-2xl border p-5 transition-all sm:p-6 ${
                        isPending
                          ? "border-amber-200/80 bg-amber-50/30"
                          : "border-slate-200/80 bg-slate-50/50"
                      }`}
                    >
                      <div className="mb-4 flex flex-col justify-between gap-4 border-b border-slate-200/70 pb-4 sm:flex-row sm:items-center">
                        <div>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h4 className="text-sm font-bold tracking-tight text-slate-900">
                              {emp
                                ? `${emp.first_name} ${emp.last_name}`
                                : "Employee"}
                            </h4>

                            <span className="font-mono text-xs font-medium text-slate-500">
                              ({emp?.employee_id || "TSS"})
                            </span>

                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                req.status === "approved"
                                  ? "border-emerald-200/60 bg-emerald-100 text-emerald-800"
                                  : req.status === "rejected"
                                    ? "border-red-200/60 bg-red-100 text-red-800"
                                    : "border-amber-200/60 bg-amber-100 text-amber-900"
                              }`}
                            >
                              {req.status}
                            </span>
                          </div>

                          <p className="mt-1 text-[11px] text-slate-400">
                            Requested on:{" "}
                            {new Date(req.created_at).toLocaleString("en-US", {
                              timeZone: "UTC",
                            })}
                          </p>
                        </div>

                        {!isHistoryView && isPending && (
                          <div className="flex shrink-0 items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => openProfileRejectionDialog(req.id)}
                              disabled={actionLoading === req.id}
                              className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 shadow-sm transition-colors hover:bg-rose-50 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void handleProfileReview(req.id, "approved")
                              }
                              disabled={actionLoading === req.id}
                              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-emerald-700 disabled:opacity-50"
                            >
                              {actionLoading === req.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <CheckCircle className="h-3.5 w-3.5" />
                              )}
                              Approve
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Categorized requested changes */}
                      <div className="space-y-5">
                        {sectionOrder.map((sectionName) => {
                          const sectionFields = changes.filter(
                            ([key]) => fieldSections[key] === sectionName
                          );

                          if (sectionFields.length === 0) return null;

                          return (
                            <div
                              key={sectionName}
                              className="overflow-hidden rounded-xl border border-slate-200/80 bg-white"
                            >
                              <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                                <h5 className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                                  {sectionName}
                                </h5>
                              </div>
                              {renderFields(sectionFields)}
                            </div>
                          );
                        })}

                        {changes.some(([key]) => !fieldSections[key]) && (
                          <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
                            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                              <h5 className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                                Other Information
                              </h5>
                            </div>
                            {renderFields(
                              changes.filter(([key]) => !fieldSections[key])
                            )}
                          </div>
                        )}
                      </div>

                      {/* Supporting documents */}
                      <div className="mt-5 overflow-hidden rounded-xl border border-slate-200 bg-white">
                        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3.5">
                          <h5 className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                            Supporting Documents
                          </h5>
                          <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-bold text-indigo-700">
                            {supportingDocuments.length} document(s)
                          </span>
                        </div>

                        {supportingDocuments.length === 0 ? (
                          <p className="px-4 py-5 text-xs text-slate-500">
                            No documents are linked to this profile request.
                          </p>
                        ) : (
                          <div className="divide-y divide-slate-100">
                            {supportingDocuments.map((doc) => (
                              <div
                                key={doc.id}
                                className="flex flex-col justify-between gap-3 px-4 py-4 sm:flex-row sm:items-center"
                              >
                                <div className="flex min-w-0 items-start gap-3">
                                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-100 bg-indigo-50 text-indigo-600">
                                    <FileText className="h-4 w-4" />
                                  </div>

                                  <div className="min-w-0">
                                    <p className="break-words text-xs font-bold text-slate-900">
                                      {doc.document_name || doc.document_type}
                                    </p>
                                    <p className="mt-1 text-[11px] text-slate-500">
                                      Type: {doc.document_type}
                                    </p>
                                    {/* <p className="mt-1 text-[11px] text-slate-500">
                                      Verification status:{" "}
                                      <span className="font-semibold capitalize">
                                        {doc.verification_status}
                                      </span>
                                    </p> */}
                                    <p className="mt-1 text-[11px] text-slate-500">
                                      Profile request:{" "}
                                      <span className="font-semibold">
                                        {doc.profile_change_approved
                                          ? "Approved"
                                          : req.status === "rejected"
                                            ? "Rejected"
                                            : req.status === "approved"
                                              ? "Approved — document finalization pending"
                                              : "Pending"}
                                      </span>
                                    </p>

                                    {String(
                                      doc.verification_status
                                    ).toLowerCase() === "rejected" && (
                                      <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3">
                                        <p className="text-[11px] font-bold text-rose-800">
                                          Document rejection reason
                                        </p>
                                        <p className="mt-1 whitespace-pre-wrap break-words text-xs text-rose-700">
                                          {doc.review_notes?.trim() ||
                                            "No rejection reason was recorded for this document."}
                                        </p>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                <a
                                  href={doc.document_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                                >
                                  View Document
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </a>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Leave Applications */}
        {activeTab === "leaves" && (
          <div className="p-6">
            {filteredLeaveRequests.length === 0 ? (
              <p className="py-12 text-center text-xs font-medium text-slate-400">
                {isHistoryView
                  ? "No approved or rejected leave applications found."
                  : "No pending leave applications awaiting review."}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table className="w-full text-left text-xs text-slate-600">
                  <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <tr>
                      <th className="px-4 py-3.5.5">Employee</th>
                      <th className="px-4 py-3.5.5">Department</th>
                      <th className="px-4 py-3.5.5">Project</th>
                      <th className="px-4 py-3.5.5">Reporting / Bench Manager</th>
                      <th className="px-4 py-3.5.5">Leave Type</th>
                      <th className="px-4 py-3.5.5">Duration</th>
                      <th className="px-4 py-3.5.5">Dates</th>
                      <th className="px-4 py-3.5.5">Reason</th>
                      <th className="px-4 py-3.5.5">Status</th>
                      <th className="px-4 py-3.5.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLeaveRequests.map((leave) => {
                      const emp = leave.employee;
                      const effectiveStatus = getEffectiveLeaveStatus(leave);
                      const isPending = effectiveStatus === "pending";

                      return (
                        <tr
                          key={leave.id}
                          id={`leave-request-${leave.id}`}
                          className={`transition-colors hover:bg-slate-50/80 ${
                            selectedLeaveId === leave.id
                              ? "bg-indigo-50 ring-2 ring-inset ring-indigo-500"
                              : ""
                          }`}
>
                          <td className="px-4 py-3.5.5">
                            <div className="flex items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-indigo-600 text-xs font-bold text-white">
                                {emp?.profile_photo_url ? (
                                  <Image
                                    src={emp.profile_photo_url}
                                    alt={`${emp.first_name ?? ""} ${emp.last_name ?? ""}`}
                                    width={36}
                                    height={36}
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <>
                                    {emp?.first_name?.charAt(0)?.toUpperCase() ||
                                      "U"}
                                    {emp?.last_name?.charAt(0)?.toUpperCase() ||
                                      ""}
                                  </>
                                )}
                              </div>
                              <div>
                                <div className="font-bold text-slate-900">
                                  {emp
                                    ? `${emp.first_name} ${emp.last_name}`
                                    : "Unknown Employee"}
                                </div>
                                {emp?.employee_id && (
                                  <div className="mt-0.5 font-mono text-[10px] font-medium text-slate-400">
                                    {emp.employee_id}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5.5">{getDepartmentKey(leave)}</td>
                          <td className="px-4 py-3.5.5">
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              {(leave as unknown as Record<string, string | null | undefined>).project_name || "Bench"}
                            </span>
                          </td>
                          <td className="px-4 py-3.5.5">
                            <div className="font-medium text-slate-800">
                              {(leave as unknown as Record<string, string | null | undefined>).manager_name || "—"}
                            </div>
                            {(leave as unknown as Record<string, string | null | undefined>).manager_type && (
                              <div className="text-[10px] text-slate-400">
                                {(leave as unknown as Record<string, string | null | undefined>).manager_type}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5.5">
                            <span className="rounded-md bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-700">
                              {leave.leave_type?.name || "Casual Leave"}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 font-medium">
                            {leave.total_days} day(s){" "}
                            {leave.is_half_day && "(Half Day)"}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-[11px] font-medium">
                            {leave.start_date} to {leave.end_date}
                          </td>
                          <td className="max-w-xs px-4 py-3.5 text-slate-600">
                            <div className="max-w-xs space-y-1">
                              <p className="break-words">
                                <span className="font-semibold">Application: </span>
                                {leave.reason || "No application reason provided"}
                              </p>

                              {leave.status === "rejected" && (
                                <p className="whitespace-pre-wrap break-words text-rose-700">
                                  <span className="font-semibold">Rejection reason: </span>
                                  {leave.rejection_reason || "No rejection reason recorded"}
                                </p>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                effectiveStatus === "approved"
                                  ? "border-emerald-200 bg-emerald-100 text-emerald-800"
                                  : effectiveStatus === "rejected"
                                    ? "border-red-200 bg-red-100 text-red-800"
                                    : effectiveStatus === "expired"
                                      ? "border-slate-200 bg-slate-100 text-slate-700"
                                      : "border-amber-200 bg-amber-100 text-amber-900"
                              }`}
                            >
                              {effectiveStatus}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            {!isHistoryView && isPending ? (
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => openLeaveRejectionDialog(leave.id)}
                                  disabled={actionLoading === leave.id}
                                  title="Reject"
                                  className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                                >
                                  <XCircle className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleLeaveReview(leave.id, "approved")
                                  }
                                  disabled={actionLoading === leave.id}
                                  title="Approve"
                                  className="rounded-lg border border-emerald-200 p-1.5 text-emerald-600 hover:bg-emerald-50 disabled:opacity-50"
                                >
                                  {actionLoading === leave.id ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <CheckCircle className="h-4 w-4" />
                                  )}
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] font-medium text-slate-400">
                                Processed
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Manager-submitted Attendance Missing Tickets */}
        {activeTab === "attendance" && (
          <div className="p-6">
            {filteredAttendanceTickets.length === 0 ? (
              <p className="py-12 text-center text-xs font-medium text-slate-400">
                No pending attendance-missing tickets from managers.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table className="w-full text-left text-xs text-slate-600">
                  <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <tr>
                      <th className="px-4 py-3.5">Employee</th>
                      <th className="px-4 py-3.5">Reporting Manager</th>
                      <th className="px-4 py-3.5">Attendance Date</th>
                      <th className="px-4 py-3.5">Attendance Hours</th>
                      <th className="px-4 py-3.5">Timesheet Hours</th>
                      <th className="px-4 py-3.5">Status</th>
                      <th className="px-4 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAttendanceTickets.map((ticket) => {
                      const employee = ticket.employee;
                      const manager = ticket.manager;
                      const employeeName = `${employee?.first_name ?? ""} ${employee?.last_name ?? ""}`.trim();
                      const managerName = `${manager?.first_name ?? ""} ${manager?.last_name ?? ""}`.trim();
                      return (
                        <tr key={ticket.id} className="transition-colors hover:bg-slate-50/80">
                          <td className="px-4 py-3.5">
                            <div className="font-bold text-slate-900">{employeeName || "Unknown Employee"}</div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                              {employee?.employee_id ?? ticket.employee_id}
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="font-semibold text-slate-800">{managerName || "Not available"}</div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                              {manager?.employee_id ?? ticket.manager_id}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 font-mono font-semibold text-slate-800">
                            {ticket.attendance_date}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-slate-700">
                            {ticket.attendance_hours ?? "—"}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-slate-700">
                            {ticket.timesheet_hours ?? "—"}
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="rounded-full border border-amber-200 bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-900">
                              Pending
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => openAttendanceRejectionDialog(ticket.id)}
                                disabled={actionLoading === ticket.id}
                                title="Reject"
                                className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                              >
                                <XCircle className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAttendanceTicketApproveClick(ticket)}
                                disabled={actionLoading === ticket.id}
                                title="Approve"
                                className="rounded-lg border border-emerald-200 p-1.5 text-emerald-600 hover:bg-emerald-50 disabled:opacity-50"
                              >
                                {actionLoading === ticket.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <CheckCircle className="h-4 w-4" />
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Attendance Ticket History */}
        {activeTab === "attendance_history" && isHistoryView && (
          <div className="p-6">
            {filteredAttendanceHistory.length === 0 ? (
              <p className="py-12 text-center text-xs font-medium text-slate-400">
                No approved or rejected attendance tickets found.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table className="w-full text-left text-xs text-slate-600">
                  <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <tr>
                      <th className="px-4 py-3.5">Employee</th>
                      <th className="px-4 py-3.5">Reporting Manager</th>
                      <th className="px-4 py-3.5">Attendance Date</th>
                      <th className="px-4 py-3.5">Attendance Hours</th>
                      <th className="px-4 py-3.5">Timesheet Hours</th>
                      <th className="px-4 py-3.5">Decision</th>
                      <th className="px-4 py-3.5">Rejection Reason</th>
                      <th className="px-4 py-3.5">Review Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAttendanceHistory.map((ticket) => {
                      const employee = ticket.employee;
                      const manager = ticket.manager;
                      const employeeName = `${employee?.first_name ?? ""} ${employee?.last_name ?? ""}`.trim();
                      const managerName = `${manager?.first_name ?? ""} ${manager?.last_name ?? ""}`.trim();
                      const approved = ticket.status === "resolved";
                      return (
                        <tr key={ticket.id} className="transition-colors hover:bg-slate-50/80">
                          <td className="px-4 py-3.5">
                            <div className="font-bold text-slate-900">{employeeName || "Unknown Employee"}</div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                              {employee?.employee_id ?? ticket.employee_id}
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="font-semibold text-slate-800">{managerName || "Not available"}</div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                              {manager?.employee_id ?? ticket.manager_id}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 font-mono font-semibold text-slate-800">{ticket.attendance_date}</td>
                          <td className="px-4 py-3.5 font-mono">{ticket.attendance_hours ?? "—"}</td>
                          <td className="px-4 py-3.5 font-mono">{ticket.timesheet_hours ?? "—"}</td>
                          <td className="px-4 py-3.5">
                            <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${approved ? "border-emerald-200 bg-emerald-100 text-emerald-800" : "border-red-200 bg-red-100 text-red-800"}`}>
                              {approved ? "Approved" : "Rejected"}
                            </span>
                          </td>
                          <td className="max-w-xs px-4 py-3.5 text-slate-600">{ticket.rejection_reason || "—"}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-slate-500">
                            {ticket.reviewed_at
                              ? new Date(ticket.reviewed_at).toLocaleString("en-IN", {
                                  day: "2-digit",
                                  month: "short",
                                  year: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Resignations */}
        {activeTab === "resignations" && (
          <div className="p-6">
            {filteredResignationRequests.length === 0 ? (
              <p className="py-12 text-center text-xs font-medium text-slate-400">
                {isHistoryView ? "No approved or rejected resignation requests found." : "No pending resignation requests found."}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table className="w-full text-left text-xs text-slate-600">
                  <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <tr>
                      <th className="px-4 py-3.5">Employee</th>
                      <th className="px-4 py-3.5">Department</th>
                      <th className="px-4 py-3.5">Resignation Date</th>
                      {isHistoryView && (
                        <>
                          <th className="px-4 py-3.5">Requested Notice</th>
                          <th className="px-4 py-3.5">Planned Last Working Date</th>
                        </>
                      )}
                      <th className="px-4 py-3.5">Reason / Document</th>
                      <th className="px-4 py-3.5">Status</th>
                      {!isHistoryView && (
                        <th className="px-4 py-3.5 text-right">Actions</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredResignationRequests.map((request) => {
                      const employee = request.employee;
                      const isPending = request.status === "pending";

                      // Resignation notice details are saved on public.employees.
                      // Depending on the server-side mapper, they may be exposed
                      // either directly on the request or on its related employee.
                      const requestWithNotice = request as ResignationRequest & {
                        notice_period_days?: number | null;
                        planned_last_working_date?: string | null;
                      };
                      const employeeWithNotice = employee as
                        | (NonNullable<typeof employee> & {
                            notice_period_days?: number | null;
                            planned_last_working_date?: string | null;
                          })
                        | null
                        | undefined;

                      const noticePeriodDays =
                        requestWithNotice.notice_period_days ??
                        employeeWithNotice?.notice_period_days ??
                        null;
                      const plannedLastWorkingDate =
                        requestWithNotice.planned_last_working_date ??
                        employeeWithNotice?.planned_last_working_date ??
                        null;

                      return (
                        <tr key={request.id} className="hover:bg-slate-50/80">
                          <td className="px-4 py-3.5">
                            <div className="font-bold text-slate-900">
                              {employee
                                ? `${employee.first_name} ${employee.last_name}`
                                : "Unknown Employee"}
                            </div>
                            {employee?.employee_id && (
                              <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                                {employee.employee_id}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3.5">{getDepartmentKey(request)}</td>
                          <td className="px-4 py-3.5">
                            {request.resignation_date}
                          </td>

                          {isHistoryView && (
                            <>
                              <td className="px-4 py-3.5">
                                {noticePeriodDays != null
                                  ? `${noticePeriodDays} days`
                                  : "Not set"}
                              </td>

                              <td className="px-4 py-3.5">
                                {plannedLastWorkingDate
                                  ? new Date(
                                      `${String(plannedLastWorkingDate).slice(0, 10)}T00:00:00`
                                    ).toLocaleDateString("en-GB")
                                  : "Not set"}
                              </td>
                            </>
                          )}

                          <td className="max-w-xs px-4 py-3.5">
                            <p className="whitespace-pre-wrap break-words">
                              {request.reason}
                            </p>
                            {request.document_url && (
                              <a
                                href={`/api/resignations/${request.id}/document`}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-2 inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline"
                              >
                                <FileText className="h-3.5 w-3.5" />
                                {request.document_name || "View document"}
                              </a>
                            )}
                            {request.status === "rejected" &&
                              request.rejection_reason && (
                                <p className="mt-2 whitespace-pre-wrap break-words text-rose-700">
                                  Rejection: {request.rejection_reason}
                                </p>
                              )}
                          </td>

                          <td className="px-4 py-3.5">
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                request.status === "approved"
                                  ? "border-emerald-200 bg-emerald-100 text-emerald-800"
                                  : request.status === "rejected"
                                    ? "border-red-200 bg-red-100 text-red-800"
                                    : "border-amber-200 bg-amber-100 text-amber-900"
                              }`}
                            >
                              {request.status}
                            </span>
                          </td>

                          {!isHistoryView && (
                            <td className="px-4 py-3.5">
                              {isPending ? (
                                <div className="min-w-[220px] space-y-3">
                                  {/* Notice period */}
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="number"
                                      min={1}
                                      max={noticePeriodUnit === "days" ? 365 : 12}
                                      value={noticePeriodValue}
                                      onChange={(event) =>
                                        setNoticePeriodValue(event.target.value)
                                      }
                                      aria-label="Approved notice period"
                                      className="w-20 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                                    />

                                    <select
                                      value={noticePeriodUnit}
                                      onChange={(event) =>
                                        setNoticePeriodUnit(
                                          event.target.value as "days" | "months"
                                        )
                                      }
                                      aria-label="Notice period unit"
                                      className="min-w-24 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                                    >
                                      <option value="days">Days</option>
                                      <option value="months">Months</option>
                                    </select>
                                  </div>

                            
                                  {/* Actions */}
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={actionLoading === request.id}
                                      onClick={() =>{
                                        setApprovalTemporaryLoginDays(temporaryLoginDays);
                                        setApprovingResignationId(request.id);
                                      }}
                                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                      {actionLoading === request.id ? (
                                        <>
                                          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                                          Processing
                                        </>
                                      ) : (
                                        <>
                                          <CheckCircle2 className="h-4 w-4" />
                                          Approve
                                        </>
                                      )}
                                    </button>

                                    <button
                                      type="button"
                                      disabled={actionLoading === request.id}
                                      onClick={() => {
                                        setProfileRejectionReason("");
                                        setHrResignationRemark("");
                                        setRejectingRequest({
                                          id: request.id,
                                          type: "resignation",
                                        });
                                      }}
                                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                      <XCircle className="h-4 w-4" />
                                      Reject
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-500">
                                  Processed
                                </span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}


        {/* WFH Requests and WFH History */}
        {activeTab === "wfh" && (
          <div className="p-6">
            {wfhRequests.filter((request) => {
              const status = getEffectiveWfhStatus(request);

              return isHistoryView
                ? ["approved", "rejected", "expired"].includes(status)
                : status === "pending";
            }).length === 0 ? (
              <p className="py-12 text-center text-xs font-medium text-slate-400">
                {isHistoryView
                  ? "No completed or expired WFH requests found."
                  : "No pending WFH requests awaiting review."}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table className="w-full text-left text-xs text-slate-600">
                  <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <tr>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Employee ID</th>
                      <th className="px-4 py-3">Department</th>
                      <th className="px-4 py-3">WFH Date</th>
                      <th className="px-4 py-3">Reason</th>
                      <th className="px-4 py-3">Status</th>

                      {isHistoryView && (
                        <>
                          <th className="px-4 py-3">Reviewer</th>
                          <th className="px-4 py-3">Reviewed At</th>
                          <th className="px-4 py-3">Rejection Reason</th>
                        </>
                      )}

                      {!isHistoryView && (
                        <th className="px-4 py-3 text-right">Actions</th>
                      )}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100">
                    {wfhRequests
                      .filter((request) => {
                        const status = getEffectiveWfhStatus(request);

                        return isHistoryView
                          ? ["approved", "rejected", "expired"].includes(status)
                          : status === "pending";
                      })
                      .map((request) => {
                        const employee = request.employee;
                        const effectiveStatus = getEffectiveWfhStatus(request);
                        const isPending = effectiveStatus === "pending";

                        return (
                          <tr key={request.id} className="hover:bg-slate-50">
                            <td className="px-4 py-3 font-semibold text-slate-900">
                              {employee
                                ? `${employee.first_name} ${employee.last_name}`
                                : "Unknown Employee"}
                            </td>

                            <td className="px-4 py-3 font-mono">
                              {employee?.employee_id ?? "—"}
                            </td>

                            <td className="px-4 py-3">
                              {employee?.department?.name ?? "Not specified"}
                            </td>

                            <td className="px-4 py-3 font-mono">
                              {request.request_date}
                            </td>

                            <td className="max-w-xs whitespace-pre-wrap px-4 py-3">
                              {request.reason}
                            </td>

                            <td className="px-4 py-3">
                              <span
                                className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase ${
                                  effectiveStatus === "approved"
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                    : effectiveStatus === "rejected"
                                      ? "border-rose-200 bg-rose-50 text-rose-700"
                                      : effectiveStatus === "expired"
                                        ? "border-slate-200 bg-slate-100 text-slate-700"
                                        : "border-amber-200 bg-amber-50 text-amber-700"
                                }`}
                              >
                                {effectiveStatus}
                              </span>
                            </td>

                            {isHistoryView && (
                              <>
                                <td className="px-4 py-3">
                                  {request.reviewer?.full_name ?? "—"}
                                </td>

                                <td className="px-4 py-3">
                                  {request.reviewed_at
                                    ? new Date(request.reviewed_at).toLocaleString(
                                        "en-IN",
                                        { timeZone: "Asia/Kolkata" }
                                      )
                                    : "—"}
                                </td>

                                <td className="max-w-xs whitespace-pre-wrap px-4 py-3 text-rose-700">
                                  {request.rejection_reason || "—"}
                                </td>
                              </>
                            )}

                            {!isHistoryView && (
                              <td className="px-4 py-3">
                                {isPending ? (
                                  <div className="flex justify-end gap-2">
                                    <button
                                      type="button"
                                      disabled={actionLoading === request.id}
                                      onClick={() =>
                                        void handleWfhReview(request.id, "approved")
                                      }
                                      className="rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                    >
                                      {actionLoading === request.id
                                        ? "Processing..."
                                        : "Approve"}
                                    </button>

                                    <button
                                      type="button"
                                      disabled={actionLoading === request.id}
                                      onClick={() =>
                                        openWfhRejectionDialog(request.id)
                                      }
                                      className="rounded-lg bg-rose-600 px-3 py-2 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                                    >
                                      Reject
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">Processed</span>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Revert Resignation */}
        {activeTab === "revert_resignations" && (
          <div className="p-6">
            {displayedRevertRequests.length === 0 ? (
              <p className="py-12 text-center text-xs font-medium text-slate-400">
                {isHistoryView
                  ? "No completed resignation reversal requests found."
                  : "No pending resignation reversal requests found."}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table className="w-full text-left text-xs text-slate-600">
                  <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <tr>
                      <th className="px-4 py-3.5">Employee</th>
                      <th className="px-4 py-3.5">Resignation Date</th>
                      <th className="px-4 py-3.5">Last Working Date</th>
                      <th className="px-4 py-3.5">Reversal Reason</th>
                      <th className="px-4 py-3.5">Department</th>
                      {isHistoryView && (
                        <>
                          <th className="px-4 py-3.5">Rejection Reason</th>
                          <th className="px-4 py-3.5">Reviewed At</th>
                        </>
                      )}
                      {!isHistoryView && (
                        <th className="px-4 py-3.5 text-right">Actions</th>
                      )}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100">
                    {displayedRevertRequests.map((revert) => {
                      const original = revert.originalResignation;
                      const employee = original.employee;
                      const isPending = revert.status === "pending";

                      return (
                        <tr key={revert.id} className="hover:bg-slate-50/80">
                          <td className="px-4 py-3.5">
                            <div className="font-bold text-slate-900">
                              {[employee?.first_name, employee?.last_name]
                                .filter(Boolean)
                                .join(" ") || "Unknown employee"}
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                              {employee?.employee_id || original.employee_id || "—"}
                            </div>
                          </td>

                          <td className="px-4 py-3.5">
                            {original.resignation_date || "—"}
                          </td>

                          <td className="px-4 py-3.5">
                            {original.planned_last_working_date ||
                              employee?.planned_last_working_date ||
                              "—"}
                          </td>

                          <td className="max-w-xs whitespace-pre-wrap break-words px-4 py-3.5">
                            {revert.reason || "—"}
                          </td>

                          <td className="px-4 py-3.5">
                            <span className="rounded-full border px-2 py-1 text-[10px] font-bold uppercase">
                              {getDepartmentKey(original)}
                            </span>
                          </td>

                          {isHistoryView && (
                            <>
                              <td className="max-w-xs whitespace-pre-wrap break-words px-4 py-3.5 text-rose-700">
                                {revert.rejection_reason || "—"}
                              </td>
                              <td className="px-4 py-3.5">
                                {revert.reviewed_at
                                  ? new Date(revert.reviewed_at).toLocaleString()
                                  : "—"}
                              </td>
                            </>
                          )}

                          {!isHistoryView && (
                            <td className="px-4 py-3.5">
                              {isPending ? (
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setProfileRejectionReason("");
                                      setRejectingRequest({
                                        id: revert.id,
                                        type: "resignation_revert",
                                      });
                                    }}
                                    disabled={actionLoading === revert.id}
                                    className="inline-flex items-center justify-center rounded-lg border border-rose-300 bg-white px-3 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    Reject
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setHrResignationRemark("");
                                      setRejectingRequest(null);
                                      setApprovingRevertRequest({
                                        resignationRequestId: original.id,
                                        revertRequestId: revert.id,
                                      });
                                    }}
                                    disabled={actionLoading === revert.id}
                                    className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
                                  >

                                    {actionLoading === revert.id
                                      ? "Processing…"
                                      : "Approve"}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-slate-400">Processed</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

      </div>
      {/* Shared rejection dialog: Profile Change + Attendance Ticket */}
    
      {rejectingRequest && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeProfileRejectionDialog();
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="rejection-dialog-title"
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-100 bg-rose-50 text-rose-600">
                <XCircle className="h-5 w-5" />
              </div>

              <div className="min-w-0">
                <h3
                  id="rejection-dialog-title"
                  className="text-base font-bold text-slate-900"
                >
                  {rejectingRequest.type === "profile"
                    ? "Reject profile-change request"
                    : rejectingRequest.type === "attendance"
                      ? "Reject attendance ticket"
                      : rejectingRequest.type === "resignation"
                        ? "Reject resignation request"
                        : rejectingRequest.type === "resignation_revert"
                          ? "Reject resignation reversal request"
                           : rejectingRequest.type === "wfh"
                              ? "Reject WFH request"
                              : "Reject leave request"}
                </h3>

                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Enter a reason for rejecting this request. The reason will be
                  submitted with the review.
                </p>

                {rejectingRequest.type === "profile" &&
                  (() => {
                    const request = profileRequests.find(
                      (item) => item.id === rejectingRequest.id
                    );

                    return (
                      <p className="mt-2 text-xs font-semibold text-slate-700">
                        Employee:{" "}
                        {request?.employee
                          ? `${request.employee.first_name} ${request.employee.last_name}`
                          : request?.employee_id ?? "Unknown Employee"}
                      </p>
                    );
                  })()}

                {rejectingRequest.type === "attendance" &&
                  (() => {
                    const request = attendanceTickets.find(
                      (item) => item.id === rejectingRequest.id
                    );

                    return (
                      <p className="mt-2 text-xs font-semibold text-slate-700">
                        Employee:{" "}
                        {request?.employee
                          ? `${request.employee.first_name ?? ""} ${request.employee.last_name ?? ""}`.trim()
                          : "Unknown Employee"}
                      </p>
                    );
                  })()}

                {rejectingRequest.type === "leave" &&(() => {
                  const request = leaveRequests.find(
                    (item) => item.id === rejectingRequest.id
                  );
                  return (
                    <p className="mt-2 text-xs font-semibold text-slate-700">
                      Employee:{" "}
                      {request?.employee ? `${request.employee.first_name} ${request.employee.last_name}` : "Unknown Employee"}
                    </p>
                    );
                })()}
                {rejectingRequest.type === "resignation" &&(() => {
                    const request = resignationRequests.find(
                      (item) => item.id === rejectingRequest.id
                    );

                    return (
                      <p className="mt-2 text-xs font-semibold text-slate-700">
                        Employee:{" "}
                        {request?.employee
                          ? `${request.employee.first_name} ${request.employee.last_name}`
                          : request?.employee_id ?? "Unknown Employee"}
                      </p>
                    );
                })()}

                {rejectingRequest.type === "wfh" &&(() => {
                    const request = wfhRequests.find(
                      (item) => item.id === rejectingRequest.id
                    );

                    return (
                      <p className="mt-2 text-xs font-semibold text-slate-700">
                        Employee:{" "}
                        {request?.employee
                          ? `${request.employee.first_name} ${request.employee.last_name}`
                          : "Unknown Employee"}
                      </p>
                    );
                  })()}
              </div>
            </div>

            <form
              className="mt-5 space-y-4"
              
              onSubmit={(event) => {
                event.preventDefault();

                const reason = profileRejectionReason.trim();

                if (!reason || !rejectingRequest) {
                  return;
                }

                if (rejectingRequest.type === "profile") {
                  void handleProfileReview(
                    rejectingRequest.id,
                    "rejected",
                    reason
                  );
                } else if (rejectingRequest.type === "attendance") {
                  void handleAttendanceTicketReview(
                    rejectingRequest.id,
                    "rejected",
                    reason
                  );
                } else if (rejectingRequest.type === "resignation") {
                  void handleResignationReview(
                    rejectingRequest.id,
                    "rejected",
                    reason,
                    undefined,
                    hrResignationRemark.trim()
                  );
                } else if (rejectingRequest.type === "resignation_revert") {
                  const revert = allRevertRequests.find(
                    (item) => item.id === rejectingRequest.id
                  );

                  if (!revert) {
                    setFeedback({
                      msg: "Could not find the resignation reversal request.",
                      type: "error",
                    });
                    return;
                  }

                  void handleResignationRevertReview(
                    revert.originalResignation.id,
                    revert.id,
                    "rejected",
                    reason,
                    hrResignationRemark.trim()
                  );
                }
                else if (rejectingRequest.type === "wfh") {
                  void handleWfhReview(rejectingRequest.id,"rejected",reason);
                }else {
                  void handleLeaveReview(
                    rejectingRequest.id,
                    "rejected",
                    reason
                  );
                }
              }}

            >
              <div>
                <label
                  htmlFor="rejection-reason"
                  className="mb-2 block text-xs font-semibold text-slate-700"
                >
                  Rejection reason <span className="text-rose-600">*</span>
                </label>

                <textarea
                  id="rejection-reason"
                  autoFocus
                  required
                  maxLength={2000}
                  rows={5}
                  value={profileRejectionReason}
                  onChange={(event) =>
                    setProfileRejectionReason(event.target.value)
                  }
                  
                  placeholder={
                    rejectingRequest.type === "profile"
                      ? "Explain why this profile-change request is being rejected..."
                      : rejectingRequest.type === "attendance"
                        ? "Explain why this attendance ticket is being rejected..."
                        : rejectingRequest.type === "resignation"
                          ? "Explain why this resignation request is being rejected..."
                          : rejectingRequest.type === "resignation_revert"
                            ? "Explain why this resignation reversal request is being rejected..."
                            : rejectingRequest.type === "wfh"
                              ? "Explain why this WFH request is being rejected..."
                              : "Explain why this leave request is being rejected..."
                  }

                  className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-700 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                />

                <p className="mt-1 text-right text-[11px] text-slate-400">
                  {profileRejectionReason.length}/2000 characters
                </p>
              </div>

              {(
                rejectingRequest.type === "resignation" ||
                rejectingRequest.type === "resignation_revert"
              ) && (
                <div>
                  <label
                    htmlFor="hr-resignation-remark-rejection"
                    className="mb-2 block text-xs font-semibold text-slate-700"
                  >
                    HR Resignation Remark <span className="text-rose-600">*</span>
                  </label>

                  <textarea
                    id="hr-resignation-remark-rejection"
                    required
                    maxLength={2000}
                    rows={4}
                    value={hrResignationRemark}
                    onChange={(event) =>
                      setHrResignationRemark(event.target.value)
                    }
                    placeholder="Enter HR's review remarks for this resignation..."
                    disabled={actionLoading === rejectingRequest.id}
                    className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-100"
                  />

                  <p className="mt-1 text-right text-[11px] text-slate-400">
                    {hrResignationRemark.length}/2000 characters
                  </p>
                </div>
              )}

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={closeProfileRejectionDialog}
                  disabled={actionLoading === rejectingRequest.id}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={
                    !profileRejectionReason.trim() ||
                    (rejectingRequest.type === "resignation" && !hrResignationRemark.trim()) ||actionLoading === rejectingRequest.id
                  }
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {actionLoading === rejectingRequest.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <XCircle className="h-4 w-4" />
                  )}
                  Confirm Rejection
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Approval pop up for temp login access */}
      {approvingResignationId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-semibold text-slate-900">
              Approve Resignation
            </h2>

            <p className="mt-2 text-sm text-slate-600">
              Choose how long the employee can continue logging in after
              their planned last working day.
            </p>

            <label
              htmlFor="approval-temporary-login-days"
              className="mt-5 block text-sm font-medium text-slate-700"
            >
              Temporary login access
            </label>

            <div className="mt-2 flex items-center gap-3">
              <input
                id="approval-temporary-login-days"
                type="number"
                min={0}
                max={45}
                step={1}
                value={approvalTemporaryLoginDays}
                onChange={(event) =>
                  setApprovalTemporaryLoginDays(event.target.value)
                }
                disabled={actionLoading === approvingResignationId}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100"
              />
              <span className="text-sm text-slate-500">days</span>
            </div>

            <p className="mt-1 text-xs text-slate-500">
              Enter a whole number from 0 to 45. Choose 0 for no additional
              login days.
            </p>

            <div className="mt-5">
              <label
                htmlFor="hr-resignation-remark-approval"
                className="mb-2 block text-sm font-semibold text-slate-700"
              >
                HR Resignation Remark <span className="text-rose-500">*</span>
              </label>

              <textarea
                id="hr-resignation-remark-approval"
                value={hrResignationRemark}
                onChange={(event) => setHrResignationRemark(event.target.value)}
                maxLength={2000}
                rows={3}
                placeholder="Enter HR review remarks for this resignation..."
                disabled={actionLoading === approvingResignationId}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100"
              />

              <p className="mt-1 text-right text-xs text-slate-400">
                {hrResignationRemark.length}/2000
              </p>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setApprovingResignationId(null);
                  setApprovalTemporaryLoginDays("0");
                }}
                disabled={actionLoading === approvingResignationId}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={
                  approvalTemporaryLoginDays.trim() === "" ||
                  hrResignationRemark.trim() === "" ||
                  !Number.isInteger(Number(approvalTemporaryLoginDays)) ||
                  Number(approvalTemporaryLoginDays) < 0 ||
                  Number(approvalTemporaryLoginDays) > 45 ||
                  actionLoading === approvingResignationId
                }
                onClick={() => {
                  const selectedDays = Number(approvalTemporaryLoginDays);

                  void handleResignationReview(
                    approvingResignationId,
                    "approved",
                    undefined,
                    selectedDays,
                    hrResignationRemark.trim()
                  );
                }}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {actionLoading === approvingResignationId
                  ? "Approving..."
                  : "Confirm Approval"}
              </button>
            </div>
          </div>
        </div>
      )}

      {approvingRevertRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-semibold text-slate-900">
              Approve Resignation Reversal
            </h2>

            <p className="mt-2 text-sm text-slate-600">
              Confirm approval of this reversal request. The employee&apos;s previous
              employment state will be restored.
            </p>

            <div className="mt-5">
              <label
                htmlFor="hr-reversal-remark"
                className="mb-2 block text-sm font-semibold text-slate-700"
              >
                HR Review Remark <span className="text-rose-500">*</span>
              </label>

              <textarea
                id="hr-reversal-remark"
                value={hrResignationRemark}
                onChange={(event) =>
                  setHrResignationRemark(event.target.value)
                }
                maxLength={2000}
                rows={4}
                placeholder="Enter HR remarks for approving this reversal..."
                disabled={
                  actionLoading === approvingRevertRequest.revertRequestId
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100"
              />

              <p className="mt-1 text-right text-xs text-slate-400">
                {hrResignationRemark.length}/2000
              </p>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setApprovingRevertRequest(null);
                  setHrResignationRemark("");
                }}
                disabled={
                  actionLoading === approvingRevertRequest.revertRequestId
                }
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={
                  !hrResignationRemark.trim() ||
                  hrResignationRemark.trim().length > 2000 ||
                  actionLoading === approvingRevertRequest.revertRequestId
                }
                onClick={() => {
                  void handleResignationRevertReview(
                    approvingRevertRequest.resignationRequestId,
                    approvingRevertRequest.revertRequestId,
                    "approved",
                    undefined,
                    hrResignationRemark.trim()
                  );
                }}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {actionLoading === approvingRevertRequest.revertRequestId
                  ? "Approving..."
                  : "Confirm Approval"}
              </button>
            </div>
          </div>
        </div>
      )}

      {zeroHoursApprovalTicket && (
        <div className="fixed inset-0 z-[210] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="zero-hours-approval-title"
            aria-describedby="zero-hours-approval-description"
            className="w-full max-w-lg rounded-2xl border border-amber-200 bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
                <AlertCircle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3
                  id="zero-hours-approval-title"
                  className="text-base font-bold text-slate-900"
                >
                  Confirm attendance approval
                </h3>
                <p
                  id="zero-hours-approval-description"
                  className="mt-2 text-sm leading-relaxed text-slate-600"
                >
                  Both Timesheet Hours and Attendance Hours are 0 for this request.
                  If you continue, the system will create a Regularized Present
                  attendance record using the employee&apos;s assigned shift timings
                  and calculate working hours after deducting the 1-hour break
                  (8 hours for a 9-hour shift).
                </p>
                <p className="mt-3 text-xs font-semibold text-amber-800">
                  Please verify the request before continuing. This action will
                  update the employee&apos;s attendance record.
                </p>
              </div>
            </div>

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setZeroHoursApprovalTicket(null)}
                disabled={actionLoading === zeroHoursApprovalTicket.id}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const ticketId = zeroHoursApprovalTicket.id;
                  setZeroHoursApprovalTicket(null);
                  void handleAttendanceTicketReview(ticketId, "approved");
                }}
                disabled={actionLoading === zeroHoursApprovalTicket.id}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {actionLoading === zeroHoursApprovalTicket.id
                  ? "Approving..."
                  : "Continue Approval"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}