
import { NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";
import {
  circularReportingGuard,
  isOperationalEmployee,
  logAssignmentHistory,
  notifyEmployeesOfManagerChange,
  notifyHrUsers,
} from "@/lib/reporting-manager-utils";
import {
  getAllowedDepartmentIds,
  getHrAccessContext,
  hasPermission,
} from "@/lib/hr-permissions";

export const dynamic = "force-dynamic";

async function authenticateAssignmentRequester() {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      errorResponse: NextResponse.json(
        { success: false, error: "Unauthorized." },
        { status: 401 }
      ),
    };
  }

  const admin = await createAdminClient();

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return {
      errorResponse: NextResponse.json(
        { success: false, error: "Unable to verify permissions." },
        { status: 403 }
      ),
    };
  }

  const role = String(profile.role || "").toLowerCase();
  const hrCtx = await getHrAccessContext();
  const canEditProfiles = hasPermission(hrCtx, "employees.profiles", "edit");
  const canEditLifecycle = hasPermission(hrCtx, "employees.lifecycle", "edit");
  const isAdmin = ["hr", "ceo"].includes(role) || canEditProfiles || canEditLifecycle;

  let allowedDepartmentIds: string[] | null = null;
  if (!["hr", "ceo"].includes(role)) {
    if (canEditProfiles && canEditLifecycle) {
      const pDepts = getAllowedDepartmentIds(hrCtx, "employees.profiles", "edit");
      const lDepts = getAllowedDepartmentIds(hrCtx, "employees.lifecycle", "edit");
      allowedDepartmentIds =
        pDepts === null || lDepts === null
          ? null
          : [...new Set([...pDepts, ...lDepts])];
    } else if (canEditProfiles) {
      allowedDepartmentIds = getAllowedDepartmentIds(hrCtx, "employees.profiles", "edit");
    } else if (canEditLifecycle) {
      allowedDepartmentIds = getAllowedDepartmentIds(hrCtx, "employees.lifecycle", "edit");
    } else {
      allowedDepartmentIds = [];
    }
  }

  return { user, role, isAdmin, allowedDepartmentIds, admin };
}

function parseEmployeeIds(body: Record<string, unknown>): string[] {
  if (Array.isArray(body.employeeIds)) {
    const unique = new Set(
      body.employeeIds
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
    );

    return Array.from(unique);
  }

  if (typeof body.employeeId === "string" && body.employeeId.trim()) {
    return [body.employeeId.trim()];
  }

  return [];
}

type EmployeeNotificationTarget = {
  id: string;
  employee_id: string | null;
  first_name: string | null;
  last_name: string | null;
  designation?: string | null;
  reporting_manager_id?: string | null;
};

function formatEmployeeSummary(emp: EmployeeNotificationTarget): string {
  const fullName =
    `${emp.first_name ?? ""} ${emp.last_name ?? ""}`.trim() ||
    emp.employee_id ||
    "Employee";

  const details = [emp.employee_id, emp.designation]
    .filter((value): value is string => Boolean(value && value.trim()))
    .join(" · ");

  return details ? `${fullName} (${details})` : fullName;
}

function formatEmployeePreviewList(
  employees: EmployeeNotificationTarget[]
): string {
  const maxPreview = 5;

  const preview = employees
    .slice(0, maxPreview)
    .map(formatEmployeeSummary)
    .join(", ");

  const remainingCount = employees.length - maxPreview;

  return remainingCount > 0
    ? `${preview}, and ${remainingCount} more`
    : preview;
}

