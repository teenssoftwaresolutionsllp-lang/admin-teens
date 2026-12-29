
import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";
import {
  getAuthFailureStatus,
  getAuthFailureMessage,
} from "@/lib/supabase-auth-error";

export const dynamic = "force-dynamic";

type Employee = {
  id: string;
  employee_id: string | null;
  user_id: string | null;
  reporting_manager_id: string | null;
  is_reporting_manager: boolean | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  status: string | null;
};

type ApprovalManager = {
  id: string;
  user_id: string;
  first_name: string | null;
  last_name: string | null;
  is_bench_manager?: boolean;
};

function getIndiaToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const year = parts.find((p) => p.type === "year")!.value;
  const month = parts.find((p) => p.type === "month")!.value;
  const day = parts.find((p) => p.type === "day")!.value;

  return `${year}-${month}-${day}`;
}

// =========================================
// AUTHENTICATE EMPLOYEE
// =========================================

async function getAuthenticatedEmployee() {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    const status = getAuthFailureStatus(authError);

    return {
      error: getAuthFailureMessage(status),
      status,
    };
  }

  const admin = await createAdminClient();

  const employeeSelect =
    "id, employee_id, user_id, reporting_manager_id, is_reporting_manager, first_name, last_name, email, status";

  const { data: userMatches, error: userError } = await admin
    .from("employees")
    .select(employeeSelect)
    .eq("user_id", user.id)
    .limit(2);

  if (userError) {
    console.error("WFH employee lookup failed:", userError);

    return {
      error: "Unable to verify employee account.",
      status: 500 as const,
    };
  }

  if (userMatches && userMatches.length > 1) {
    return {
      error: "Multiple employee accounts found. Please contact HR.",
      status: 409 as const,
    };
  }

  let employee: Employee | null =
    userMatches?.length === 1
      ? (userMatches[0] as Employee)
      : null;

  // Fallback using authenticated email.
  if (!employee && user.email) {
    const { data: emailMatches, error: emailError } = await admin
      .from("employees")
      .select(employeeSelect)
      .ilike("email", user.email.trim())
      .limit(2);

    if (emailError) {
      console.error("WFH email lookup failed:", emailError);

      return {
        error: "Unable to verify employee account.",
        status: 500 as const,
      };
    }

    if (emailMatches && emailMatches.length > 1) {
      return {
        error: "Multiple employee accounts found. Please contact HR.",
        status: 409 as const,
      };
    }

    if (emailMatches?.length === 1) {
      employee = emailMatches[0] as Employee;
    }
  }

  if (!employee) {
    return {
      error: "Employee account not found. Please contact HR.",
      status: 403 as const,
    };
  }

  const employeeStatus = String(employee.status ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");

  if (!["active", "on_notice"].includes(employeeStatus)) {
    return {
      error: `Your employee account is '${employeeStatus || "not active"}'. Please contact HR.`,
      status: 403 as const,
    };
  }

  return {
    user,
    employee,
    admin,
  };
}

// =========================================
// FIND PROJECT MANAGER FOR REPORTING MANAGER
// =========================================

