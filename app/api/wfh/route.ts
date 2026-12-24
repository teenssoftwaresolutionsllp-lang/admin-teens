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

// =========================================
// GET INDIA TODAY
// =========================================

function getIndiaToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const year = parts.find((part) => part.type === "year")!.value;
  const month = parts.find((part) => part.type === "month")!.value;
  const day = parts.find((part) => part.type === "day")!.value;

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
    "id, employee_id, user_id, reporting_manager_id, first_name, last_name, email, status";

  const { data: userIdMatches, error: userIdError } = await admin
    .from("employees")
    .select(employeeSelect)
    .eq("user_id", user.id)
    .limit(2);

  if (userIdError) {
    console.error("WFH employee lookup failed:", userIdError);

    return {
      error: "Unable to verify employee account.",
      status: 500 as const,
    };
  }

  let employee = null;

  if (userIdMatches && userIdMatches.length > 1) {
    return {
      error: "Multiple employee accounts found. Please contact HR.",
      status: 409 as const,
    };
  }

  if (userIdMatches?.length === 1) {
    employee = userIdMatches[0];
  }

  // Fallback using email.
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
      employee = emailMatches[0];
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
// GET: FETCH EMPLOYEE WFH REQUESTS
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
// AND NOTIFY REPORTING MANAGER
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

    // 2. Read request body.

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

    const isValidCalendarDate =
      parsedDate.getUTCFullYear() === year &&
      parsedDate.getUTCMonth() === month - 1 &&
      parsedDate.getUTCDate() === day;

    if (!isValidCalendarDate) {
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

    // 7. Verify reporting manager assignment.

    let targetManagerId = employee.reporting_manager_id;

    if (!targetManagerId) {
      const { data: benchMgr } = await admin
        .from("employees")
        .select("id")
        .eq("is_bench_manager", true)
        .limit(1)
        .maybeSingle();

      targetManagerId = benchMgr?.id ?? null;
    }

    if (!targetManagerId) {
      return NextResponse.json(
        {
          error:
            "No reporting manager or bench manager is assigned to your account. Please contact HR.",
        },
        { status: 400 }
      );
    }

    const { data: manager, error: managerError } = await admin
      .from("employees")
      .select("id, user_id, first_name, last_name")
      .eq("id", targetManagerId)
      .maybeSingle();

    if (managerError) {
      console.error("WFH manager lookup failed:", managerError);

      return NextResponse.json(
        { error: "Unable to find your reporting manager." },
        { status: 500 }
      );
    }

    if (!manager || !manager.user_id) {
      return NextResponse.json(
        {
          error:
            "Your reporting manager does not have a linked user account. Please contact HR.",
        },
        { status: 400 }
      );
    }

    // 8. Create WFH request for manager review.

    const { data, error } = await admin
      .from("wfh_requests")
      .insert({
        employee_id: employee.id,
        request_date: requestDate,
        reason,
        status: "pending_manager",
      })
      .select("*")
      .single();

    if (error) {
      console.error("WFH request creation failed:", {
        message: error.message,
        details: error.details,
        hint: error.hint,
        code: error.code,
      });

      if (error.code === "23505") {
        return NextResponse.json(
          {
            error: "You already have a WFH request for this date.",
          },
          { status: 409 }
        );
      }

      // Temporary diagnostic response.
      return NextResponse.json(
        {
          error: "Unable to submit WFH request.",
          details: error.message,
          code: error.code,
          hint: error.hint,
        },
        { status: 500 }
      );
    }

    // 9. Prepare employee name.

    const employeeName =
      `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim() ||
      employee.employee_id ||
      "An employee";

    // 10. Notify assigned reporting manager.

    let notificationError = null;
    if (!employee.reporting_manager_id) {
      const { data: benchMgrs } = await admin
        .from("employees")
        .select("user_id")
        .eq("is_bench_manager", true);

      const targetUserIds = Array.from(
        new Set(
          (benchMgrs || [])
            .map((m) => m.user_id)
            .filter((uid): uid is string => Boolean(uid))
        )
      );

      if (targetUserIds.length > 0) {
        const { error } = await admin.from("notifications").insert(
          targetUserIds.map((uid) => ({
            recipient_user_id: uid,
            employee_id: employee.id,
            title: "New WFH Request - Manager Review",
            message: `${employeeName} has submitted a Work From Home request for ${requestDate}. Please review it.`,
            type: "manager_wfh",
            is_read: false,
          }))
        );
        notificationError = error;
      }
    } else {
      const { error } = await admin.from("notifications").insert({
        recipient_user_id: manager.user_id,
        employee_id: employee.id,
        title: "New WFH Request - Manager Review",
        message: `${employeeName} has submitted a Work From Home request for ${requestDate}. Please review it.`,
        type: "manager_wfh",
        is_read: false,
      });
      notificationError = error;
    }

    if (notificationError) {
      console.error("WFH manager notification failed:", {
        message: notificationError.message,
        details: notificationError.details,
        hint: notificationError.hint,
        code: notificationError.code,
      });
    }

    // 11. Return success.

    return NextResponse.json(
      {
        success: true,
        message:
          "WFH request submitted successfully and sent to your reporting manager.",
        request: data,
        notificationSent: !notificationError,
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