async function notifyReportingManagerTeamChange(params: {
  admin: Awaited<ReturnType<typeof createAdminClient>>;
  managerUserId: string;
  employees: EmployeeNotificationTarget[];
  action: "assigned" | "unassigned" | "reassigned_out";
}): Promise<boolean> {
  const { admin, managerUserId, employees, action } = params;

  if (!managerUserId || employees.length === 0) {
    return false;
  }

  try {
    const isSingle = employees.length === 1;
    const isAssigned = action === "assigned";

    const title = isAssigned
      ? isSingle
        ? "New Team Member Assigned"
        : "New Team Members Assigned"
      : isSingle
        ? "Team Member Unassigned"
        : "Team Members Unassigned";

    let message = "";

    if (isSingle) {
      const summary = formatEmployeeSummary(employees[0]);

      if (action === "assigned") {
        message = `${summary} has been assigned to you as a direct report.`;
      } else if (action === "reassigned_out") {
        message = `${summary} has been unassigned from your team and reassigned to another reporting manager.`;
      } else {
        message = `${summary} has been unassigned from your team.`;
      }
    } else {
      const list = formatEmployeePreviewList(employees);

      if (action === "assigned") {
        message = `${employees.length} employees have been assigned to you as direct reports: ${list}.`;
      } else if (action === "reassigned_out") {
        message = `${employees.length} employees have been unassigned from your team and reassigned to another reporting manager: ${list}.`;
      } else {
        message = `${employees.length} employees have been unassigned from your team: ${list}.`;
      }
    }

    const { error } = await admin.from("notifications").insert({
      recipient_user_id: managerUserId,
      employee_id: isSingle ? employees[0].id : null,
      title,
      message,
      type: isAssigned ? "manager_assignment" : "manager_unassignment",
      is_read: false,
    });

    if (error) {
      throw new Error(error.message);
    }

    return true;
  } catch (error) {
    console.error(
      "Reporting Manager team change notification failed:",
      error
    );

    return false;
  }
}

async function notifyPreviousManagersOfRemoval(params: {
  admin: Awaited<ReturnType<typeof createAdminClient>>;
  employees: EmployeeNotificationTarget[];
  action: "unassigned" | "reassigned_out";
  excludeManagerId?: string;
}): Promise<number> {
  const { admin, employees, action, excludeManagerId } = params;

  const groupedByManager = new Map<
    string,
    EmployeeNotificationTarget[]
  >();

  for (const emp of employees) {
    const prevManagerId = emp.reporting_manager_id;

    if (!prevManagerId || prevManagerId === excludeManagerId) {
      continue;
    }

    const list = groupedByManager.get(prevManagerId) ?? [];
    list.push(emp);
    groupedByManager.set(prevManagerId, list);
  }

  if (groupedByManager.size === 0) {
    return 0;
  }

  try {
    const previousManagerIds = Array.from(groupedByManager.keys());

    const { data: managers, error } = await admin
      .from("employees")
      .select("id, user_id")
      .in("id", previousManagerIds);

    if (error || !managers) {
      if (error) {
        console.error(
          "Failed to fetch previous reporting managers:",
          error
        );
      }

      return 0;
    }

    let sentCount = 0;

    for (const prevManager of managers) {
      if (!prevManager.user_id) {
        continue;
      }

      const impactedEmployees =
        groupedByManager.get(prevManager.id) ?? [];

      const sent = await notifyReportingManagerTeamChange({
        admin,
        managerUserId: prevManager.user_id,
        employees: impactedEmployees,
        action,
      });

      if (sent) {
        sentCount += 1;
      }
    }

    return sentCount;
  } catch (error) {
    console.error(
      "Previous reporting manager notification lookup failed:",
      error
    );

    return 0;
  }
}

// ======================================================
// GET - HR/CEO view employees without assigned projects
// ======================================================

