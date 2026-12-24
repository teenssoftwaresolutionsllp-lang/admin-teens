import { randomBytes } from "node:crypto";
import { Resend } from "resend";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import {
  createHrmsCognitoEmployee,
  getHrmsCognitoEmployeeSub,
} from "@/lib/cognito-admin";
import { getAvailableOfficialEmailCognito } from "@/lib/official-email-cognito";
import { decryptOnboardingSensitiveFields } from "@/lib/onboarding-encryption";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };
type Json = Record<string, any>;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class DuplicateEmailError extends Error {}

function isRecord(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function readText(obj: Json, key: string): string | null {
  const v = obj[key];
  return typeof v === "string" && v.trim() ? v.trim() : null;
}
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]!);
}
function getAppBaseUrl(): string {
  const value = process.env.APP_BASE_URL;
  if (!value) throw new Error("APP_BASE_URL is not configured.");
  return value.replace(/\/+$/, "");
}
function todayIST(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}
function validateJoiningDate(value: unknown): string {
  const date = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new Error("Please provide a valid actual joining date.");
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date)
    throw new Error("The actual joining date is invalid.");
  if (date > todayIST())
    throw new Error("The actual joining date cannot be in the future.");
  return date;
}
function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const target = m - 1 + months;
  const year = y + Math.floor(target / 12);
  const month = ((target % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}
function normalizeEmploymentType(value: unknown): string {
  const normalized = String(value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const map: Record<string, string> = {
    full_time: "full-time", part_time: "part-time", contract: "contract", intern: "intern",
  };
  if (!map[normalized]) throw new Error(`Unsupported employment type: ${String(value ?? "")}`);
  return map[normalized];
}
function normalizeResultType(value: string | null): string | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  return v === "percentage" ? "Percentage" : v === "cgpa" ? "CGPA" : v === "grade" ? "Grade" : null;
}
function statutoryDetails(offerSnapshot: Json, submission: Json) {
  const s = offerSnapshot.statutory;
  if (!isRecord(s) ||
      typeof s.pf_eligible !== "boolean" ||
      typeof s.esi_eligible !== "boolean" ||
      typeof s.pt_eligible !== "boolean" ||
      typeof s.tds_eligible !== "boolean") {
    throw new Error("The accepted offer contains invalid statutory details.");
  }
  const previous = isRecord(submission.previousEmploymentDetails) ? submission.previousEmploymentDetails : {};
  const identity = isRecord(submission.identityDetails) ? submission.identityDetails : {};
  const uan = String(previous.uanNumber ?? identity.uanNumber ?? "").trim();
  if (s.pf_eligible && uan && !/^\d{12}$/.test(uan))
    throw new Error("The submitted UAN number is invalid.");
  return {
    pf_eligible: s.pf_eligible,
    uan_number: s.pf_eligible && uan ? uan : null,
    esi_healthcare_eligible: s.esi_eligible,
    esi_number: null,
    pt_eligible: s.pt_eligible,
    pt_number: null,
    tds_eligible: s.tds_eligible,
  };
}
async function db<T>(token: string, fn: (client: any, actorId: string) => Promise<T>): Promise<T> {
  return withCognitoTransaction(token, fn);
}
async function callFunction(token: string, name: string, args: unknown[]): Promise<any> {
  return db(token, async (client, actorId) => {
    const callArgs = [...args];
    if (callArgs.length < 2) {
      throw new Error(`Missing actor argument for ${name}.`);
    }
    callArgs[1] = actorId;
    const placeholders = callArgs.map((_, i) => `$${i + 1}`).join(",");
    const result = await client.query(
      `SELECT public.${name}(${placeholders}) AS data`,
      callArgs,
    );
    return result.rows[0]?.data;
  });
}

export async function POST(request: Request, context: RouteContext) {
  const cookieStore = await cookies();
  const token = cookieStore.get("hrms_access_token")?.value;
  if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    await verifyCognitoAccessToken(token);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid candidate ID." }, { status: 400 });

  let claimed = false;
  let conversionCommitted = false;
  let cognitoSub: string | null = null;
  let candidate: Json = {};

  try {
    const body = await request.json().catch(() => ({}));
    const actualJoiningDate = validateJoiningDate(body.actual_joining_date);

    const contextData = await callFunction(token, "get_confirm_joined_context", [id, null]);
    if (!isRecord(contextData) || !isRecord(contextData.candidate))
      return NextResponse.json({ error: "Candidate was not found." }, { status: 404 });

    candidate = contextData.candidate;
    const acceptedOffer = contextData.offer;
    const submissionRecord = contextData.submission;

    if (candidate.conversion_status === "completed" && candidate.employee_record_id) {
      return NextResponse.json({
        success: true,
        message: "Employee conversion was already completed.",
        employee: { id: candidate.employee_record_id, employee_id: candidate.employee_id },
      });
    }

    if (
      candidate.status !== "joining_letter_sent" ||
      candidate.joining_letter_send_status !== "sent" ||
      !candidate.joining_date ||
      !candidate.accepted_offer_document_id ||
      !candidate.onboarding_submission_id
    ) {
      return NextResponse.json({ error: "Candidate is not eligible for joining confirmation." }, { status: 409 });
    }

    const claim = await callFunction(token, "claim_confirm_joined_conversion", [id, null]);
    if (!claim || claim.claimed !== true) {
      const latest = await callFunction(token, "get_confirm_joined_context", [id, null]);
      const c = latest?.candidate;
      if (c?.conversion_status === "completed" && c?.employee_record_id) {
        return NextResponse.json({
          success: true,
          message: "Employee conversion was already completed.",
          employee: { id: c.employee_record_id, employee_id: c.employee_id },
        });
      }
      return NextResponse.json({ error: "Another conversion is in progress or the candidate is no longer eligible." }, { status: 409 });
    }
    claimed = true;
    candidate = claim.candidate ?? candidate;

    if (
      !isRecord(acceptedOffer) ||
      acceptedOffer.id !== candidate.accepted_offer_document_id ||
      acceptedOffer.candidate_id !== id ||
      acceptedOffer.document_type !== "offer_letter" ||
      !acceptedOffer.sent_at ||
      !isRecord(acceptedOffer.offer_snapshot)
    ) throw new Error("The exact accepted offer could not be verified.");

    const snapshot = acceptedOffer.offer_snapshot;
    const snapshotCandidate = isRecord(snapshot.candidate) ? snapshot.candidate : {};
    const compensation = isRecord(snapshot.compensation) ? snapshot.compensation : {};
    const firstName = String(snapshotCandidate.first_name ?? "").trim();
    const lastName = String(snapshotCandidate.last_name ?? "").trim();
    const designation = String(snapshotCandidate.designation ?? "").trim();
    const department = String(snapshotCandidate.department ?? "").trim();
    const workLocation = String(snapshotCandidate.work_location ?? "").trim();
    const annualCtc = Number(compensation.annualCtc);
    const experienceYears = Number(snapshotCandidate.total_experience_years ?? 0);
    const experienceMonths = Number(snapshotCandidate.total_experience_months ?? 0);
    const experienceLevel = String(snapshotCandidate.experience_level ?? "fresher").trim().toLowerCase();
    const employmentType = normalizeEmploymentType(snapshotCandidate.employment_type);
    const probationMonths = Number(candidate.probation_period_months);

    if (!firstName || !lastName || !designation || !Number.isFinite(annualCtc) || annualCtc <= 0)
      throw new Error("The accepted offer contains incomplete employee details.");
    if (!Number.isInteger(probationMonths) || ![0, 3, 6, 12].includes(probationMonths))
      throw new Error("The candidate has an unsupported probation duration.");
    if (!Number.isFinite(experienceYears) || experienceYears < 0 ||
        !Number.isInteger(experienceMonths) || experienceMonths < 0 || experienceMonths > 11)
      throw new Error("The accepted offer contains invalid experience details.");
    if (!["fresher", "experienced"].includes(experienceLevel))
      throw new Error("The accepted offer contains an invalid experience level.");

    if (!isRecord(submissionRecord) ||
        submissionRecord.id !== candidate.onboarding_submission_id ||
        submissionRecord.candidate_id !== id ||
        submissionRecord.status !== "submitted" ||
        !isRecord(submissionRecord.submission_data)) {
      throw new Error("The submitted onboarding record could not be verified.");
    }

    let submission: Json;
    try {
      submission = decryptOnboardingSensitiveFields(submissionRecord.submission_data);
    } catch {
      throw new Error("Unable to decrypt submitted onboarding details.");
    }

    const statutory = statutoryDetails(snapshot, submission);
    const actualDate = actualJoiningDate;
    const probationEnd = probationMonths > 0 ? addMonths(actualDate, probationMonths) : null;
    const officialEmail = await getAvailableOfficialEmailCognito(token, firstName, lastName);
    const initialPassword = `${firstName.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()}Aa#${randomBytes(8).toString("hex")}9`;
    const fullName = `${firstName} ${lastName}`.trim();

    // Cognito calls deliberately occur outside every RDS transaction.
    const cognitoUser = await createHrmsCognitoEmployee({
      email: officialEmail,
      temporaryPassword: initialPassword,
      fullName,
    });
    cognitoSub = await getHrmsCognitoEmployeeSub(officialEmail);

    const departments = await db(token, async client => {
      const normalized = department.toLowerCase() === "human resources" ? "HR" : department;
      const result = await client.query(
        "SELECT id,name FROM public.departments WHERE lower(name)=lower($1) LIMIT 2",
        [normalized],
      );
      return result.rows;
    });
    if (!departments.length || departments.length > 1)
      throw new Error(`Department "${department}" was not found uniquely.`);

    const personal = isRecord(submission.personalDetails) ? submission.personalDetails : {};
    const address = isRecord(submission.addressDetails) ? submission.addressDetails : {};
    const bank = isRecord(submission.bankDetails) ? submission.bankDetails : {};
    const identity = isRecord(submission.identityDetails) ? submission.identityDetails : {};
    const contacts = Array.isArray(submission.emergencyContacts)
      ? submission.emergencyContacts.slice(0, 3).map((v: unknown) => isRecord(v) ? v : {})
      : [];
    const c1 = contacts[0] ?? {}, c2 = contacts[1] ?? {}, c3 = contacts[2] ?? {};

    const employeeData = {
      email: officialEmail, first_name: firstName, last_name: lastName,
      phone: candidate.mobile_number, gender: candidate.gender,
      department_id: departments[0].id, designation, employment_type: employmentType,
      joining_date: actualDate, probation_duration: probationMonths,
      probation_end_date: probationEnd, appointment_date: actualDate,
      work_location: workLocation || null, salary: annualCtc / 100000,
      experience_level: experienceLevel, total_experience_years: experienceYears,
      total_experience_months: experienceMonths, shift_type: "general",
      date_of_birth: readText(personal, "dateOfBirth"),
      blood_group: readText(personal, "bloodGroup"),
      marital_status: readText(personal, "maritalStatus"),
      permanent_address: readText(address, "permanentAddress"),
      permanent_city: readText(address, "permanentCity"),
      permanent_state: readText(address, "permanentState"),
      permanent_pincode: readText(address, "permanentPincode"),
      temporary_address: readText(address, "temporaryAddress"),
      temporary_city: readText(address, "temporaryCity"),
      temporary_state: readText(address, "temporaryState"),
      temporary_pincode: readText(address, "temporaryPincode"),
      bank_name: readText(bank, "bankName"),
      bank_account_number: readText(bank, "bankAccountNumber"),
      ifsc_code: readText(bank, "bankIfsc"),
      pan_number: readText(identity, "panNumber"),
      aadhar_number: readText(identity, "aadhaarNumber"),
      passport_number: readText(identity, "passportNumber"),
      driving_license_number: readText(identity, "drivingLicenseNumber"),
      ...statutory,
      emergency_contact_name: readText(c1, "name"),
      emergency_contact_relation: readText(c1, "relation"),
      emergency_contact_phone: readText(c1, "phone"),
      emergency_contact_name_2: readText(c2, "name"),
      emergency_contact_relation_2: readText(c2, "relation"),
      emergency_contact_phone_2: readText(c2, "phone"),
      emergency_contact_name_3: readText(c3, "name"),
      emergency_contact_relation_3: readText(c3, "relation"),
      emergency_contact_phone_3: readText(c3, "phone"),
    };

    // Education: retain the six original qualification keys and legacy fallback.
    const education = isRecord(submission.educationDetails) ? submission.educationDetails : {};
    const definitions = [
      ["tenth","10th","10th Standard","tenthSchoolName","tenthBoard",null,null,null,"tenthYearOfPassing","tenthResultType","tenthResult","tenthResultTotal"],
      ["twelfth","12th","12th Standard","twelfthInstitution","twelfthBoard",null,"twelfthStream",null,"twelfthYearOfPassing","twelfthResultType","twelfthResult","twelfthResultTotal"],
      ["diploma","Diploma","Diploma","diplomaInstitution","diplomaAuthority",null,null,"diplomaCourse","diplomaYearOfPassing","diplomaResultType","diplomaResult","diplomaResultTotal"],
      ["graduation","Graduation","Graduation","graduationInstitution",null,"graduationUniversity",null,"graduationCourse","graduationYearOfPassing","graduationResultType","graduationResult","graduationResultTotal"],
      ["post_graduation","Post Graduation","Post Graduation","postGraduationInstitution",null,"postGraduationUniversity",null,"postGraduationCourse","postGraduationYearOfPassing","postGraduationResultType","postGraduationResult","postGraduationResultTotal"],
      ["other","Other","Other Qualification","otherInstitution","otherAuthority",null,null,"otherQualification","otherYearOfPassing","otherResultType","otherResult","otherResultTotal"],
    ] as const;
    const educationRows: Json[] = definitions.flatMap(d => {
      const row = {
        source_submission_id: candidate!.onboarding_submission_id,
        source_qualification_key: d[0], qualification_type: d[1],
        qualification_name: d[0] === "other" ? readText(education, "otherQualification") || d[2] : d[2],
        institution_name: readText(education, d[3]),
        board: d[4] ? readText(education, d[4]) : null,
        university: d[5] ? readText(education, d[5]) : null,
        stream: d[6] ? readText(education, d[6]) : null,
        course: d[7] ? readText(education, d[7]) : null,
        year_of_passing: readText(education, d[8]),
        result_type: normalizeResultType(readText(education, d[9])),
        result_value: readText(education, d[10]),
        result_total: readText(education, d[11]),
        specialization: d[0] === "diploma" ? readText(education, "diplomaSpecialization")
          : d[0] === "graduation" ? readText(education, "graduationSpecialization")
          : d[0] === "post_graduation" ? readText(education, "postGraduationSpecialization") : null,
      };
      return [row.institution_name,row.board,row.university,row.stream,row.course,row.specialization,
        row.year_of_passing,row.result_value,row.result_total].some(Boolean) ? [row] : [];
    });
    if (!educationRows.length) {
      const highest = readText(education, "highestQualification");
      const institution = readText(education, "institution");
      const course = readText(education, "course");
      if (highest || institution || course) educationRows.push({
        source_submission_id: candidate.onboarding_submission_id,
        source_qualification_key: "other", qualification_type: "Other",
        qualification_name: highest || "Other Qualification", course,
        specialization: readText(education, "specialization"),
        institution_name: institution, board: null,
        university: readText(education, "university"), stream: null,
        year_of_passing: readText(education, "yearOfPassing"),
        result_type: normalizeResultType(readText(education, "resultType")),
        result_value: readText(education, "percentageOrCgpa"), result_total: null,
      });
    }

    // Previous employment records, including the legacy single-employer format.
    const previous = isRecord(submission.previousEmploymentDetails) ? submission.previousEmploymentDetails : {};
    const history = Array.isArray(previous.employmentHistory) ? previous.employmentHistory : null;
    const employmentRows: Json[] = [];
    if (history) {
      for (const item of history) {
        if (!isRecord(item)) continue;
        const company = readText(item, "previousCompanyName");
        const role = readText(item, "previousDesignation");
        if (!company && !role) continue;
        const sourceId = readText(item, "id");
        if (!company || !role || !sourceId || !UUID.test(sourceId))
          throw new Error("Previous employment contains incomplete or invalid details.");
        employmentRows.push({
          source_submission_id: candidate.onboarding_submission_id,
          source_employment_record_id: sourceId, company_name: company, designation: role,
          employment_start_date: readText(item, "employmentStartDate"),
          employment_end_date: readText(item, "employmentEndDate"),
          reference_person_name: readText(item, "referencePersonName"),
          reference_person_designation: readText(item, "referencePersonDesignation"),
          reference_contact_number: readText(item, "referenceContactNumber"),
          reference_official_email: readText(item, "referenceOfficialEmail"),
        });
      }
    } else {
      const company = readText(previous, "previousCompanyName");
      const role = readText(previous, "previousDesignation");
      if (company || role) {
        if (!company || !role) throw new Error("Previous employment company or designation is missing.");
        employmentRows.push({
          source_submission_id: candidate.onboarding_submission_id,
          source_employment_record_id: id, company_name: company, designation: role,
          employment_start_date: readText(previous, "employmentStartDate"),
          employment_end_date: readText(previous, "employmentEndDate"),
          reference_person_name: readText(previous, "referencePersonName"),
          reference_person_designation: readText(previous, "referencePersonDesignation"),
          reference_contact_number: readText(previous, "referenceContactNumber"),
          reference_official_email: readText(previous, "referenceOfficialEmail"),
        });
      }
    }

    const sourceData = await db(token, async client => {
      const docs = await client.query(
        `SELECT id,document_type,version FROM public.joining_documents
         WHERE candidate_id=$1 AND document_type IN ('joining_letter','resume','experience_document')
         ORDER BY version DESC`, [id]);
      const submissions = await client.query(
        `SELECT id,supersedes_submission_id FROM public.joining_onboarding_submissions
         WHERE candidate_id=$1`, [id]);
      const salaries = await client.query(
        `SELECT id,calculation_type,value,affects_lop FROM public.salary_components
         WHERE is_active=true AND code=ANY($1::text[])`,
        [["BASIC","HRA","SPECIAL_ALLOWANCE","PF","ESI","PT","TDS"]]);
      return { docs: docs.rows, submissions: submissions.rows, salaries: salaries.rows };
    });

    const latestDocs = new Map<string, any>();
    for (const doc of sourceData.docs) if (!latestDocs.has(doc.document_type)) latestDocs.set(doc.document_type, doc);
    const exactOffer = acceptedOffer;
    latestDocs.set("offer_letter", exactOffer);
    const joiningLabels: Record<string, [string,string]> = {
      offer_letter: ["Offer Letter","Offer Letter.pdf"],
      joining_letter: ["Joining Letter","Joining Letter.pdf"],
      resume: ["Resume","Resume"],
      experience_document: ["Experience Letter","Experience Letter"],
    };
    const joiningRows = [...latestDocs.values()].filter(d => joiningLabels[d.document_type]).map(d => ({
      document_type: joiningLabels[d.document_type][0],
      document_name: joiningLabels[d.document_type][1],
      document_url: `joining-document://${d.id}`,
      source_joining_document_id: d.id,
    }));

    const submissionMap = new Map(sourceData.submissions.map((s: any) => [s.id, s.supersedes_submission_id]));
    const submissionIds: string[] = [];
    const visited = new Set<string>();
    let current: string | null = candidate.onboarding_submission_id;
    while (current) {
      if (visited.has(current) || !submissionMap.has(current))
        throw new Error("Invalid onboarding submission history.");
      visited.add(current);
      submissionIds.push(current);
      current = (submissionMap.get(current) as string | null) ?? null;
    }

    const onboardingRows = await db(token, async client => {
      const result = await client.query(
        `SELECT id,candidate_id,submission_id,document_type,version,original_file_name,
                storage_path,mime_type,file_size_bytes,sha256_hash,verification_status,
                uploaded_at,reviewed_at,reviewed_by,review_reason,employment_record_id
         FROM public.joining_onboarding_documents
         WHERE candidate_id=$1 AND submission_id=ANY($2::uuid[])
         ORDER BY uploaded_at ASC`, [id, submissionIds]);
      return result.rows;
    });
    const labels: Record<string,string> = {
      aadhaar_card:"Aadhaar Card",pan_card:"PAN Card",passport_photo:"Passport Photo",
      driving_license:"Driving Licence",bank_account_proof:"Bank Account Proof",
      education_10th:"10th Education Certificate",education_12th:"12th Education Certificate",
      education_graduation:"Graduation Certificate",education_post_graduation:"Post Graduation Certificate",
      experience_document:"Experience Document",previous_joining_letter:"Previous Joining Letter",
      relieving_letter:"Relieving Letter",payslip_1:"Payslip 1",payslip_2:"Payslip 2",
      payslip_3:"Payslip 3",payslip_4:"Payslip 4",salary_hike_letter:"Salary Hike Letter",
      appraisal_letter:"Appraisal Letter",
    };
    const allowedStatuses = new Set(["pending","approved","rejected","resubmission_required"]);
    const onboardingDocumentRows = onboardingRows.map((d: any) => {
      if (!d.storage_path || !d.original_file_name || !allowedStatuses.has(d.verification_status))
        throw new Error(`Onboarding document ${d.id} has invalid metadata.`);
      return {
        document_type: labels[d.document_type] ?? d.document_type.split("_").map((p: string) => p[0].toUpperCase()+p.slice(1)).join(" "),
        document_name: d.original_file_name,
        document_url: `onboarding-document://${d.id}`,
        cloudinary_resource_type: "raw",
        verification_status: d.verification_status,
        reviewed_by: d.reviewed_by, reviewed_at: d.reviewed_at,
        review_notes: d.review_reason, uploaded_at: d.uploaded_at,
        source_onboarding_document_id: d.id,
        source_onboarding_submission_id: d.submission_id,
        source_employment_record_id: d.employment_record_id,
        source_onboarding_storage_path: d.storage_path,
        original_file_name: d.original_file_name,
        source_document_version: d.version, source_mime_type: d.mime_type,
        source_file_size_bytes: d.file_size_bytes,
        source_sha256_hash: d.sha256_hash, source_uploaded_at: d.uploaded_at,
      };
    });

    const salaryRows = sourceData.salaries.map((s: any) => ({
      salary_component_id: s.id,
      calculation_type: ["fixed","percentage_of_basic","percentage_of_gross","percentage_of_ctc"].includes(s.calculation_type)
        ? s.calculation_type : "fixed",
      value: Number(s.value ?? 0), affects_lop: Boolean(s.affects_lop),
    }));

    const converted = await callFunction(token, "convert_joining_candidate_employee", [
      id, null, cognitoSub, employeeData, educationRows, employmentRows,
      joiningRows, onboardingDocumentRows, salaryRows,
    ]);
    if (!isRecord(converted) || converted.success === false)
      throw new Error(converted?.error ?? "RDS employee conversion failed.");
    conversionCommitted = true;

    const employee = isRecord(converted.employee) ? converted.employee : converted;
    const employeeId = employee.id ?? converted.employee_id;
    const employeeCode = employee.employee_id ?? converted.employee_code;
    if (!employeeId || !employeeCode)
      throw new Error("Conversion committed but employee details were not returned; manual reconciliation is required.");

    let notificationError: string | null = null;
    try {
      const createdBy = typeof candidate.created_by === "string" && UUID.test(candidate.created_by)
        ? candidate.created_by : null;
      await callFunction(token, "create_confirm_joined_notifications", [
        id, null, createdBy, cognitoSub, employeeId, employeeCode, fullName,
      ]);
    } catch (e) {
      notificationError = e instanceof Error ? e.message : "Notification creation failed.";
      console.error("Confirm-joined notifications failed:", notificationError);
    }

    let credentialsEmailSent = false;
    let credentialsEmailError: string | null = null;
    let credentialsEmailStatusSaved = false;
    let credentialsEmailStatusError: string | null = null;
    try {
      const recipient = String(candidate.personal_email ?? "").trim();
      if (!recipient) throw new Error("Candidate personal email is missing.");
      if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL)
        throw new Error("Resend email configuration is incomplete.");

      const loginUrl = `${getAppBaseUrl()}/login`;
      const resend = new Resend(process.env.RESEND_API_KEY);
      const safeName = escapeHtml(fullName);
      const safeEmail = escapeHtml(officialEmail);
      const safePassword = escapeHtml(initialPassword);
      const safeLoginUrl = escapeHtml(loginUrl);
      const { error } = await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL,
        to: [recipient],
        subject: "Your TEENS Software Solutions Employee Login Credentials",
        text: [
          `Hello ${firstName},`, "",
          "Your employee account has been created successfully.", "",
          `Official email: ${officialEmail}`,
          `Temporary password: ${initialPassword}`,
          `Login link: ${loginUrl}`, "",
          "You must change your temporary password immediately after your first login.",
          "", "Regards,", "TEENS Software Solutions HR Team",
        ].join("\n"),
        html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#222">
          <h2>Welcome to TEENS Software Solutions</h2><p>Hello ${safeName},</p>
          <p>Your employee account has been created successfully.</p>
          <p><b>Official email:</b> ${safeEmail}<br/><b>Temporary password:</b> ${safePassword}</p>
          <p><a href="${safeLoginUrl}">Sign in to HRMS</a></p>
          <p>You must change your temporary password immediately after your first login.</p>
          <p>Regards,<br/>TEENS Software Solutions HR Team</p></div>`,
      });
      if (error) throw new Error(error.message);
      credentialsEmailSent = true;
    } catch (e) {
      credentialsEmailError = e instanceof Error ? e.message : "Credentials email failed.";
    }
    try {
      const saved = await callFunction(token, "record_confirm_joined_credentials_email", [
        id, null, credentialsEmailSent ? "sent" : "failed", credentialsEmailError,
      ]);
      credentialsEmailStatusSaved = saved?.saved === true;
    } catch (e) {
      credentialsEmailStatusError = e instanceof Error ? e.message : "Unable to save email status.";
    }

    return NextResponse.json({
      success: true,
      message: credentialsEmailSent
        ? "Employee created and credentials email sent successfully."
        : "Employee created successfully, but the credentials email could not be sent. HR follow-up is required.",
      credentials_email_sent: credentialsEmailSent,
      credentials_email_error: credentialsEmailError,
      credentials_email_status_saved: credentialsEmailStatusSaved,
      credentials_email_status_error: credentialsEmailStatusError,
      notification_error: notificationError,
      employee: { id: employeeId, employee_id: employeeCode, first_name: firstName, last_name: lastName, email: officialEmail },
    });
  } catch (error) {
    console.error("Confirm joined Cognito/RDS draft failed:", error);
    if (claimed && !conversionCommitted) {
      try {
        await callFunction(token, "fail_confirm_joined_conversion", [id, null]);
      } catch (failureError) {
        console.error("Unable to release confirm-joined conversion claim:", failureError);
      }
    }
    const message = error instanceof Error ? error.message : "Failed to confirm joining.";
    const duplicate = error instanceof DuplicateEmailError ||
      /already exists|already registered|email.*taken/i.test(message);
    return NextResponse.json({
      error: message,
      employee_created: conversionCommitted,
      employee_linked: conversionCommitted,
      manual_reconciliation_required: conversionCommitted,
    }, { status: duplicate ? 409 : /unauthorized/i.test(message) ? 401 : 500 });
  }
}
