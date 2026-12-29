import { NextResponse } from "next/server";
import {
  createAdminClient,
  createClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const noCacheHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
  Expires: "0",
};

function jsonResponse(
  data: Record<string, unknown>,
  status = 200
) {
  return new NextResponse(JSON.stringify(data), {
    status,
    headers: noCacheHeaders,
  });
}

async function getAuthenticatedUser() {
  const supabase = await createClient();

  const { data, error } = await supabase.auth.getUser();

  if (error) {
    console.error("Notification authentication failed:", {
      message: error.message,
      name: error.name,
      status: error.status,
    });
  }

  return { user: data.user, error };
}

function authenticationFailure(
  error?: { message: string; name?: string; status?: number } | null
) {
  const temporaryFailure =
    error?.name === "AuthRetryableFetchError" ||
    error?.name === "AbortError" ||
    error?.status === 0 ||
    (error?.status !== undefined && error.status >= 500);

  return jsonResponse(
    {
      success: false,
      error: temporaryFailure
        ? "Authentication service temporarily unavailable."
        : "Unauthorized",
      ...(temporaryFailure ? { retryable: true } : {}),
    },
    temporaryFailure ? 503 : 401
  );
}

async function getEmployeeId(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  userId: string,
  email?: string | null
): Promise<string | null> {
  let employeeQuery = await admin
    .from("employees")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();

  if (employeeQuery.error) {
    throw new Error(employeeQuery.error.message);
  }

  if (!employeeQuery.data && email) {
    employeeQuery = await admin
      .from("employees")
      .select("id")
      .eq("email", email)
      .maybeSingle();

    if (employeeQuery.error) {
      throw new Error(employeeQuery.error.message);
    }
  }

  return employeeQuery.data?.id ?? null;
}

async function getManagerNotificationContext(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  employeeId: string | null
): Promise<{
  canReceiveManagerNotifications: boolean;
  isBenchManager: boolean;
  isProjectManager: boolean;
}> {
  if (!employeeId) {
    return {
      canReceiveManagerNotifications: false,
      isBenchManager: false,
      isProjectManager: false,
    };
  }

  const { data, error } = await admin
    .from("employees")
    .select(
      "designation, is_reporting_manager, is_bench_manager"
    )
    .eq("id", employeeId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  const isBenchManager = data?.is_bench_manager === true;
  const isProjectManager =
    String(data?.designation ?? "").trim().toLowerCase() === "manager";

  return {
    canReceiveManagerNotifications:
      data?.is_reporting_manager === true ||
      isBenchManager ||
      isProjectManager,
    isBenchManager,
    isProjectManager,
  };
}

// GET: Fetch notifications for the logged-in user.
export async function GET() {
  try {
    const { user, error: authError } = await getAuthenticatedUser();

    if (!user) {
      const response = authenticationFailure(authError);
      if (response.status === 503) {
        response.headers.set("Retry-After", "5");
      }
      return response;
    }

    const admin = await createAdminClient();

    const employeeId = await getEmployeeId(
      admin,
      user.id,
      user.email
    );

    const managerContext = await getManagerNotificationContext(
      admin,
      employeeId
    );

    let recipientQuery = admin
      .from("notifications")
      .select(
        "id, recipient_user_id, employee_id, title, message, type, is_read, created_at"
      )
      .eq("recipient_user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(50);

    // Manager-only notifications should not appear
    // in a normal employee's notification list.
    if (!managerContext.canReceiveManagerNotifications) {
      recipientQuery = recipientQuery
        .neq("type", "manager_leave")
        .neq("type", "bench_manager_leave")
        .neq("type", "project_manager_leave")
        .neq("type", "bench_manager_wfh")
        .neq("type", "manager_wfh")
        .neq("type", "project_manager_wfh")
        .neq("type", "timesheet_submitted")
        .neq("type", "manager_assignment")
        .neq("type", "manager_unassignment")
        .neq("type", "resource_request");
    }

    const {
      data: recipientRows,
      error: recipientError,
    } = await recipientQuery;

    if (recipientError) {
      throw new Error(recipientError.message);
    }

    // Fetch employee-linked notifications.
    let employeeRows: typeof recipientRows = [];

    if (employeeId) {
      const { data, error } = await admin
        .from("notifications")
        .select(
          "id, recipient_user_id, employee_id, title, message, type, is_read, created_at"
        )
        .eq("employee_id", employeeId)
        .is("recipient_user_id", null)
        .order("created_at", { ascending: false })
        .limit(50);

      if (error) {
        throw new Error(error.message);
      }

      employeeRows = data ?? [];
    }

    // Combine notifications and remove duplicates.
    const uniqueRows = new Map(
      [
        ...(recipientRows ?? []),
        ...(employeeRows ?? []),
      ].map((item) => [item.id, item])
    );

    const notifications = [...uniqueRows.values()]
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() -
          new Date(a.created_at).getTime()
      )
      .slice(0, 50)
      .map((item) => {
        let type = item.type ?? "info";

        if (managerContext.isBenchManager) {
          if (type === "manager_leave") type = "bench_manager_leave";
          if (type === "manager_wfh") type = "bench_manager_wfh";
        } else if (managerContext.isProjectManager) {
          if (type === "manager_leave") type = "project_manager_leave";
          if (type === "manager_wfh") type = "project_manager_wfh";
        }

        return {
          id: item.id,
          title: item.title,
          message: item.message,
          type,
          time: item.created_at,
          created_at: item.created_at,
          read: Boolean(item.is_read),
          is_read: Boolean(item.is_read),
        };
      });

    const unreadCount = notifications.filter(
      (item) => !item.read
    ).length;

    return jsonResponse({
      success: true,
      notifications,
      unreadCount,
    });
  } catch (error: unknown) {
    console.error("GET /api/notifications failed:", error);

    return jsonResponse(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to load notifications.",
        notifications: [],
        unreadCount: 0,
      },
      500
    );
  }
}