export async function GET(request: Request) {
  try {
    const auth = await authenticateAssignmentRequester();

    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { isAdmin, admin } = auth;

    if (!isAdmin) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Only HR or CEO can view all reporting manager assignments.",
        },
        { status: 403 }
      );
    }

    const extrasOnly =
      new URL(request.url).searchParams.get("extras") === "1";

    const [historyRes, requestsRes] = await Promise.all([
      admin
        .from("reporting_manager_history")
        .select(
          "id, employee_id, previous_manager_id, new_manager_id, action, changed_by, note, created_at"
        )
        .order("created_at", { ascending: false })
        .limit(200),

      admin
        .from("reporting_manager_transfer_requests")
        .select(
          "id, employee_id, from_manager_id, to_manager_id, requested_by, reason, status, review_note, created_at, reviewed_at"
        )
        .order("created_at", { ascending: false })
        .limit(200),
    ]);

    if (historyRes.error) {
      console.warn(
        "Reporting Manager history unavailable:",
        historyRes.error.message
      );
    }

    if (requestsRes.error) {
      console.warn(
        "Transfer requests unavailable:",
        requestsRes.error.message
      );
    }

    const history = historyRes.error ? [] : historyRes.data ?? [];
    const transferRequests = requestsRes.error
      ? []
      : requestsRes.data ?? [];

    if (extrasOnly) {
      return NextResponse.json(
        { success: true, history, transferRequests },
        {
          headers: {
            "Cache-Control": "no-store, max-age=0",
          },
        }
      );
    }

    const [employeesRes, departmentsRes, projectsRes] =
      await Promise.all([
        admin
          .from("employees")
          .select(
            "id, user_id, employee_id, first_name, last_name, email, designation, status, department_id, project_id, reporting_manager_id, reporting_manager, is_reporting_manager, profile_photo_url"
          )
          // Only employees without a project are returned.
          // Existing reporting_manager_id does not exclude them.
          .is("project_id", null)
          .order("first_name", { ascending: true }),

        admin
          .from("departments")
          .select("id, name")
          .order("name", { ascending: true }),

        admin
          .from("projects")
          .select("id, name")
          .order("name", { ascending: true }),
      ]);

    if (employeesRes.error) {
      throw employeesRes.error;
    }

    if (departmentsRes.error) {
      throw departmentsRes.error;
    }

    if (projectsRes.error) {
      throw projectsRes.error;
    }

    return NextResponse.json(
      {
        success: true,
        employees: employeesRes.data ?? [],
        departments: departmentsRes.data ?? [],
        projects: projectsRes.data ?? [],
        history,
        transferRequests,
      },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (error: unknown) {
    console.error(
      "Reporting Manager assignments GET error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to load reporting manager assignments.",
      },
      { status: 500 }
    );
  }
}

// ======================================================
// POST - Assign or reassign Reporting Manager
// ======================================================

