import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import { getMonthlyCtc } from "@/lib/payroll/master-payroll-engine";

async function verifyAccess() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Unauthorized", status: 401 };
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  const role = String(profile?.role ?? "").toLowerCase();

  if (error || !["hr", "ceo"].includes(role)) {
    return { error: "Only HR and CEO can access promotions.", status: 403 };
  }

  return { user, role };
}

// GET: HR and CEO can view promotion history and requests.
export async function GET() {
  try {
    const auth = await verifyAccess();

    if ("error" in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const admin = await createAdminClient();

    const { data, error } = await admin
      .from("employee_promotions")
      .select(`
        *,
        employee:employees(
          id,
          employee_id,
          first_name,
          last_name,
          email,
          designation,
          salary,
          status
        ),
        designation:designations(
          id,
          name
        )
      `)
      .order("created_at", { ascending: false });

    if (error) throw error;

    return NextResponse.json({
      success: true,
      promotions: data ?? [],
    });
  } catch (error) {
    console.error("Promotion GET error:", error);

    return NextResponse.json(
      { error: "Failed to load promotion requests." },
      { status: 500 }
    );
  }
}

// POST: HR creates a promotion request.
export async function POST(request: Request) {
  try {
    const auth = await verifyAccess();

    if ("error" in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    if (auth.role !== "hr") {
      return NextResponse.json(
        { error: "Only HR can create promotion requests." },
        { status: 403 }
      );
    }

    const body = await request.json();

    const employeeId = String(body.employee_id ?? "").trim();
    const designationName = String(body.new_designation_name ?? "").trim();
    const effectiveDate = String(body.effective_date ?? "").trim();

    const allowedHrRoles = [
      "payroll",
      "onboarding",
      "recruitment",
      "attendance",
    ] as const;

    const isHrDesignation = designationName.toLowerCase() === "hr";

    const requestedHrRoles: unknown = body.hr_roles ?? [];

    if (!Array.isArray(requestedHrRoles)) {
      return NextResponse.json(
        { error: "HR roles must be provided as an array." },
        { status: 400 }
      );
    }

    const hrRoles = isHrDesignation
      ? [...new Set(requestedHrRoles)]
      : [];

    if (
      hrRoles.some(
        (role) =>
          typeof role !== "string" ||
          !allowedHrRoles.includes(role as (typeof allowedHrRoles)[number])
      )
    ) {
      return NextResponse.json(
        { error: "One or more selected HR roles are invalid." },
        { status: 400 }
      );
    }

    if (isHrDesignation && hrRoles.length === 0) {
      return NextResponse.json(
        { error: "Select at least one HR role for an HR designation." },
        { status: 400 }
      );
    }

    if (!employeeId || !designationName || !effectiveDate) {
      return NextResponse.json(
        {
          error: "Employee, new designation, and effective date are required.",
        },
        { status: 400 }
      );
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
      return NextResponse.json(
        { error: "Invalid effective date." },
        { status: 400 }
      );
    }

    const parsedDate = new Date(`${effectiveDate}T00:00:00.000Z`);

    if (
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== effectiveDate
    ) {
      return NextResponse.json(
        { error: "Invalid effective date." },
        { status: 400 }
      );
    }

    let newAnnualCtc: number | null = null;

    if (
      body.new_annual_ctc !== undefined &&
      body.new_annual_ctc !== null &&
      body.new_annual_ctc !== ""
    ) {
      newAnnualCtc = Number(body.new_annual_ctc);

      if (!Number.isFinite(newAnnualCtc) || newAnnualCtc <= 0) {
        return NextResponse.json(
          { error: "New annual CTC must be greater than zero." },
          { status: 400 }
        );
      }
    }

    const admin = await createAdminClient();

    // Always fetch the latest employee record from the database.
    const { data: employee, error: employeeError } = await admin
      .from("employees")
      .select("id, employee_id, first_name, last_name, designation, salary, status")
      .eq("id", employeeId)
      .maybeSingle();

    if (employeeError) throw employeeError;

    if (!employee) {
      return NextResponse.json(
        { error: "Employee not found." },
        { status: 404 }
      );
    }

    if (String(employee.status ?? "").toLowerCase() !== "active") {
      return NextResponse.json(
        { error: "Only active employees can receive promotion requests." },
        { status: 400 }
      );
    }

    const { data: allDesignations, error: designationsError } = await admin
      .from("designations")
      .select("id, name, is_active");

    if (designationsError) throw designationsError;

    const matchingDesignation = (allDesignations ?? []).find(
      (item) =>
        item.name.trim().toLowerCase() === designationName.toLowerCase()
    );

    if (matchingDesignation && !matchingDesignation.is_active) {
      return NextResponse.json(
        {
          error:
            "This designation exists but is inactive. Please activate it first.",
        },
        { status: 400 }
      );
    }

    let designation = matchingDesignation;

    if (!designation) {
      const { data: createdDesignation, error: createDesignationError } =
        await admin
          .from("designations")
          .insert({
            name: designationName,
            is_active: true,
            sort_order: 0,
          })
          .select("id, name, is_active")
          .single();

      if (createDesignationError?.code === "23505") {
        const { data: refreshedDesignations, error: refreshError } = await admin
          .from("designations")
          .select("id, name, is_active");

        if (refreshError) throw refreshError;

        designation = (refreshedDesignations ?? []).find(
          (item) =>
            item.name.trim().toLowerCase() === designationName.toLowerCase() &&
            item.is_active
        );

        if (!designation) throw createDesignationError;
      } else if (createDesignationError) {
        throw createDesignationError;
      } else {
        designation = createdDesignation;
      }
    }

    if (!designation) {
      return NextResponse.json(
        { error: "Unable to resolve the selected designation." },
        { status: 400 }
      );
    }

    if (
      String(employee.designation ?? "").trim().toLowerCase() ===
      designation.name.trim().toLowerCase()
    ) {
      return NextResponse.json(
        { error: "Employee already has this designation." },
        { status: 400 }
      );
    }

    // Protect against an existing pending or approved request.
    const { data: existing, error: existingError } = await admin
      .from("employee_promotions")
      .select("id")
      .eq("employee_id", employeeId)
      .eq("effective_date", effectiveDate)
      .in("status", ["pending", "approved"])
      .limit(1);

    if (existingError) throw existingError;

    if (existing && existing.length > 0) {
      return NextResponse.json(
        {
          error:
            "A pending or approved promotion already exists for this employee and effective date.",
        },
        { status: 409 }
      );
    }

    const oldMonthlyCtc = getMonthlyCtc(employee.salary);

    const { data: promotion, error: insertError } = await admin
      .from("employee_promotions")
      .insert({
        employee_id: employeeId,
        old_designation: employee.designation ?? null,
        new_designation_id: designation.id,
        new_designation_name: designation.name,
        old_monthly_ctc: oldMonthlyCtc,
        new_annual_ctc: newAnnualCtc,
        effective_date: effectiveDate,
        hr_roles: hrRoles,
        status: "pending",
        created_by: auth.user.id,
      })
      .select("*")
      .single();

    if (insertError) {
      if (insertError.code === "23505") {
        return NextResponse.json(
          { error: "A promotion already exists for this employee and date." },
          { status: 409 }
        );
      }

      throw insertError;
    }

    // Notify all CEO users about the new promotion request.
    // Notification failures must never undo a successful promotion.
    const { data: ceoRecipients, error: ceoRecipientsError } =
      await admin
        .from("profiles")
        .select("id")
        .eq("role", "ceo");

    if (ceoRecipientsError) {
      console.error(
        "[Promotion] Failed to fetch CEO notification recipients:",
        ceoRecipientsError.message
      );
    } else if (ceoRecipients && ceoRecipients.length > 0) {
      const employeeName =
        `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim() ||
        employee.employee_id;

      const notificationRows = ceoRecipients.map((recipient) => ({
        employee_id: employee.id,
        recipient_user_id: recipient.id,
        title: "Promotion Approval Required",
        message: `${employeeName} (${employee.employee_id}) has a promotion request from ${employee.designation ?? "—"} to ${designation.name}, effective ${effectiveDate}. Please review and approve or reject it.`,
        type: "promotion",
        is_read: false,
      }));

      const { error: notificationError } = await admin
        .from("notifications")
        .insert(notificationRows);

      if (notificationError) {
        console.error("[Promotion] CEO notification insert failed:",notificationError.message);
      }
    }

    return NextResponse.json(
      {
        success: true,
        message: "Promotion request created successfully.",
        promotion,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Promotion POST error:", error);

    return NextResponse.json(
      { error: "Failed to create promotion request." },
      { status: 500 }
    );
  }
}