async function getProjectManagerForReportingManager(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  employeeId: string
): Promise<{
  manager?: ApprovalManager;
  error?: string;
  status?: number;
}> {
  // Find active project assignments belonging to this RM.
  const { data: assignments, error: assignmentError } = await admin
    .from("project_reporting_managers")
    .select("project_id")
    .eq("reporting_manager_employee_id", employeeId)
    .eq("is_active", true);

  if (assignmentError) {
    console.error("WFH RM project assignment lookup failed:", assignmentError);

    return {
      error: "Unable to find your assigned projects.",
      status: 500,
    };
  }

  const projectIds = [
    ...new Set(
      (assignments ?? [])
        .map((item) => item.project_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];

  if (projectIds.length === 0) {
    return {
      error:
        "No active project assignment was found for your account. Please contact HR.",
      status: 400,
    };
  }

  // Find the employees who created those projects.
  const { data: projects, error: projectsError } = await admin
    .from("projects")
    .select("created_by_employee_id")
    .in("id", projectIds);

  if (projectsError) {
    console.error("WFH project lookup failed:", projectsError);

    return {
      error: "Unable to identify your Project Manager.",
      status: 500,
    };
  }

  const projectManagerIds = [
    ...new Set(
      (projects ?? [])
        .map((project) => project.created_by_employee_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];

  if (projectManagerIds.length === 0) {
    return {
      error:
        "No Project Manager is linked to your assigned projects. Please contact HR.",
      status: 400,
    };
  }

  // In this HRMS, Project Manager accounts use designation Manager.
  const { data: projectManagers, error: managerError } = await admin
    .from("employees")
    .select("id, user_id, first_name, last_name, designation, status")
    .in("id", projectManagerIds);

  if (managerError) {
    console.error("WFH Project Manager lookup failed:", managerError);

    return {
      error: "Unable to load your Project Manager account.",
      status: 500,
    };
  }

  const validManagers = (projectManagers ?? []).filter((item) => {
    const designation = String(item.designation ?? "")
      .trim()
      .toLowerCase();

    const status = String(item.status ?? "")
      .trim()
      .toLowerCase();

    return (
      designation === "manager" &&
      status === "active" &&
      Boolean(item.user_id)
    );
  });

  if (validManagers.length === 0) {
    return {
      error:
        "Your Project Manager does not have an active linked user account. Please contact HR.",
      status: 400,
    };
  }

  if (validManagers.length > 1) {
    return {
      error:
        "Multiple Project Managers were found for your assigned projects. Please contact HR to confirm your approval manager.",
      status: 409,
    };
  }

  const selected = validManagers[0];

  return {
    manager: {
      id: selected.id,
      user_id: selected.user_id!,
      first_name: selected.first_name,
      last_name: selected.last_name,
      is_bench_manager: false,
    },
  };
}

// =========================================
// FIND REPORTING MANAGER FOR NORMAL EMPLOYEE
// =========================================

async function getReportingManager(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  reportingManagerId: string | null
): Promise<{
  manager?: ApprovalManager;
  error?: string;
  status?: number;
}> {
  if (!reportingManagerId) {
    return {
      error:
        "No reporting manager is assigned to your account. Please contact HR.",
      status: 400,
    };
  }

  const { data: manager, error } = await admin
    .from("employees")
    .select("id, user_id, first_name, last_name, status, is_bench_manager")
    .eq("id", reportingManagerId)
    .maybeSingle();

  if (error) {
    console.error("WFH reporting manager lookup failed:", error);

    return {
      error: "Unable to find your reporting manager.",
      status: 500,
    };
  }

  if (!manager || !manager.user_id) {
    return {
      error:
        "Your reporting manager does not have a linked user account. Please contact HR.",
      status: 400,
    };
  }

  const managerStatus = String(manager.status ?? "")
    .trim()
    .toLowerCase();

  if (managerStatus !== "active") {
    return {
      error:
        "Your reporting manager account is not active. Please contact HR.",
      status: 400,
    };
  }

  return {
    manager: {
      id: manager.id,
      user_id: manager.user_id,
      first_name: manager.first_name,
      last_name: manager.last_name,
      is_bench_manager: manager.is_bench_manager === true,
    },
  };
}

// =========================================
// GET: EMPLOYEE WFH HISTORY
// =========================================

export async function GET() {
  try {
    const result = await getAuthenticatedEmployee();

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    const { employee, admin } = result;

    const { data, error } = await admin
      .from("wfh_requests")
      .select("*")
      .eq("employee_id", employee.id)
      .order("request_date", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      console.error("WFH history fetch failed:", error);

      return NextResponse.json(
        { error: "Unable to load WFH request history." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { requests: data ?? [] },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
      }
    );
  } catch (error) {
    console.error("WFH GET error:", error);

    return NextResponse.json(
      { error: "Internal server error." },
      { status: 500 }
    );
  }
}

// =========================================
// POST: CREATE WFH REQUEST
//
// NORMAL EMPLOYEE -> REPORTING MANAGER
// REPORTING MANAGER -> PROJECT MANAGER
// =========================================

export async function POST(request: Request) {
  try {
    // 1. Authenticate employee.
    const result = await getAuthenticatedEmployee();

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    const { employee, admin } = result;

    // 2. Read body.
    let body: Record<string, unknown>;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const requestDate =
      typeof body.request_date === "string"
        ? body.request_date.trim()
        : "";

    const reason =
      typeof body.reason === "string"
        ? body.reason.trim()
        : "";

    // 3. Validate date format.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestDate)) {
      return NextResponse.json(
        { error: "Please provide a valid WFH date." },
        { status: 400 }
      );
    }

    // 4. Validate actual calendar date.
    const [year, month, day] = requestDate.split("-").map(Number);

    const parsedDate = new Date(Date.UTC(year, month - 1, day));

    const validDate =
      parsedDate.getUTCFullYear() === year &&
      parsedDate.getUTCMonth() === month - 1 &&
      parsedDate.getUTCDate() === day;

    if (!validDate) {
      return NextResponse.json(
        { error: "Please provide a valid calendar date." },
        { status: 400 }
      );
    }

    // 5. Prevent past dates.
    if (requestDate < getIndiaToday()) {
      return NextResponse.json(
        { error: "WFH requests cannot be submitted for past dates." },
        { status: 400 }
      );
    }

    // 6. Validate reason.
    if (!reason || reason.length < 5) {
      return NextResponse.json(
        {
          error: "Please provide a reason of at least 5 characters.",
        },
        { status: 400 }
      );
    }

    if (reason.length > 1000) {
      return NextResponse.json(
        { error: "Reason cannot exceed 1000 characters." },
        { status: 400 }
      );
    }

    // =====================================
    // 7. DETERMINE EMPLOYEE TYPE
    // =====================================

    // Check actual active project assignments.
    // This is important because the is_reporting_manager
    // flag may be false or NULL for an assigned RM.

    const { data: rmAssignments, error: rmAssignmentError } =
      await admin
        .from("project_reporting_managers")
        .select("project_id")
        .eq("reporting_manager_employee_id", employee.id)
        .eq("is_active", true);

    if (rmAssignmentError) {
      console.error(
        "WFH Reporting Manager detection failed:",
        rmAssignmentError
      );
      return NextResponse.json(
        { error: "Unable to verify your reporting manager assignment." },
        { status: 500 }
      );
    }

    const hasActiveProjectAssignment =
      (rmAssignments ?? []).length > 0;

    const isReportingManager =
      employee.is_reporting_manager === true ||
      hasActiveProjectAssignment;

    // =====================================
    // 8. FIND APPROVAL MANAGER
    // =====================================

    let approvalManager: ApprovalManager;
    let isBenchManagerFallback = false;
    let notificationRecipientUserIds: string[] | null = null;

    if (isReportingManager) {
      // Reporting Manager -> Project Manager.
      const result = await getProjectManagerForReportingManager(
        admin,
        employee.id
      );

      if (result.error || !result.manager) {
        return NextResponse.json(
          { error: result.error },
          { status: result.status ?? 400 }
        );
      }

      approvalManager = result.manager;
    } else if (employee.reporting_manager_id) {
      // Normal Employee -> Reporting Manager.
      const result = await getReportingManager(
        admin,
        employee.reporting_manager_id
      );

      if (result.error || !result.manager) {
        return NextResponse.json(
          { error: result.error },
          { status: result.status ?? 400 }
        );
      }

      approvalManager = result.manager;
    } else {
      const { data: benchManagers, error: benchManagerError } = await admin
        .from("employees")
        .select("id, user_id, first_name, last_name")
        .eq("is_bench_manager", true)
        .not("user_id", "is", null);

      if (benchManagerError) {
        console.error("WFH bench manager lookup failed:", benchManagerError);
        return NextResponse.json(
          { error: "Unable to find a bench manager for your request." },
          { status: 500 }
        );
      }

      const availableBenchManagers = benchManagers ?? [];

      if (availableBenchManagers.length === 0) {
        return NextResponse.json(
          {
            error:
              "No reporting manager or bench manager is assigned to your account. Please contact HR.",
          },
          { status: 400 }
        );
      }

      const benchManager = availableBenchManagers[0];
      approvalManager = {
        id: benchManager.id,
        user_id: benchManager.user_id,
        first_name: benchManager.first_name,
        last_name: benchManager.last_name,
        is_bench_manager: true,
      };
      notificationRecipientUserIds = Array.from(
        new Set(
          availableBenchManagers.map((manager) => manager.user_id)
        )
      );
      isBenchManagerFallback = true;
    }

    // =====================================
    // 9. CREATE WFH REQUEST
    // =====================================

    const { data: wfhRequest, error: insertError } = await admin
      .from("wfh_requests")
      .insert({
        employee_id: employee.id,
        request_date: requestDate,
        reason,
        status: "pending_manager",
      })
      .select("*")
      .single();

    if (insertError) {
      console.error("WFH request creation failed:", {
        message: insertError.message,
        details: insertError.details,
        hint: insertError.hint,
        code: insertError.code,
      });

      if (insertError.code === "23505") {
        return NextResponse.json(
          {
            error: "You already have a WFH request for this date.",
          },
          { status: 409 }
        );
      }

      return NextResponse.json(
        {
          error: "Unable to submit WFH request.",
          details: insertError.message,
          code: insertError.code,
          hint: insertError.hint,
        },
        { status: 500 }
      );
    }

    // =====================================
    // 10. PREPARE NOTIFICATION
    // =====================================

    const employeeName =
      `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim() ||
      employee.employee_id ||
      "An employee";

    const notificationTitle = isReportingManager
      ? "New Reporting Manager WFH Request"
      : "New WFH Request - Manager Review";

    const notificationMessage = isReportingManager
      ? `${employeeName} has submitted a Work From Home request for ${requestDate}. Please review it as Project Manager.`
      : `${employeeName} has submitted a Work From Home request for ${requestDate}. Please review it.`;

    const isBenchManagerApproval =
      !isReportingManager &&
      (isBenchManagerFallback ||
        approvalManager.is_bench_manager === true);
    const notificationType = isReportingManager
      ? "project_manager_wfh"
      : isBenchManagerApproval
        ? "bench_manager_wfh"
        : "manager_wfh";

    // =====================================
    // 11. SEND NOTIFICATION
    // =====================================

    const notificationRecipients =
      notificationRecipientUserIds ?? [approvalManager.user_id];
    const { error: notificationError } = await admin
      .from("notifications")
      .insert(
        notificationRecipients.map((recipientUserId) => ({
          recipient_user_id: recipientUserId,
          employee_id: employee.id,
          title: notificationTitle,
          message: notificationMessage,
          type: notificationType,
          is_read: false,
        }))
      );

    if (notificationError) {
      console.error("WFH notification failed:", {
        message: notificationError.message,
        details: notificationError.details,
        hint: notificationError.hint,
        code: notificationError.code,
      });
    }

    // =====================================
    // 12. RETURN SUCCESS
    // =====================================

    const approvalManagerType = isReportingManager
      ? "Project Manager"
      : isBenchManagerApproval
        ? "Bench Manager"
        : "Reporting Manager";

    return NextResponse.json(
      {
        success: true,
        message: `WFH request submitted successfully and sent to your ${approvalManagerType}.`,
        request: wfhRequest,
        approvalManager: {
          id: approvalManager.id,
          name:
            `${approvalManager.first_name ?? ""} ${approvalManager.last_name ?? ""}`.trim(),
          type: approvalManagerType,
        },
        notificationSent: !notificationError,
        ...(notificationError
          ? {
              notificationWarning:
                "The WFH request was created, but its manager notification could not be sent.",
            }
          : {}),
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("WFH POST error:", error);

    return NextResponse.json(
      { error: "Internal server error." },
      { status: 500 }
    );
  }
}