export async function POST(request: Request) {
  try {
    const auth = await authenticateAssignmentRequester();

    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user, role, isAdmin, admin } = auth;

    if (!isAdmin && role !== "employee") {
      return NextResponse.json(
        { success: false, error: "You are not authorized." },
        { status: 403 }
      );
    }

    const body = (await request.json()) as Record<string, unknown>;

    const isBulkRequest = Array.isArray(body.employeeIds);
    const employeeIds = parseEmployeeIds(body);

    const requestedManagerId =
      typeof body.managerEmployeeId === "string"
        ? body.managerEmployeeId.trim()
        : "";

    if (employeeIds.length === 0) {
      return NextResponse.json(
        { success: false, error: "Employee ID is required." },
        { status: 400 }
      );
    }

    if (isBulkRequest && !isAdmin) {
      return NextResponse.json(
        {
          success: false,
          error: "Only HR or CEO can bulk assign employees.",
        },
        { status: 403 }
      );
    }

    // Identify the manager.
    let managerId = requestedManagerId;

    if (!isAdmin) {
      if (requestedManagerId) {
        return NextResponse.json(
          {
            success: false,
            error:
              "You cannot assign employees on behalf of another manager.",
          },
          { status: 403 }
        );
      }

      const { data: currentManager, error: managerError } =
        await admin
          .from("employees")
          .select("id, project_id, is_reporting_manager")
          .eq("user_id", user.id)
          .maybeSingle();

      if (managerError || !currentManager) {
        return NextResponse.json(
          { success: false, error: "Employee record not found." },
          { status: 404 }
        );
      }

      if (currentManager.is_reporting_manager !== true) {
        return NextResponse.json(
          {
            success: false,
            error:
              "You are not authorized as a Reporting Manager.",
          },
          { status: 403 }
        );
      }

      managerId = currentManager.id;
    }

    if (!managerId) {
      return NextResponse.json(
        {
          success: false,
          error: "Reporting Manager is required.",
        },
        { status: 400 }
      );
    }

    // Verify the selected manager.
    const { data: manager, error: selectedManagerError } =
      await admin
        .from("employees")
        .select(
          "id, user_id, project_id, is_reporting_manager, status, first_name, last_name"
        )
        .eq("id", managerId)
        .maybeSingle();

    if (selectedManagerError || !manager) {
      return NextResponse.json(
        {
          success: false,
          error: "Reporting Manager not found.",
        },
        { status: 404 }
      );
    }

    if (manager.is_reporting_manager !== true || !manager.user_id) {
      return NextResponse.json(
        {
          success: false,
          error:
            "The selected employee is not an active Reporting Manager account.",
        },
        { status: 400 }
      );
    }

    if (!isOperationalEmployee(manager.status)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Only Active or On Notice Reporting Managers can receive assignments.",
        },
        { status: 400 }
      );
    }

    const managerName =
      `${manager.first_name ?? ""} ${manager.last_name ?? ""}`.trim() ||
      "Your Reporting Manager";

    // Prevent assigning a manager to themselves.
    if (employeeIds.includes(manager.id)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "An employee cannot be their own Reporting Manager.",
        },
        { status: 400 }
      );
    }

    // ==================================================
    // BULK ASSIGNMENT - HR / CEO
    // ==================================================

    if (isBulkRequest) {
      const { data: existingEmployees, error: existingError } =
        await admin
          .from("employees")
          .select(
            "id, user_id, department_id, employee_id, first_name, last_name, designation, status, project_id, reporting_manager_id"
          )
          .in("id", employeeIds);

      if (existingError) {
        console.error(
          "Bulk employee lookup error:",
          existingError
        );

        return NextResponse.json(
          {
            success: false,
            error: "Failed to verify selected employees.",
          },
          { status: 500 }
        );
      }

      if (
        !existingEmployees ||
        existingEmployees.length !== employeeIds.length
      ) {
        return NextResponse.json(
          {
            success: false,
            error:
              "One or more selected employees were not found.",
          },
          { status: 404 }
        );
      }

      // Only projectless employees can be bulk assigned
      // from the HR Assign Reporting Manager list.
      // An existing reporting_manager_id is allowed.
      const employeesWithProjects = existingEmployees.filter(
        (emp) => emp.project_id !== null
      );

      if (employeesWithProjects.length > 0) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Only employees without an assigned project can be assigned from this list.",
            ineligibleEmployeeIds: employeesWithProjects.map(
              (emp) => emp.id
            ),
          },
          { status: 400 }
        );
      }

      const allowedDepartmentIds = auth.allowedDepartmentIds;
      if (
        allowedDepartmentIds !== null &&
        existingEmployees.some(
          (emp) =>
            !emp.department_id ||
            !allowedDepartmentIds.includes(emp.department_id)
        )
      ) {
        return NextResponse.json(
          {
            success: false,
            error:
              "You are not authorized to assign reporting managers for one or more selected departments.",
          },
          { status: 403 }
        );
      }

      const ineligibleEmployees = existingEmployees.filter(
        (emp) => !isOperationalEmployee(emp.status)
      );

      if (ineligibleEmployees.length > 0) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Only Active and On Notice employees can be assigned. Please remove inactive or exited employees from your selection.",
            ineligibleEmployeeIds: ineligibleEmployees.map(
              (emp) => emp.id
            ),
          },
          { status: 400 }
        );
      }

      const circularResponse = await circularReportingGuard(
        admin,
        manager.id,
        employeeIds
      );

      if (circularResponse) {
        return circularResponse;
      }

      // Include employees with no manager or a different manager.
      const newlyAssignedEmployees = existingEmployees.filter(
        (emp) => emp.reporting_manager_id !== manager.id
      );

      const { data: updatedEmployees, error: bulkUpdateError } =
        await admin
          .from("employees")
          .update({ reporting_manager_id: manager.id })
          .in("id", employeeIds)
          .select(
            "id, employee_id, first_name, last_name, reporting_manager_id"
          );

      if (bulkUpdateError) {
        console.error(
          "Bulk Reporting Manager assignment error:",
          bulkUpdateError
        );

        return NextResponse.json(
          {
            success: false,
            error: "Failed to assign Reporting Manager.",
          },
          { status: 500 }
        );
      }

      const notificationSent =
        await notifyReportingManagerTeamChange({
          admin,
          managerUserId: manager.user_id,
          employees: newlyAssignedEmployees,
          action: "assigned",
        });

      await notifyPreviousManagersOfRemoval({
        admin,
        employees: newlyAssignedEmployees,
        action: "reassigned_out",
        excludeManagerId: manager.id,
      });

      await notifyEmployeesOfManagerChange(admin, {
        employees: newlyAssignedEmployees,
        managerName,
        action: "assigned",
      });

      await logAssignmentHistory(
        admin,
        newlyAssignedEmployees.map((emp) => ({
          employee_id: emp.id,
          previous_manager_id: emp.reporting_manager_id ?? null,
          new_manager_id: manager.id,
          action: emp.reporting_manager_id
            ? "reassigned"
            : "assigned",
          changed_by: user.id,
        }))
      );

      const count = updatedEmployees?.length ?? 0;

      return NextResponse.json({
        success: true,
        message: `${count} ${
          count === 1 ? "employee" : "employees"
        } assigned to Reporting Manager successfully.`,
        assignedCount: count,
        employees: updatedEmployees ?? [],
        managerEmployeeId: manager.id,
        notificationSent,
      });
    }

    // ==================================================
    // SINGLE EMPLOYEE ASSIGNMENT
    // ==================================================

    const employeeId = employeeIds[0];

    const { data: employee, error: employeeError } =
      await admin
        .from("employees")
        .select(
          "id, user_id, employee_id, first_name, last_name, designation, status, project_id, reporting_manager_id"
        )
        .eq("id", employeeId)
        .maybeSingle();

    if (employeeError || !employee) {
      return NextResponse.json(
        { success: false, error: "Employee not found." },
        { status: 404 }
      );
    }

    if (!isOperationalEmployee(employee.status)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Only Active and On Notice employees can be assigned.",
        },
        { status: 400 }
      );
    }

    // HR/CEO can assign across projects.
    // Reporting Managers can only add employees from
    // their own project or projectless employees.
    if (!isAdmin) {
      if (
        employee.reporting_manager_id &&
        employee.reporting_manager_id !== manager.id
      ) {
        const { data: pendingRequest } = await admin
          .from("reporting_manager_transfer_requests")
          .select("id")
          .eq("employee_id", employee.id)
          .eq("to_manager_id", manager.id)
          .eq("status", "pending")
          .maybeSingle();

        if (pendingRequest) {
          return NextResponse.json(
            {
              success: false,
              transferRequested: true,
              error:
                "A transfer request for this employee is already waiting for HR/CEO approval.",
            },
            { status: 409 }
          );
        }

        const reason =
          typeof body.reason === "string"
            ? body.reason.trim().slice(0, 500)
            : null;

        const { error: requestError } = await admin
          .from("reporting_manager_transfer_requests")
          .insert({
            employee_id: employee.id,
            from_manager_id: employee.reporting_manager_id,
            to_manager_id: manager.id,
            requested_by: user.id,
            reason,
            status: "pending",
          });

        if (requestError) {
          console.error(
            "Transfer request insert error:",
            requestError
          );

          return NextResponse.json(
            {
              success: false,
              error: "Failed to submit the transfer request.",
            },
            { status: 500 }
          );
        }

        await notifyHrUsers(admin, {
          title: "Transfer Request Pending",
          message: `${managerName} has requested to take ${formatEmployeeSummary(
            employee
          )} into their team. Review it in Assign Reporting Manager > Transfer Requests.`,
          employeeId: employee.id,
        });

        return NextResponse.json(
          {
            success: false,
            transferRequested: true,
            error:
              "This employee is already assigned to another Reporting Manager. A transfer request has been sent to HR/CEO for approval.",
          },
          { status: 409 }
        );
      }

      const isBenchEmployee = employee.project_id === null;

      const isSameProject =
        employee.project_id !== null &&
        employee.project_id === manager.project_id;

      if (!isBenchEmployee && !isSameProject) {
        return NextResponse.json(
          {
            success: false,
            error:
              "You can only add employees from your own project or unassigned bench employees.",
          },
          { status: 403 }
        );
      }
    }

    if (employee.reporting_manager_id === manager.id) {
      return NextResponse.json({
        success: true,
        message:
          "Employee is already assigned to this Reporting Manager.",
        employeeId: employee.id,
        managerEmployeeId: manager.id,
      });
    }

    const circularResponse = await circularReportingGuard(
      admin,
      manager.id,
      [employee.id]
    );

    if (circularResponse) {
      return circularResponse;
    }

    let updateQuery = admin
      .from("employees")
      .update({ reporting_manager_id: manager.id })
      .eq("id", employee.id);

    if (!isAdmin) {
      updateQuery = updateQuery.is("reporting_manager_id", null);
    }

    const { data: updatedEmployee, error: updateError } =
      await updateQuery
        .select(
          "id, employee_id, first_name, last_name, reporting_manager_id"
        )
        .maybeSingle();

    if (updateError) {
      console.error(
        "Reporting Manager assignment error:",
        updateError
      );

      return NextResponse.json(
        {
          success: false,
          error: "Failed to assign Reporting Manager.",
        },
        { status: 500 }
      );
    }

    if (!updatedEmployee) {
      return NextResponse.json(
        {
          success: false,
          error:
            "The employee assignment changed. Refresh and try again.",
        },
        { status: 409 }
      );
    }

    const notificationSent =
      await notifyReportingManagerTeamChange({
        admin,
        managerUserId: manager.user_id,
        employees: [
          {
            id: employee.id,
            employee_id: employee.employee_id,
            first_name: employee.first_name,
            last_name: employee.last_name,
            designation: employee.designation,
          },
        ],
        action: "assigned",
      });

    if (employee.reporting_manager_id) {
      await notifyPreviousManagersOfRemoval({
        admin,
        employees: [employee],
        action: "reassigned_out",
        excludeManagerId: manager.id,
      });
    }

    await notifyEmployeesOfManagerChange(admin, {
      employees: [
        {
          id: employee.id,
          user_id: employee.user_id,
        },
      ],
      managerName,
      action: "assigned",
    });

    await logAssignmentHistory(admin, [
      {
        employee_id: employee.id,
        previous_manager_id:
          employee.reporting_manager_id ?? null,
        new_manager_id: manager.id,
        action: employee.reporting_manager_id
          ? "reassigned"
          : "assigned",
        changed_by: user.id,
      },
    ]);

    return NextResponse.json({
      success: true,
      message: "Reporting Manager assigned successfully.",
      employee: updatedEmployee,
      managerEmployeeId: manager.id,
      notificationSent,
    });
  } catch (error: unknown) {
    console.error(
      "Reporting Manager assignment API error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Unexpected server error.",
      },
      { status: 500 }
    );
  }
}

