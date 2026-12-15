
import { NextResponse } from "next/server";
import { DataStore } from "@/lib/data-store";
import {
  createClient,
  createAdminClient,
} from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

// ======================================================
// CONSTANTS
// ======================================================

const SENSITIVE_DOCUMENT_TYPES = [
  "aadhar card",
  "aadhaar card",
  "pan card",
  "passport",
  "bank passbook",
];

const SENSITIVE_PROFILE_FIELDS = [
  "bank_name",
  "bank_account_number",
  "ifsc_code",
  "aadhar_number",
  "aadhaar_number",
  "pan_number",
  "passport_number",
];

const CERTIFICATION_DOCUMENT_TYPE =
  "professional certification";

const CERTIFICATION_TEXT_FIELDS = [
  "professional_certification_name",
  "professional_certification_organization",
  "professional_certification_credential_id",
];

const CERTIFICATION_DATE_FIELDS = [
  "professional_certification_issue_date",
  "professional_certification_expiry_date",
];

// Education fields stored inside educational_details JSONB.
const EDUCATION_FIELDS: string[] = [
  "education_10th_institution",
  "education_10th_board",
  "education_10th_year",
  "education_10th_result_type",
  "education_10th_result",

  "education_12th_institution",
  "education_12th_board",
  "education_12th_year",
  "education_12th_result_type",
  "education_12th_result",

  "education_graduation_institution",
  "education_graduation_board",
  "education_graduation_year",
  "education_graduation_result_type",
  "education_graduation_result",

  "education_post_graduation_institution",
  "education_post_graduation_board",
  "education_post_graduation_year",
  "education_post_graduation_result_type",
  "education_post_graduation_result",

  "education_diploma_institution",
  "education_diploma_board",
  "education_diploma_year",
  "education_diploma_result_type",
  "education_diploma_result",
];

// Personal, address and emergency fields.
// These do not require HR approval.
const PERSONAL_DIRECT_FIELDS = [
  "first_name",
  "last_name",
  "phone",
  "date_of_birth",
  "gender",
  "blood_group",
  "marital_status",
];

const ADDRESS_DIRECT_FIELDS = [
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

// All direct-update fields.
// These do not require HR approval.
const DIRECT_UPDATE_FIELDS = [
  ...PERSONAL_DIRECT_FIELDS,
  ...ADDRESS_DIRECT_FIELDS,
  ...CERTIFICATION_TEXT_FIELDS,
  ...CERTIFICATION_DATE_FIELDS,
  "technical_skills",
  "educational_details",
];

const DB_FIELD_ALIASES: Record<string, string> = {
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

// ======================================================
// DATE VALIDATION
// ======================================================

function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

// ======================================================
// GET PROFILE CHANGE REQUESTS
// HR AND CEO ONLY
// ======================================================

export async function GET() {
  try {
    const supabase = await createClient();

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 },
      );
    }

    const {
      data: profile,
      error: profileError,
    } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError || !profile) {
      return NextResponse.json(
        {
          error: "Unable to verify user permissions.",
        },
        { status: 403 },
      );
    }

    const role = String(profile.role ?? "")
      .trim()
      .toLowerCase();

    if (!["hr", "ceo"].includes(role)) {
      return NextResponse.json(
        {
          error:
            "Only HR and CEO can view profile change requests.",
        },
        { status: 403 },
      );
    }

    const requests =
      await DataStore.getProfileChangeRequests();

    return NextResponse.json(requests);
  } catch (error: unknown) {
    console.error(
      "GET profile change requests error:",
      error,
    );

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to load profile change requests.",
      },
      { status: 500 },
    );
  }
}

// ======================================================
// POST PROFILE CHANGE REQUEST
// ======================================================

