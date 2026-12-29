import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const FIELD_ALIASES: Record<string, string> = {
  communication_address: "temporary_address",
  communication_city: "temporary_city",
  communication_state: "temporary_state",
  communication_pincode: "temporary_pincode",
  emergency_contact_2_name: "emergency_contact_name_2",
  emergency_contact_2_phone: "emergency_contact_phone_2",
  emergency_contact_2_relation: "emergency_contact_relation_2",
  emergency_contact_3_name: "emergency_contact_name_3",
  emergency_contact_3_phone: "emergency_contact_phone_3",
  emergency_contact_3_relation: "emergency_contact_relation_3",
};

const ALLOWED_FIELDS = new Set([
  "first_name", "last_name", "phone", "date_of_birth", "gender",
  "blood_group", "marital_status",
  "permanent_address", "permanent_city", "permanent_state", "permanent_pincode",
  "communication_address", "communication_city", "communication_state", "communication_pincode",
  "emergency_contact_name", "emergency_contact_phone", "emergency_contact_relation",
  "emergency_contact_2_name", "emergency_contact_2_phone", "emergency_contact_2_relation",
  "emergency_contact_3_name", "emergency_contact_3_phone", "emergency_contact_3_relation",
]);

const PERSONAL_FIELDS = new Set([
  "first_name", "last_name", "phone", "date_of_birth", "gender", "blood_group", "marital_status",
]);

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status });
}

export async function PATCH(request: NextRequest) {
  try {
    const token = request.cookies.get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return reply({ success: false, error: "Unauthorized. Please log in again." }, 401);
    }

    let body: { employeeId?: unknown; changes?: unknown };
    try {
      body = await request.json();
    } catch {
      return reply({ success: false, error: "Invalid JSON request body." }, 400);
    }

    const employeeId = typeof body.employeeId === "string" ? body.employeeId.trim() : "";
    const changes = body.changes;

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(employeeId) ||
      !changes || typeof changes !== "object" || Array.isArray(changes)
    ) {
      return reply({ success: false, error: "Invalid employeeId or changes." }, 400);
    }

    const submittedFields = Object.keys(changes);
    if (!submittedFields.length) {
      return reply({ success: false, error: "No profile changes were provided." }, 400);
    }

    const invalidFields = submittedFields.filter((field) => !ALLOWED_FIELDS.has(field));
    if (invalidFields.length) {
      return reply({
        success: false,
        error: `These fields cannot be updated: ${invalidFields.join(", ")}`,
      }, 400);
    }

    const cleaned: Record<string, string | null> = {};
    for (const field of submittedFields) {
      const value = (changes as Record<string, unknown>)[field];
      if (value !== null && typeof value !== "string") {
        return reply({ success: false, error: `${field.replaceAll("_", " ")} must be text.` }, 400);
      }
      cleaned[field] = typeof value === "string" ? value.trim() : null;
    }

    for (const field of ["first_name", "last_name"]) {
      if (Object.prototype.hasOwnProperty.call(cleaned, field) && !cleaned[field]) {
        return reply({ success: false, error: `${field.replaceAll("_", " ")} cannot be empty.` }, 400);
      }
    }

    if (Object.prototype.hasOwnProperty.call(cleaned, "date_of_birth") && cleaned.date_of_birth) {
      const dob = cleaned.date_of_birth;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
        return reply({ success: false, error: "Date of birth must use YYYY-MM-DD format." }, 400);
      }
      const parsed = new Date(`${dob}T00:00:00.000Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dob) {
        return reply({ success: false, error: "Please provide a valid date of birth." }, 400);
      }
    }

    for (const field of ["permanent_pincode", "communication_pincode"]) {
      if (Object.prototype.hasOwnProperty.call(cleaned, field) &&
          cleaned[field] && !/^\d{6}$/.test(cleaned[field]!)) {
        return reply({
          success: false,
          error: `${field.replaceAll("_", " ")} must contain exactly 6 digits.`,
        }, 400);
      }
    }

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const employeeResult = await client.query(
        `SELECT id, user_id FROM public.employees WHERE id = $1 FOR UPDATE`,
        [employeeId]
      );
      const employee = employeeResult.rows[0];

      if (!employee) {
        return { status: 404, body: { success: false, error: "Employee not found." } };
      }
      if (String(employee.user_id) !== String(actorId)) {
        return {
          status: 403,
          body: { success: false, error: "You are not authorized to update this employee profile." },
        };
      }

      const values: unknown[] = [];
      const assignments = submittedFields.map((field) => {
        values.push(cleaned[field]);
        const column = FIELD_ALIASES[field] ?? field;
        return `"${column}" = $${values.length}`;
      });

      values.push(employeeId, actorId);
      const updatedResult = await client.query(
        `UPDATE public.employees
            SET ${assignments.join(", ")}
          WHERE id = $${values.length - 1} AND user_id = $${values.length}
          RETURNING
            id, first_name, last_name, phone, date_of_birth, gender, blood_group,
            marital_status, permanent_address, permanent_city, permanent_state,
            permanent_pincode, temporary_address, temporary_city, temporary_state,
            temporary_pincode, emergency_contact_name, emergency_contact_phone,
            emergency_contact_relation, emergency_contact_name_2,
            emergency_contact_phone_2, emergency_contact_relation_2,
            emergency_contact_name_3, emergency_contact_phone_3,
            emergency_contact_relation_3`,
        values
      );

      const updated = updatedResult.rows[0];
      if (!updated) {
        return { status: 404, body: { success: false, error: "Employee profile was not updated." } };
      }

      const updatedSections: string[] = [];
      if (submittedFields.some((field) => PERSONAL_FIELDS.has(field))) {
        updatedSections.push("Personal Details");
      }
      if (submittedFields.some((field) => !PERSONAL_FIELDS.has(field))) {
        updatedSections.push("Address and Emergency Details");
      }

      return {
        status: 200,
        body: {
          success: true,
          message: "Profile details updated successfully.",
          updated,
          updatedFields: submittedFields,
          updatedSections,
        },
      };
    });

    return reply(result.body, result.status);
  } catch (error) {
    console.error("PROFILE DIRECT UPDATE API ERROR:", error);
    return reply({
      success: false,
      error: error instanceof Error ? error.message : "Unable to update profile details.",
    }, 500);
  }
}
