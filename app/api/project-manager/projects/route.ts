import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const token = request.cookies.get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, message: "Unauthorized. Please log in again." }, { status: 401 });
    }

    let body: any;
    try { body = await request.json(); }
    catch { return NextResponse.json({ success: false, message: "Invalid request body." }, { status: 400 }); }

    const {
      name, description, client_country, timezone, calendar_id,
      shift_start_time, shift_end_time, grace_period_minutes,
      half_day_cutoff_minutes, start_date, end_date, priority, status,
      reporting_manager_ids,
    } = body || {};

    if (typeof name !== "string" || !name.trim()) {
      return NextResponse.json({ success: false, message: "Project name is required." }, { status: 400 });
    }
    if (typeof client_country !== "string" || !client_country.trim()) {
      return NextResponse.json({ success: false, message: "Please select a client country." }, { status: 400 });
    }
    if (typeof timezone !== "string" || !timezone.trim()) {
      return NextResponse.json({ success: false, message: "Please select a timezone." }, { status: 400 });
    }

    const validDate = (v: any) => v === undefined || v === null || v === "" ||
      (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)));
    if (!validDate(start_date) || !validDate(end_date)) {
      return NextResponse.json({ success: false, message: "Invalid project date." }, { status: 400 });
    }
    if (start_date && end_date && start_date > end_date) {
      return NextResponse.json({ success: false, message: "End date cannot be before start date." }, { status: 400 });
    }
    if (calendar_id != null && calendar_id !== "" &&
        (typeof calendar_id !== "string" || !/^[0-9a-f-]{36}$/i.test(calendar_id))) {
      return NextResponse.json({ success: false, message: "Invalid calendar." }, { status: 400 });
    }

    const rawManagerIds: unknown[] = Array.isArray(reporting_manager_ids)
      ? reporting_manager_ids : [];
    const managerIds = [...new Set(rawManagerIds.filter(
      (value): value is string => typeof value === "string" && value.trim().length > 0
    ).map((value) => value.trim()))];
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (Array.isArray(reporting_manager_ids) &&
        (managerIds.length !== rawManagerIds.length || managerIds.some((id) => !uuid.test(id)))) {
      return NextResponse.json({ success: false, message: "Select valid Reporting Managers." }, { status: 400 });
    }

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const employee = await client.query(
        `SELECT id, is_manager FROM employees WHERE user_id = $1 LIMIT 1`,
        [actorId]
      );
      if (!employee.rows[0] || employee.rows[0].is_manager !== true) {
        return { status: 403, body: { success: false, message: "Project Manager access required." } };
      }

      if (managerIds.length) {
        const managers = await client.query(
          `SELECT id FROM employees
           WHERE id = ANY($1::uuid[]) AND is_reporting_manager = true
             AND lower(coalesce(status, '')) NOT IN ('terminated','inactive','laid_off','resigned')
             AND NOT (
               lower(coalesce(status, '')) = 'on_notice'
               AND coalesce(planned_last_working_date, exit_date) < (now() AT TIME ZONE 'Asia/Kolkata')::date
             )`,
          [managerIds]
        );
        if (managers.rows.length !== managerIds.length) {
          return { status: 400, body: { success: false, message: "One or more selected Reporting Managers are invalid or inactive." } };
        }
      }

      const inserted = await client.query(
        `INSERT INTO projects (
           name, description, client_country, timezone, calendar_id,
           shift_start_time, shift_end_time, grace_period_minutes,
           half_day_cutoff_minutes, created_by_employee_id,
           start_date, end_date, priority, status
         ) VALUES (
           $1,$2,$3,$4,$5,
           coalesce($6::time, '09:00:00'::time),
           coalesce($7::time, '18:00:00'::time),
           $8,$9,$10,$11,$12,$13,$14
         )
         RETURNING *`,
        [
          name.trim(),
          typeof description === "string" && description.trim() ? description.trim() : null,
          client_country.trim(),
          timezone.trim(),
          calendar_id || null,
          typeof shift_start_time === "string" && shift_start_time.trim() ? shift_start_time.trim() : null,
          typeof shift_end_time === "string" && shift_end_time.trim() ? shift_end_time.trim() : null,
          Number.isFinite(grace_period_minutes) ? grace_period_minutes : 30,
          Number.isFinite(half_day_cutoff_minutes) ? half_day_cutoff_minutes : 150,
          employee.rows[0]?.id ?? null,
          start_date || null,
          end_date || null,
          typeof priority === "string" && priority.trim() ? priority.trim() : "Medium",
          typeof status === "string" && status.trim() ? status.trim() : "Planning",
        ]
      );

      for (const managerId of managerIds) {
        await client.query(
          `INSERT INTO project_reporting_managers
             (project_id, reporting_manager_employee_id, is_active)
           VALUES ($1, $2, true)
           ON CONFLICT (project_id, reporting_manager_employee_id)
           DO UPDATE SET is_active = true`,
          [inserted.rows[0].id, managerId]
        );
      }

      return { status: 201, body: { success: true, message: "Project created successfully.", project: inserted.rows[0] } };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Project creation API:", error);
    return NextResponse.json({ success: false, message: "Unable to create project." }, { status: 500 });
  }
}