// PATCH: Mark one notification or all notifications as read.
export async function PATCH(request: Request) {
  try {
    const { user, error: authError } = await getAuthenticatedUser();

    if (!user) {
      const response = authenticationFailure(authError);
      if (response.status === 503) {
        response.headers.set("Retry-After", "5");
      }
      return response;
    }

    const admin = await createAdminClient();

    const employeeId = await getEmployeeId(
      admin,
      user.id,
      user.email
    );

    const requestBody = await request.text();

    let body: {
      notificationId?: string | number;
      id?: string | number;
      markAllAsRead?: boolean;
    } = {};

    if (requestBody.trim()) {
      try {
        body = JSON.parse(requestBody);
      } catch {
        return jsonResponse(
          {
            success: false,
            error: "Invalid request body.",
          },
          400
        );
      }
    }

    const requestedId =
      body.notificationId ?? body.id;

    // Mark one notification as read.
    if (
      requestedId !== undefined &&
      requestedId !== null
    ) {
      const notificationId = String(requestedId).trim();

      if (!notificationId) {
        return jsonResponse(
          {
            success: false,
            error: "Invalid notification ID.",
          },
          400
        );
      }

      const {
        data: recipientNotification,
        error: recipientError,
      } = await admin
        .from("notifications")
        .update({ is_read: true })
        .eq("id", notificationId)
        .eq("recipient_user_id", user.id)
        .eq("is_read", false)
        .select("id")
        .maybeSingle();

      if (recipientError) {
        throw new Error(recipientError.message);
      }

      let updatedNotification = recipientNotification;

      // Check employee-linked notifications.
      if (!updatedNotification && employeeId) {
        const { data, error } = await admin
          .from("notifications")
          .update({ is_read: true })
          .eq("id", notificationId)
          .eq("employee_id", employeeId)
          .is("recipient_user_id", null)
          .eq("is_read", false)
          .select("id")
          .maybeSingle();

        if (error) {
          throw new Error(error.message);
        }

        updatedNotification = data;
      }

      // Check whether it already exists and belongs to the user.
      if (!updatedNotification) {
        const {
          data: directExisting,
          error: directError,
        } = await admin
          .from("notifications")
          .select("id")
          .eq("id", notificationId)
          .eq("recipient_user_id", user.id)
          .maybeSingle();

        if (directError) {
          throw new Error(directError.message);
        }

        let employeeExisting = null;

        if (!directExisting && employeeId) {
          const { data, error } = await admin
            .from("notifications")
            .select("id")
            .eq("id", notificationId)
            .eq("employee_id", employeeId)
            .is("recipient_user_id", null)
            .maybeSingle();

          if (error) {
            throw new Error(error.message);
          }

          employeeExisting = data;
        }

        if (!directExisting && !employeeExisting) {
          return jsonResponse(
            {
              success: false,
              error:
                "Notification not found or you do not have permission to update it.",
            },
            404
          );
        }
      }

      return jsonResponse({
        success: true,
        notificationId,
      });
    }

    // Mark all direct notifications as read.
    const { error: recipientError } = await admin
      .from("notifications")
      .update({ is_read: true })
      .eq("recipient_user_id", user.id)
      .eq("is_read", false);

    if (recipientError) {
      throw new Error(recipientError.message);
    }

    // Mark all employee-linked notifications as read.
    if (employeeId) {
      const { error } = await admin
        .from("notifications")
        .update({ is_read: true })
        .eq("employee_id", employeeId)
        .is("recipient_user_id", null)
        .eq("is_read", false);

      if (error) {
        throw new Error(error.message);
      }
    }

    return jsonResponse({
      success: true,
      message: "Notifications marked as read.",
    });
  } catch (error: unknown) {
    console.error("PATCH /api/notifications failed:", error);

    return jsonResponse(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to mark notifications as read.",
      },
      500
    );
  }
}