// ======================================================
// DELETE - Unassign Reporting Manager
// ======================================================

export async function DELETE(request: Request) {
  try {
    const auth = await authenticateAssignmentRequester();

    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user, isAdmin, admin } = auth;

    if (!isAdmin) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Only HR or CEO can unassign Reporting Managers.",
        },
        { status: 403 }
      );
    }

    const body = (await request.json()) as Record<string, unknown>;
    const employeeIds = parseEmployeeIds(body);

    if (employeeIds.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "At least one Employee ID is required.",
        },
        { status: 400 }
      );
    }

    const { data: existingEmployees, error: existingError } =
      await admin
        .from("employees")
        .select(
          "id, user_id, department_id, employee_id, first_name, last_name, designation, status, reporting_manager_id"
        )
        .in("id", employeeIds);

    if (existingError) {
      console.error(
        "Unassign employee lookup error:",
        existingError
      );

      return NextResponse.json(
        {
          success: false,
          error: "Failed to verify selected employees.",
        },
        { status: 500 }
      );
    }

    if (
      !existingEmployees ||
      existingEmployees.length !== employeeIds.length
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "One or more selected employees were not found.",
        },
        { status: 404 }
      );
    }

    const allowedDepartmentIds = auth.allowedDepartmentIds;
    if (
      allowedDepartmentIds !== null &&
      existingEmployees.some(
        (emp) =>
          !emp.department_id ||
          !allowedDepartmentIds.includes(emp.department_id)
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "You are not authorized to unassign reporting managers for one or more selected departments.",
        },
        { status: 403 }
      );
    }

    const ineligibleEmployees = existingEmployees.filter(
      (emp) => !isOperationalEmployee(emp.status)
    );

    if (ineligibleEmployees.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Only Active and On Notice employees can be unassigned. Inactive or exited employees cannot be changed.",
          ineligibleEmployeeIds: ineligibleEmployees.map(
            (emp) => emp.id
          ),
        },
        { status: 400 }
      );
    }

    const { data: updatedEmployees, error: unassignError } =
      await admin
        .from("employees")
        .update({ reporting_manager_id: null })
        .in("id", employeeIds)
        .select(
          "id, employee_id, first_name, last_name, reporting_manager_id"
        );

    if (unassignError) {
      console.error(
        "Reporting Manager unassignment error:",
        unassignError
      );

      return NextResponse.json(
        {
          success: false,
          error: "Failed to unassign Reporting Manager.",
        },
        { status: 500 }
      );
    }

    const notificationsSentCount =
      await notifyPreviousManagersOfRemoval({
        admin,
        employees:
          (existingEmployees ?? []) as EmployeeNotificationTarget[],
        action: "unassigned",
      });

    const previouslyAssigned = existingEmployees.filter((emp) =>
      Boolean(emp.reporting_manager_id)
    );

    await notifyEmployeesOfManagerChange(admin, {
      employees: previouslyAssigned,
      action: "unassigned",
    });

    await logAssignmentHistory(
      admin,
      previouslyAssigned.map((emp) => ({
        employee_id: emp.id,
        previous_manager_id:
          emp.reporting_manager_id ?? null,
        new_manager_id: null,
        action: "unassigned" as const,
        changed_by: user.id,
      }))
    );

    const count = updatedEmployees?.length ?? 0;

    return NextResponse.json({
      success: true,
      message:
        count === 1
          ? "Reporting Manager unassigned successfully."
          : `${count} employees unassigned from Reporting Manager.`,
      unassignedCount: count,
      employees: updatedEmployees ?? [],
      notificationsSentCount,
    });
  } catch (error: unknown) {
    console.error(
      "Reporting Manager unassign API error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Unexpected server error.",
      },
      { status: 500 }
    );
  }
}
