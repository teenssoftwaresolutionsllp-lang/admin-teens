// Save as: src/lib/reporting-manager-utils.ts
import { NextResponse } from "next/server";
import type { createAdminClient } from "@/lib/supabase-server";

type AdminClient = Awaited<ReturnType<typeof createAdminClient>>;

export function isOperationalEmployee(
  status: string | null | undefined
): boolean {
  const normalizedStatus = String(status || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

  return ["active", "on_notice"].includes(normalizedStatus);
}

/* ------------------------------------------------------------------ */
/* Circular reporting protection                                       */
/* ------------------------------------------------------------------ */

/**
 * Walks UP the chain starting at the new manager. If we meet any employee that
 * is about to be assigned under that manager, the assignment would create a loop
 * (e.g. A -> B -> A). Walks level by level so it is not affected by row limits.
 */
export async function findCircularReporting(
  admin: AdminClient,
  managerId: string,
  employeeIds: string[]
): Promise<boolean> {
  const targets = new Set(employeeIds);
  const seen = new Set<string>();
  let current: string | null = managerId;

  for (let depth = 0; current && depth < 100; depth++) {
    if (targets.has(current)) return true;
    if (seen.has(current)) return false; // pre-existing loop that does not involve the targets
    seen.add(current);

    const {
      data,
      error,
    }: {
      data: { reporting_manager_id: string | null } | null;
      error: { message: string } | null;
    } = await admin
      .from("employees")
      .select("reporting_manager_id")
      .eq("id", current)
      .maybeSingle();

    if (error) {
      throw new Error("Unable to verify the reporting chain.");
    }

    current = data?.reporting_manager_id ?? null;
  }

  return false;
}

/** Returns a 400/500 response if the assignment is unsafe, otherwise null. */
export async function circularReportingGuard(
  admin: AdminClient,
  managerId: string,
  employeeIds: string[]
): Promise<NextResponse | null> {
  try {
    if (await findCircularReporting(admin, managerId, employeeIds)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "This assignment would create a circular reporting chain (a manager would end up reporting to their own team member).",
        },
        { status: 400 }
      );
    }
    return null;
  } catch (error) {
    console.error("Circular reporting check failed:", error);
    return NextResponse.json(
      { success: false, error: "Failed to verify the reporting chain." },
      { status: 500 }
    );
  }
}

/* ------------------------------------------------------------------ */
/* Assignment history (best effort: never blocks the main action)      */
/* ------------------------------------------------------------------ */

export type AssignmentHistoryRow = {
  employee_id: string;
  previous_manager_id: string | null;
  new_manager_id: string | null;
  action: "assigned" | "reassigned" | "unassigned" | "transfer_approved";
  changed_by: string | null;
  note?: string | null;
};

export async function logAssignmentHistory(
  admin: AdminClient,
  rows: AssignmentHistoryRow[]
): Promise<void> {
  if (rows.length === 0) return;

  try {
    const { error } = await admin
      .from("reporting_manager_history")
      .insert(rows);

    if (error) {
      console.error("Reporting Manager history insert failed:", error.message);
    }
  } catch (error) {
    console.error("Reporting Manager history insert failed:", error);
  }
}

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

export type NotificationRow = {
  recipient_user_id: string | null | undefined;
  employee_id?: string | null;
  title: string;
  message: string;
  type: "manager_assignment" | "manager_unassignment";
};

export async function insertNotifications(
  admin: AdminClient,
  rows: NotificationRow[]
): Promise<boolean> {
  const valid = rows
    .filter((row) => Boolean(row.recipient_user_id))
    .map((row) => ({
      recipient_user_id: row.recipient_user_id as string,
      employee_id: row.employee_id ?? null,
      title: row.title,
      message: row.message,
      type: row.type,
      is_read: false,
    }));

  if (valid.length === 0) return false;

  try {
    const { error } = await admin.from("notifications").insert(valid);
    if (error) {
      console.error("Notification insert failed:", error.message);
      return false;
    }
    return true;
  } catch (error) {
    console.error("Notification insert failed:", error);
    return false;
  }
}

/** Tells each employee who their new reporting manager is (or that it was removed). */
export async function notifyEmployeesOfManagerChange(
  admin: AdminClient,
  params: {
    employees: { id: string; user_id?: string | null }[];
    managerName?: string;
    action: "assigned" | "unassigned";
  }
): Promise<boolean> {
  const { employees, managerName, action } = params;

  const isAssigned = action === "assigned";

  return insertNotifications(
    admin,
    employees.map((emp) => ({
      recipient_user_id: emp.user_id,
      employee_id: emp.id,
      title: isAssigned
        ? "Reporting Manager Updated"
        : "Reporting Manager Removed",
      message: isAssigned
        ? `${managerName || "A new manager"} is now your Reporting Manager.`
        : "Your Reporting Manager assignment has been removed. HR will assign a new manager.",
      type: isAssigned ? "manager_assignment" : "manager_unassignment",
    }))
  );
}

/** Notifies every HR / CEO user (used for transfer requests). */
export async function notifyHrUsers(
  admin: AdminClient,
  params: { title: string; message: string; employeeId?: string | null }
): Promise<void> {
  try {
    const { data: hrProfiles, error } = await admin
      .from("profiles")
      .select("id")
      .in("role", ["hr", "ceo", "HR", "CEO"]);

    if (error || !hrProfiles) {
      if (error) console.error("HR lookup failed:", error.message);
      return;
    }

    await insertNotifications(
      admin,
      hrProfiles.map((profile) => ({
        recipient_user_id: profile.id as string,
        employee_id: params.employeeId ?? null,
        title: params.title,
        message: params.message,
        type: "manager_assignment" as const,
      }))
    );
  } catch (error) {
    console.error("HR notification failed:", error);
  }
}