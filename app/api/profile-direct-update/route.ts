
import { NextRequest, NextResponse } from "next/server";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// ======================================================
// ALLOWED DIRECT UPDATE FIELDS
// ======================================================

const DIRECT_UPDATE_FIELDS = [
  // Personal details
  "first_name",
  "last_name",
  "phone",
  "date_of_birth",
  "gender",
  "blood_group",
  "marital_status",

  // Permanent address
  "permanent_address",
  "permanent_city",
  "permanent_state",
  "permanent_pincode",

  // Communication address
  "communication_address",
  "communication_city",
  "communication_state",
  "communication_pincode",

  // Emergency contact 1
  "emergency_contact_name",
  "emergency_contact_phone",
  "emergency_contact_relation",

  // Emergency contact 2
  "emergency_contact_2_name",
  "emergency_contact_2_phone",
  "emergency_contact_2_relation",

  // Emergency contact 3
  "emergency_contact_3_name",
  "emergency_contact_3_phone",
  "emergency_contact_3_relation",
] as const;

// ======================================================
// RESPONSE HELPER
// ======================================================

function jsonResponse(
  body: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(body, { status });
}

// ======================================================
// PATCH PROFILE DIRECT UPDATE
// ======================================================

export async function PATCH(request: NextRequest) {
  try {
    // --------------------------------------------------
    // AUTHENTICATE USER
    // --------------------------------------------------

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return jsonResponse(
        {
          success: false,
          error: "Unauthorized. Please log in again.",
        },
        401
      );
    }

    // --------------------------------------------------
    // READ REQUEST BODY
    // --------------------------------------------------

    let body: {
      employeeId?: string;
      changes?: Record<string, unknown>;
    };

    try {
      body = await request.json();
    } catch {
      return jsonResponse(
        {
          success: false,
          error: "Invalid JSON request body.",
        },
        400
      );
    }

    const { employeeId, changes } = body;

    if (
      !employeeId ||
      typeof employeeId !== "string" ||
      !changes ||
      typeof changes !== "object" ||
      Array.isArray(changes)
    ) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid employeeId or changes.",
        },
        400
      );
    }

    if (Object.keys(changes).length === 0) {
      return jsonResponse(
        {
          success: false,
          error: "No profile changes were provided.",
        },
        400
      );
    }

    // --------------------------------------------------
    // VERIFY EMPLOYEE OWNERSHIP
    // --------------------------------------------------

    const admin = await createAdminClient();

    const {
      data: employee,
      error: employeeError,
    } = await admin
      .from("employees")
      .select(
        "id, user_id, first_name, last_name"
      )
      .eq("id", employeeId)
      .maybeSingle();

    if (employeeError) {
      console.error(
        "PROFILE EMPLOYEE LOOKUP ERROR:",
        employeeError
      );

      throw new Error(
        "Unable to verify employee account."
      );
    }

    if (!employee) {
      return jsonResponse(
        {
          success: false,
          error: "Employee not found.",
        },
        404
      );
    }

    if (
      String(employee.user_id) !== String(user.id)
    ) {
      return jsonResponse(
        {
          success: false,
          error:
            "You are not authorized to update this employee profile.",
        },
        403
      );
    }

    // --------------------------------------------------
    // VALIDATE FIELD NAMES
    // --------------------------------------------------

    const submittedFields = Object.keys(changes);

    const invalidFields = submittedFields.filter(
      (field) =>
        !DIRECT_UPDATE_FIELDS.includes(
          field as (typeof DIRECT_UPDATE_FIELDS)[number]
        )
    );

    if (invalidFields.length > 0) {
      return jsonResponse(
        {
          success: false,
          error: `These fields cannot be updated: ${invalidFields.join(", ")}`,
        },
        400
      );
    }

    // --------------------------------------------------
    // CLEAN AND VALIDATE VALUES
    // --------------------------------------------------

    const cleanedChanges: Record<string, string | null> = {};

    for (const field of submittedFields) {
      const value = changes[field];

      if (
        value !== null &&
        typeof value !== "string"
      ) {
        return jsonResponse(
          {
            success: false,
            error: `${field.replaceAll("_", " ")} must be text.`,
          },
          400
        );
      }

      cleanedChanges[field] =
        typeof value === "string"
          ? value.trim()
          : null;
    }

    // --------------------------------------------------
    // VALIDATE DATE OF BIRTH
    // --------------------------------------------------

    if (
      Object.prototype.hasOwnProperty.call(
        cleanedChanges,
        "date_of_birth"
      )
    ) {
      const dateOfBirth =
        cleanedChanges.date_of_birth;

      if (dateOfBirth) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
          return jsonResponse(
            {
              success: false,
              error: "Date of birth must use YYYY-MM-DD format.",
            },
            400
          );
        }

        const parsedDate = new Date(
          `${dateOfBirth}T00:00:00.000Z`
        );

        if (
          Number.isNaN(parsedDate.getTime()) ||
          parsedDate.toISOString().slice(0, 10) !==
            dateOfBirth
        ) {
          return jsonResponse(
            {
              success: false,
              error: "Please provide a valid date of birth.",
            },
            400
          );
        }
      }
    }

    // --------------------------------------------------
    // VALIDATE PINCODES
    // --------------------------------------------------

    const pincodeFields = [
      "permanent_pincode",
      "communication_pincode",
    ];

    for (const field of pincodeFields) {
      if (
        Object.prototype.hasOwnProperty.call(
          cleanedChanges,
          field
        )
      ) {
        const pincode = cleanedChanges[field];

        if (
          pincode &&
          !/^\d{6}$/.test(pincode)
        ) {
          return jsonResponse(
            {
              success: false,
              error: `${field.replaceAll("_", " ")} must contain exactly 6 digits.`,
            },
            400
          );
        }
      }
    }

    // --------------------------------------------------
    // UPDATE EMPLOYEE TABLE
    // --------------------------------------------------

    const {
      data: updatedEmployee,
      error: updateError,
    } = await admin
      .from("employees")
      .update(cleanedChanges)
      .eq("id", employeeId)
      .eq("user_id", user.id)
      .select(`
        id,
        first_name,
        last_name,
        phone,
        date_of_birth,
        gender,
        blood_group,
        marital_status,
        permanent_address,
        permanent_city,
        permanent_state,
        permanent_pincode,
        communication_address,
        communication_city,
        communication_state,
        communication_pincode,
        emergency_contact_name,
        emergency_contact_phone,
        emergency_contact_relation,
        emergency_contact_2_name,
        emergency_contact_2_phone,
        emergency_contact_2_relation,
        emergency_contact_3_name,
        emergency_contact_3_phone,
        emergency_contact_3_relation
      `)
      .maybeSingle();

    if (updateError) {
      console.error(
        "PROFILE DIRECT UPDATE ERROR:",
        updateError
      );

      throw new Error(updateError.message);
    }

    if (!updatedEmployee) {
      throw new Error(
        "Employee profile update returned no record."
      );
    }

    // --------------------------------------------------
    // PREPARE UPDATED SECTION LABELS
    // --------------------------------------------------

    const personalFields = [
      "first_name",
      "last_name",
      "phone",
      "date_of_birth",
      "gender",
      "blood_group",
      "marital_status",
    ];

    const addressFields = [
      "permanent_address",
      "permanent_city",
      "permanent_state",
      "permanent_pincode",
      "communication_address",
      "communication_city",
      "communication_state",
      "communication_pincode",
      "emergency_contact_name",
      "emergency_contact_phone",
      "emergency_contact_relation",
      "emergency_contact_2_name",
      "emergency_contact_2_phone",
      "emergency_contact_2_relation",
      "emergency_contact_3_name",
      "emergency_contact_3_phone",
      "emergency_contact_3_relation",
    ];

    const updatedSections: string[] = [];

    if (
      personalFields.some((field) =>
        Object.prototype.hasOwnProperty.call(
          cleanedChanges,
          field
        )
      )
    ) {
      updatedSections.push("Personal Details");
    }

    if (
      addressFields.some((field) =>
        Object.prototype.hasOwnProperty.call(
          cleanedChanges,
          field
        )
      )
    ) {
      updatedSections.push(
        "Address and Emergency Details"
      );
    }

    // --------------------------------------------------
    // SEND HR NOTIFICATIONS
    // --------------------------------------------------

    try {
      const {
        data: hrProfiles,
        error: hrError,
      } = await admin
        .from("profiles")
        .select("id")
        .eq("role", "hr");

      if (hrError) {
        throw hrError;
      }

      if (hrProfiles && hrProfiles.length > 0) {
        const employeeName = [
          updatedEmployee.first_name,
          updatedEmployee.last_name,
        ]
          .filter(Boolean)
          .join(" ") || "An employee";

        const notificationMessage =
          `${employeeName} updated ${updatedSections.join(" and ")}. ` +
          "The changes were saved directly to the employee profile. No HR approval is required.";

        const notificationRows = hrProfiles.map(
          (hrProfile) => ({
            recipient_user_id: hrProfile.id,
            employee_id: employeeId,
            title: "Employee Profile Details Updated",
            message: notificationMessage,
            type: "profile_request",
            is_read: false,
          })
        );

        const {
          error: notificationError,
        } = await admin
          .from("notifications")
          .insert(notificationRows);

        if (notificationError) {
          throw notificationError;
        }
      } else {
        console.warn(
          "No HR profiles found. HR notification was not created."
        );
      }
    } catch (notificationError: unknown) {
      // Notification failure must not undo the profile update.
      console.error(
        "HR PROFILE NOTIFICATION ERROR:",
        notificationError
      );
    }

    // --------------------------------------------------
    // SUCCESS RESPONSE
    // --------------------------------------------------

    return jsonResponse(
      {
        success: true,
        message:
          "Profile details updated successfully.",
        updated: updatedEmployee,
        updatedFields: submittedFields,
        updatedSections,
      },
      200
    );
  } catch (error: unknown) {
    console.error(
      "PROFILE DIRECT UPDATE API ERROR:",
      error
    );

    return jsonResponse(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to update profile details.",
      },
      500
    );
  }
}