export async function POST(request: Request) {
  try {
    // --------------------------------------------------
    // AUTHENTICATE USER
    // --------------------------------------------------

    const supabase = await createClient();

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 },
      );
    }

    // --------------------------------------------------
    // READ REQUEST BODY
    // --------------------------------------------------

    const body = await request.json();

    const {
      employeeId,
      requestedChanges,
      previousValues,
      sensitiveDocumentIds = {},
      certificationDocumentId,
    } = body;

    // --------------------------------------------------
    // VALIDATE REQUEST BODY
    // --------------------------------------------------

    if (
      !employeeId ||
      !requestedChanges ||
      typeof requestedChanges !== "object" ||
      Array.isArray(requestedChanges)
    ) {
      return NextResponse.json(
        {
          error:
            "Missing or invalid employeeId or requestedChanges.",
        },
        { status: 400 },
      );
    }

    if (
      !sensitiveDocumentIds ||
      typeof sensitiveDocumentIds !== "object" ||
      Array.isArray(sensitiveDocumentIds)
    ) {
      return NextResponse.json(
        { error: "Invalid sensitiveDocumentIds." },
        { status: 400 },
      );
    }

    if (Object.keys(requestedChanges).length === 0) {
      return NextResponse.json(
        {
          error: "No profile changes were submitted.",
        },
        { status: 400 },
      );
    }

    // Employee ID and email must never be editable.
    const forbiddenFields = [
      "id",
      "employee_id",
      "email",
      "email_id",
      "user_id",
    ];

    const submittedForbiddenField =
      Object.keys(requestedChanges).find((field) =>
        forbiddenFields.includes(field.toLowerCase()),
      );

    if (submittedForbiddenField) {
      return NextResponse.json(
        {
          error: `${submittedForbiddenField} cannot be edited.`,
        },
        { status: 400 },
      );
    }

    // --------------------------------------------------
    // VERIFY LOGGED-IN EMPLOYEE
    // --------------------------------------------------

    const employeeRecord =
      (await DataStore.getEmployeeByUserId(user.id)) ??
      (user.email
        ? await DataStore.getEmployeeByEmail(user.email)
        : null);

    if (
      !employeeRecord ||
      String(employeeRecord.id) !== String(employeeId)
    ) {
      return NextResponse.json(
        {
          error:
            "The profile change request does not match your employee account.",
        },
        { status: 403 },
      );
    }

    // --------------------------------------------------
    // VALIDATE PERSONAL AND ADDRESS DIRECT FIELDS
    // --------------------------------------------------

    const simpleDirectFields = [
      ...PERSONAL_DIRECT_FIELDS,
      ...ADDRESS_DIRECT_FIELDS,
    ];

    for (const field of simpleDirectFields) {
      if (
        !Object.prototype.hasOwnProperty.call(
          requestedChanges,
          field,
        )
      ) {
        continue;
      }

      const value = requestedChanges[field];

      if (
        ["first_name", "last_name"].includes(field) &&
        (typeof value !== "string" || !value.trim())
      ) {
        return NextResponse.json(
          {
            error: `${field.replaceAll("_", " ")} cannot be empty.`,
          },
          { status: 400 },
        );
      }

      if (field === "date_of_birth") {
        if (value !== null && value !== "") {
          if (
            typeof value !== "string" ||
            !isValidDateOnly(value.trim())
          ) {
            return NextResponse.json(
              { error: "Date of birth must be a valid date." },
              { status: 400 },
            );
          }

          requestedChanges[field] = value.trim();
        } else {
          requestedChanges[field] = null;
        }

        continue;
      }

      if (
        value !== null &&
        typeof value !== "string"
      ) {
        return NextResponse.json(
          {
            error: `${field.replaceAll("_", " ")} must be text.`,
          },
          { status: 400 },
        );
      }

      requestedChanges[field] =
        typeof value === "string" ? value.trim() : null;
    }

    // --------------------------------------------------
    // VALIDATE QUALIFICATION DETAILS
    // --------------------------------------------------

    if (
      Object.prototype.hasOwnProperty.call(
        requestedChanges,
        "educational_details",
      )
    ) {
      const education = requestedChanges.educational_details;

      if (
        !education ||
        typeof education !== "object" ||
        Array.isArray(education)
      ) {
        return NextResponse.json(
          {
            error: "Invalid qualification details.",
          },
          { status: 400 },
        );
      }

      const invalidFields = Object.keys(education).filter(
        (field) => !EDUCATION_FIELDS.includes(field),
      );

      if (invalidFields.length > 0) {
        return NextResponse.json(
          {
            error: `Invalid qualification field: ${invalidFields[0]}`,
          },
          { status: 400 },
        );
      }

      const cleanedEducation: Record<string, string> = {};

      for (const field of EDUCATION_FIELDS) {
        const value = education[field];

        if (
          value !== undefined &&
          value !== null &&
          typeof value !== "string" &&
          typeof value !== "number"
        ) {
          return NextResponse.json(
            {
              error: `Invalid qualification field: ${field}`,
            },
            { status: 400 },
          );
        }

        cleanedEducation[field] =
          value === undefined || value === null
            ? ""
            : String(value).trim();
      }

      requestedChanges.educational_details =
        cleanedEducation;
    }

    // --------------------------------------------------
    // VALIDATE CERTIFICATION TEXT FIELDS
    // --------------------------------------------------

    for (const field of CERTIFICATION_TEXT_FIELDS) {
      if (
        Object.prototype.hasOwnProperty.call(
          requestedChanges,
          field,
        )
      ) {
        const value = requestedChanges[field];

        if (typeof value !== "string") {
          return NextResponse.json(
            {
              error: `${field.replaceAll("_", " ")} must be text.`,
            },
            { status: 400 },
          );
        }

        requestedChanges[field] = value.trim();
      }
    }

    // --------------------------------------------------
    // VALIDATE CERTIFICATION DATE FIELDS
    // --------------------------------------------------

    for (const field of CERTIFICATION_DATE_FIELDS) {
      if (
        Object.prototype.hasOwnProperty.call(
          requestedChanges,
          field,
        )
      ) {
        const value = requestedChanges[field];

        if (value === null || value === "") {
          requestedChanges[field] = null;
          continue;
        }

        if (
          typeof value !== "string" ||
          !isValidDateOnly(value.trim())
        ) {
          return NextResponse.json(
            {
              error: `${field.replaceAll("_", " ")} must be a valid date.`,
            },
            { status: 400 },
          );
        }

        requestedChanges[field] = value.trim();
      }
    }

    // --------------------------------------------------
    // VALIDATE TECHNICAL SKILLS
    // --------------------------------------------------

    if (
      Object.prototype.hasOwnProperty.call(
        requestedChanges,
        "technical_skills",
      )
    ) {
      const skills = requestedChanges.technical_skills;

      if (
        !Array.isArray(skills) ||
        skills.some(
          (skill: unknown) => typeof skill !== "string",
        )
      ) {
        return NextResponse.json(
          {
            error:
              "Technical skills must be an array of text values.",
          },
          { status: 400 },
        );
      }

      requestedChanges.technical_skills = [
        ...new Set(
          skills
            .map((skill: string) => skill.trim())
            .filter(Boolean),
        ),
      ];
    }

    // --------------------------------------------------
    // SPLIT DIRECT FIELDS AND APPROVAL FIELDS
    // --------------------------------------------------

    const directChanges: Record<string, unknown> = {};
    const approvalChanges: Record<string, unknown> = {};

    for (const [field, value] of Object.entries(
      requestedChanges,
    )) {
      if (DIRECT_UPDATE_FIELDS.includes(field)) {
        directChanges[field] = value;
      } else {
        approvalChanges[field] = value;
      }
    }

    const hasDirectChanges =
      Object.keys(directChanges).length > 0;

    const hasApprovalChanges =
      Object.keys(approvalChanges).length > 0;

    // --------------------------------------------------
    // PREPARE SENSITIVE DOCUMENTS
    // --------------------------------------------------

    const hasSensitiveChanges = Object.keys(
      approvalChanges,
    ).some((field) =>
      SENSITIVE_PROFILE_FIELDS.includes(field),
    );

    const documentEntries = Object.entries(
      sensitiveDocumentIds,
    ) as [string, string][];

    const normalizedDocuments = documentEntries.map(
      ([documentType, documentId]) => {
        const normalizedType = documentType.trim().toLowerCase();
        return {
          documentType:
            normalizedType === "aadhaar card"
              ? "aadhar card"
              : normalizedType,
          documentId: String(documentId ?? "").trim(),
        };
      },
    );

    if (
      hasSensitiveChanges &&
      normalizedDocuments.length === 0
    ) {
      return NextResponse.json(
        {
          error:
            "Upload the supporting identity or bank document before submitting these sensitive profile changes.",
        },
        { status: 400 },
      );
    }

    const requiredDocumentTypes = new Set<string>();

    for (const field of Object.keys(approvalChanges)) {
      if (
        ["bank_name", "bank_account_number", "ifsc_code"].includes(
          field,
        )
      ) {
        requiredDocumentTypes.add("bank passbook");
      } else if (field === "pan_number") {
        requiredDocumentTypes.add("pan card");
      } else if (
        field === "aadhar_number" ||
        field === "aadhaar_number"
      ) {
        requiredDocumentTypes.add("aadhar card");
      } else if (field === "passport_number") {
        requiredDocumentTypes.add("passport");
      }
    }

    const uploadedDocumentTypes = new Set(
      normalizedDocuments.map(({ documentType }) => documentType),
    );
    const missingDocumentType = Array.from(requiredDocumentTypes).find(
      (documentType) => !uploadedDocumentTypes.has(documentType),
    );

    if (missingDocumentType) {
      const labels: Record<string, string> = {
        "bank passbook": "Bank Passbook",
        "pan card": "PAN Card",
        "aadhar card": "Aadhaar/Aadhar Card",
        passport: "Passport",
      };

      return NextResponse.json(
        {
          error:
            `Upload the ${labels[missingDocumentType]} supporting document before submitting these sensitive profile changes.`,
        },
        { status: 400 },
      );
    }

    if (
      normalizedDocuments.some(
        ({ documentType, documentId }) =>
          !SENSITIVE_DOCUMENT_TYPES.includes(documentType) ||
          !documentId,
      )
    ) {
      return NextResponse.json(
        {
          error: "Invalid sensitive document type or ID.",
        },
        { status: 400 },
      );
    }

    // --------------------------------------------------
    // PREPARE CERTIFICATION DOCUMENT ID
    // --------------------------------------------------

    const normalizedCertificationDocumentId =
      String(certificationDocumentId ?? "").trim();

    // --------------------------------------------------
    // VERIFY EMPLOYEE IN DATABASE
    // --------------------------------------------------

    const admin = await createAdminClient();

    const {
      data: employee,
      error: employeeError,
    } = await admin
      .from("employees")
      .select("id, first_name, last_name")
      .eq("id", employeeId)
      .maybeSingle();

    if (employeeError) {
      throw new Error(
        typeof employeeError.message === "string"
          ? employeeError.message
          : "Unable to verify the employee account.",
      );
    }

    if (!employee) {
      return NextResponse.json(
        { error: "Employee not found." },
        { status: 404 },
      );
    }

    // --------------------------------------------------
    // VALIDATE SENSITIVE DOCUMENTS
    // --------------------------------------------------

    for (const item of normalizedDocuments) {
      const {
        data: document,
        error: documentError,
      } = await admin
        .from("employee_documents")
        .select(
          "id, employee_id, document_type, verification_status, profile_change_request_id",
        )
        .eq("id", item.documentId)
        .maybeSingle();

      if (documentError) {
        throw documentError;
      }

      if (
        !document ||
        String(document.employee_id) !== String(employeeId) ||
        (() => {
          const savedType = String(document.document_type ?? "")
            .trim()
            .toLowerCase();
          const normalizedSavedType =
            savedType === "aadhaar card" ? "aadhar card" : savedType;
          return normalizedSavedType !== item.documentType;
        })()
      ) {
        return NextResponse.json(
          {
            error:
              "A supporting document does not match this employee or document type.",
          },
          { status: 400 },
        );
      }

      if (
        String(document.verification_status ?? "")
          .toLowerCase() !== "pending" ||
        document.profile_change_request_id
      ) {
        return NextResponse.json(
          {
            error:
              "A supporting document is no longer pending or is already linked to another request. Refresh and upload again if needed.",
          },
          { status: 409 },
        );
      }
    }

    // --------------------------------------------------
    // VALIDATE OPTIONAL CERTIFICATION DOCUMENT
    // --------------------------------------------------

    if (normalizedCertificationDocumentId) {
      const {
        data: certificationDocument,
        error: certificationError,
      } = await admin
        .from("employee_documents")
        .select(
          "id, employee_id, document_type, verification_status, profile_change_request_id",
        )
        .eq("id", normalizedCertificationDocumentId)
        .maybeSingle();

      if (certificationError) {
        throw certificationError;
      }

      if (
        !certificationDocument ||
        String(certificationDocument.employee_id) !==
          String(employeeId) ||
        String(certificationDocument.document_type ?? "")
          .trim()
          .toLowerCase() !== CERTIFICATION_DOCUMENT_TYPE
      ) {
        return NextResponse.json(
          {
            error:
              "The professional certification document does not match this employee.",
          },
          { status: 400 },
        );
      }

      if (certificationDocument.profile_change_request_id) {
        return NextResponse.json(
          {
            error:
              "The certification document is already linked to another request.",
          },
          { status: 409 },
        );
      }

      const certificationStatus = String(
        certificationDocument.verification_status ?? "",
      )
        .trim()
        .toLowerCase();

      if (!["approved", "pending"].includes(certificationStatus)) {
        return NextResponse.json(
          {
            error:
              "The certification document has an invalid verification status.",
          },
          { status: 409 },
        );
      }
    }

    // --------------------------------------------------
    // SAVE DIRECT FIELDS
    // NO HR APPROVAL REQUIRED
    // --------------------------------------------------

    let updatedEmployee: Record<string, unknown> | null = null;

    if (hasDirectChanges) {
      const databaseDirectChanges = Object.fromEntries(
        Object.entries(directChanges).map(([field, value]) => [
          DB_FIELD_ALIASES[field] ?? field,
          value,
        ]),
      );

      const {
        data,
        error: updateError,
      } = await admin
        .from("employees")
        .update(databaseDirectChanges)
        .eq("id", employeeId)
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
          temporary_address,
          temporary_city,
          temporary_state,
          temporary_pincode,
          emergency_contact_name,
          emergency_contact_phone,
          emergency_contact_relation,
          emergency_contact_name_2,
          emergency_contact_phone_2,
          emergency_contact_relation_2,
          emergency_contact_name_3,
          emergency_contact_phone_3,
          emergency_contact_relation_3,
          educational_details,
          professional_certification_name,
          professional_certification_organization,
          professional_certification_credential_id,
          professional_certification_issue_date,
          professional_certification_expiry_date,
          technical_skills
        `)
        .maybeSingle();

      if (updateError) {
        console.error("DIRECT UPDATE ERROR:", updateError);
        throw updateError;
      }

      if (!data) {
        throw new Error(
          "Employee update returned no record.",
        );
      }

      updatedEmployee = data;
    }

    // --------------------------------------------------
    // CREATE APPROVAL REQUEST FOR OTHER PROFILE FIELDS
    // --------------------------------------------------

    let newRequest: { id: string } | null = null;

    if (hasApprovalChanges) {
      newRequest =
        await DataStore.createProfileChangeRequest({
          employeeId,
          requestedChanges: approvalChanges,
          previousValues,
        });

      if (
        !newRequest?.id ||
        String(newRequest.id).startsWith("pcr-")
      ) {
        return NextResponse.json(
          {
            error:
              "The profile-change request could not be saved to the database.",
            directUpdateSaved: hasDirectChanges,
          },
          { status: 500 },
        );
      }

      // ------------------------------------------------
      // LINK SENSITIVE DOCUMENTS TO APPROVAL REQUEST
      // ------------------------------------------------

      for (const item of normalizedDocuments) {
        const {
          data: linkedDocument,
          error: linkError,
        } = await admin
          .from("employee_documents")
          .update({
            profile_change_request_id: newRequest.id,
            profile_change_approved: false,
          })
          .eq("id", item.documentId)
          .eq("employee_id", employeeId)
          .eq("verification_status", "pending")
          .is("profile_change_request_id", null)
          .select("id")
          .maybeSingle();

        if (linkError) {
          throw linkError;
        }

        if (!linkedDocument) {
          throw new Error(
            "A supporting document could not be linked. Please contact HR before retrying.",
          );
        }
      }
    }

    // --------------------------------------------------
    // PREPARE DIRECT UPDATE LABELS
    // --------------------------------------------------

    const directUpdateLabels: string[] = [];

    if (
      PERSONAL_DIRECT_FIELDS.some((field) =>
        Object.prototype.hasOwnProperty.call(
          directChanges,
          field,
        ),
      )
    ) {
      directUpdateLabels.push("Personal Details");
    }

    if (
      ADDRESS_DIRECT_FIELDS.some((field) =>
        Object.prototype.hasOwnProperty.call(
          directChanges,
          field,
        ),
      )
    ) {
      directUpdateLabels.push("Address and Emergency Details");
    }

    if (
      Object.prototype.hasOwnProperty.call(
        directChanges,
        "educational_details",
      )
    ) {
      directUpdateLabels.push("Qualification Details");
    }

    if (
      CERTIFICATION_TEXT_FIELDS.some((field) =>
        Object.prototype.hasOwnProperty.call(
          directChanges,
          field,
        ),
      ) ||
      CERTIFICATION_DATE_FIELDS.some((field) =>
        Object.prototype.hasOwnProperty.call(
          directChanges,
          field,
        ),
      )
    ) {
      directUpdateLabels.push("Professional Certification");
    }

    if (
      Object.prototype.hasOwnProperty.call(
        directChanges,
        "technical_skills",
      )
    ) {
      directUpdateLabels.push("Technical Skills");
    }

    const directUpdateText =
      directUpdateLabels.join(", ");

    // Only changes waiting for HR approval should generate an HR notification.
    let notificationWarning: string | null = null;

    if (hasApprovalChanges && newRequest) {
      try {
        const {
          data: hrProfiles,
          error: hrProfilesError,
        } = await admin
          .from("profiles")
          .select("id")
          .eq("role", "hr");

        if (hrProfilesError) {
          throw new Error(hrProfilesError.message);
        }

        if (!hrProfiles?.length) {
          notificationWarning =
            "Your request is pending, but no HR accounts are configured to receive notifications. Please contact HR directly.";
        } else {
          const employeeName = [
            employee.first_name,
            employee.last_name,
          ]
            .filter(Boolean)
            .join(" ");
          const notificationRows = hrProfiles.map(
            (hrProfile) => ({
              recipient_user_id: hrProfile.id,
              employee_id: employeeId,
              title: "New Profile Change Request",
              message:
                `${employeeName} submitted profile changes for HR approval. ` +
                `Request ID: ${newRequest.id}`,
              type: "profile_request",
              is_read: false,
            }),
          );
          const { error: notificationError } = await admin
            .from("notifications")
            .insert(notificationRows);

          if (notificationError) {
            throw new Error(notificationError.message);
          }
        }
      } catch (notificationError: unknown) {
        notificationWarning =
          "Your request is pending, but HR could not be notified. Please contact HR directly.";
        console.error(
          "HR profile-change notification failed:",
          notificationError instanceof Error
            ? notificationError.message
            : notificationError,
        );
      }
    }

    // --------------------------------------------------
    // SUCCESS RESPONSE
    // --------------------------------------------------

    let successMessage = "";

    if (hasDirectChanges && hasApprovalChanges) {
      successMessage =
        `${directUpdateText} updated successfully. ` +
        (notificationWarning
          ? "Other profile changes are pending HR approval."
          : "Other profile changes were submitted for HR approval, and HR has been notified.");
    } else if (hasDirectChanges) {
      successMessage =
        `${directUpdateText} updated successfully.`;
    } else {
      successMessage =
        (notificationWarning
          ? "Profile change request submitted for HR approval."
          : "Profile change request submitted for HR approval, and HR has been notified.");
    }

    return NextResponse.json(
      {
        success: true,
        message: successMessage,
        directUpdate: directChanges,
        updatedEmployee,
        request: newRequest,
        notificationWarning,
        certificationDocumentReceived:
          Boolean(normalizedCertificationDocumentId),
        certificationDocumentLinkedToApproval: false,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    console.error(
      "Profile-change request error:",
      error,
    );

    const errorObject =
      error && typeof error === "object"
        ? (error as {
            message?: unknown;
            details?: unknown;
            hint?: unknown;
          })
        : null;
    const serverMessage =
      error instanceof Error
        ? error.message
        : typeof errorObject?.message === "string"
          ? errorObject.message
          : typeof errorObject?.details === "string"
            ? errorObject.details
            : typeof errorObject?.hint === "string"
              ? errorObject.hint
              : null;

    return NextResponse.json(
      {
        error:
          serverMessage || "Unable to submit profile changes.",
      },
      { status: 500 },
    );
  }
}
