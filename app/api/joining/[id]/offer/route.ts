import { NextResponse } from "next/server";
import type { UploadApiErrorResponse, UploadApiResponse} from "cloudinary";
import { createClient, createAdminClient } from "@/lib/supabase-server";
import { generateOfferLetterPdf,generateInternshipOfferLetterPdf } from "@/lib/joining/offer-letter";
import { cloudinary } from "@/lib/cloudinary-client";
import {
  calculateMasterPayrollRow,
  type MasterPayrollEmployee,
} from "@/lib/payroll/master-payroll-engine";
import { isAlphabeticName } from "@/lib/name-validation";

import type {
  OfferSalaryBreakdown,
  OfferSalaryLine,
  OfferEmployerContribution,
  OfferEmployeeDeduction,
} from "@/lib/joining/offer-letter";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type UploadedPrivatePdf = {
  public_id: string;
};

type StatutoryApplicability = {
  pf_eligible: boolean;
  esi_eligible: boolean;
  pt_eligible: boolean;
  tds_eligible: boolean;
};

type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };



const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const allowedGenders = [
  "male",
  "female",
  "non_binary",
  "prefer_not_to_say",
];

const allowedEmploymentTypes = [
  "full_time",
  "contract",
  "intern",
];

const allowedExperienceLevels = [
  "fresher",
  "experienced",
];

function isObjectBody(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function parseStatutoryApplicability(
  body: Record<string, unknown>
): ValidationResult<StatutoryApplicability> {
  const fields = [
    ["pf_eligible", "PF"],
    ["esi_eligible", "ESI"],
    ["pt_eligible", "Professional Tax"],
    ["tds_eligible", "TDS"],
  ] as const;

  for (const [key, label] of fields) {
    if (typeof body[key] !== "boolean") {
      return {
        ok: false,
        error: `Please select whether ${label} is applicable or not applicable.`,
      };
    }
  }

  return {
    ok: true,
    data: {
      pf_eligible: body.pf_eligible as boolean,
      esi_eligible: body.esi_eligible as boolean,
      pt_eligible: body.pt_eligible as boolean,
      tds_eligible: body.tds_eligible as boolean,
    },
  };
}

function validateCandidateStatutory(
  candidate: Record<string, unknown>
): ValidationResult<StatutoryApplicability> {
  const fields = [
    ["pf_eligible", "PF"],
    ["esi_eligible", "ESI"],
    ["pt_eligible", "Professional Tax"],
    ["tds_eligible", "TDS"],
  ] as const;

  for (const [key, label] of fields) {
    if (typeof candidate[key] !== "boolean") {
      return {
        ok: false,
        error: `Please update the candidate and select whether ${label} is applicable or not applicable before generating the offer.`,
      };
    }
  }

  return {
    ok: true,
    data: {
      pf_eligible: candidate.pf_eligible as boolean,
      esi_eligible: candidate.esi_eligible as boolean,
      pt_eligible: candidate.pt_eligible as boolean,
      tds_eligible: candidate.tds_eligible as boolean,
    },
  };
}


async function authorizeHr() {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false as const,
      error: "Unauthorized",
      status: 401,
    };
  }

  const admin = await createAdminClient();

  const { data: profile, error } = await admin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Offer role check failed:", error.message);

    return {
      ok: false as const,
      error: "Unable to verify access",
      status: 500,
    };
  }

  if (profile?.role !== "hr") {
    return {
      ok: false as const,
      error: "HR access required",
      status: 403,
    };
  }

  return {
    ok: true as const,
    admin,
    user,
  };
}

function uploadPrivatePdf(
  buffer: Buffer,
  publicId: string
): Promise<UploadedPrivatePdf> {
  return new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        {
          resource_type: "raw",
          type: "authenticated",
          access_mode: "authenticated",
          public_id: publicId,
          overwrite: false,
          format: "pdf",
          tags: ["joining-offer"],
        },
        (
          error: UploadApiErrorResponse | undefined,
          result: UploadApiResponse | undefined
        ) => {
          if (error) {
            reject(error);
            return;
          }

          if (!result?.public_id) {
            reject(
              new Error("Cloudinary did not return an asset ID.")
            );
            return;
          }

          resolve({ public_id: result.public_id });
        }
      )
      .end(buffer);
  });
}

// ============================================================
// PATCH: UPDATE OFFER DETAILS
// ============================================================

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authorizeHr();

    if (!auth.ok) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const { id } = await context.params;

    if (!uuidPattern.test(id)) {
      return NextResponse.json(
        { error: "Invalid candidate ID." },
        { status: 400 }
      );
    }

    let body: Record<string, unknown>;

    try {
      const parsedBody: unknown = await request.json();

      if (!isObjectBody(parsedBody)) {
        return NextResponse.json(
          { error: "Invalid request body." },
          { status: 400 }
        );
      }

      body = parsedBody;
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const { data: candidate, error: fetchError } = await auth.admin
      .from("joining_candidates")
      .select("id, status")
      .eq("id", id)
      .maybeSingle();

    if (fetchError) throw fetchError;

    if (!candidate) {
      return NextResponse.json(
        { error: "Joining candidate not found." },
        { status: 404 }
      );
    }
    
    

    if (!["selected", "offer_sent"].includes(candidate.status)) {
      return NextResponse.json(
        {
          error:
            "Offer details cannot be edited for the candidate's current status.",
        },
        { status: 409 }
      );
    }

    const {
      first_name,
      last_name,
      personal_email,
      mobile_number,
      gender,
      designation,
      department,
      employment_type,
      work_location,
      annual_ctc,
      experience_level,
      total_experience_years,
      total_experience_months,
    } = body;

    if (
      typeof first_name === "string" &&
      !first_name.trim()
    ) {
      return NextResponse.json(
        { error: "First name is required." },
        { status: 400 }
      );
    }

    if (
      typeof last_name === "string" &&
      !last_name.trim()
    ) {
      return NextResponse.json(
        { error: "Last name is required." },
        { status: 400 }
      );
    }

    if (
      (first_name !== undefined &&
        (typeof first_name !== "string" ||
          !isAlphabeticName(first_name))) ||
      (last_name !== undefined &&
        (typeof last_name !== "string" || !isAlphabeticName(last_name)))
    ) {
      return NextResponse.json(
        { error: "Names can contain letters and spaces only." },
        { status: 400 }
      );
    }

    if (
      typeof personal_email === "string" &&
      personal_email.trim()
    ) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personal_email.trim())) {
        return NextResponse.json(
          { error: "Please enter a valid personal email." },
          { status: 400 }
        );
      }
    }

    if (
      typeof mobile_number === "string" &&
      mobile_number.trim()
    ) {
      const cleanPhone = mobile_number.trim();
      if (cleanPhone.length < 7 || cleanPhone.length > 20) {
        return NextResponse.json(
          { error: "Please enter a valid mobile number (7 to 20 digits)." },
          { status: 400 }
        );
      }
    }

    if (
      typeof gender !== "string" ||
      !allowedGenders.includes(gender)
    ) {
      return NextResponse.json(
        { error: "Please select a valid gender." },
        { status: 400 }
      );
    }

    if (
      typeof designation !== "string" ||
      !designation.trim()
    ) {
      return NextResponse.json(
        { error: "Designation is required." },
        { status: 400 }
      );
    }

    if (
      typeof department !== "string" ||
      !department.trim()
    ) {
      return NextResponse.json(
        { error: "Department is required." },
        { status: 400 }
      );
    }

    if (
      typeof employment_type !== "string" ||
      !allowedEmploymentTypes.includes(employment_type)
    ) {
      return NextResponse.json(
        { error: "Please select a valid employment type." },
        { status: 400 }
      );
    }

    if (
      typeof work_location !== "string" ||
      !work_location.trim()
    ) {
      return NextResponse.json(
        { error: "Work location is required." },
        { status: 400 }
      );
    }

    const ctc = Number(annual_ctc);

    if (
      annual_ctc === null ||
      annual_ctc === undefined ||
      annual_ctc === "" ||
      !Number.isFinite(ctc) ||
      ctc < 0
    ) {
      return NextResponse.json(
        { error: "Please enter a valid annual CTC." },
        { status: 400 }
      );
    }

    if (
      typeof experience_level !== "string" ||
      !allowedExperienceLevels.includes(experience_level)
    ) {
      return NextResponse.json(
        { error: "Please select a valid experience level." },
        { status: 400 }
      );
    }

    const years = Number(total_experience_years);
    const months = Number(total_experience_months);

    if (
      total_experience_years === null ||
      total_experience_years === undefined ||
      total_experience_years === "" ||
      !Number.isInteger(years) ||
      years < 0 ||
      years > 50
    ) {
      return NextResponse.json(
        { error: "Please enter valid experience years." },
        { status: 400 }
      );
    }

    if (
      total_experience_months === null ||
      total_experience_months === undefined ||
      total_experience_months === "" ||
      !Number.isInteger(months) ||
      months < 0 ||
      months > 11
    ) {
      return NextResponse.json(
        {
          error:
            "Please enter valid experience months (0–11).",
        },
        { status: 400 }
      );
    }

    if (
      experience_level === "fresher" &&
      (years !== 0 || months !== 0)
    ) {
      return NextResponse.json(
        {
          error:
            "Experience must be zero years and zero months for a fresher.",
        },
        { status: 400 }
      );
    }

    if (
      experience_level === "experienced" &&
      years === 0 &&
      months === 0
    ) {
      return NextResponse.json(
        {
          error:
            "Please enter the candidate's experience for an experienced candidate.",
        },
        { status: 400 }
      );
    }

    const statutory = parseStatutoryApplicability(body);

    if (!statutory.ok) {
      return NextResponse.json(
        { error: statutory.error },
        { status: 400 }
      );
    }

    const updatePayload: Record<string, unknown> = {
      gender,
      designation: designation.trim(),
      department: department.trim(),
      employment_type,
      work_location: work_location.trim(),
      annual_ctc: ctc,
      experience_level,
      total_experience_years: years,
      total_experience_months: months,
      pf_eligible: statutory.data.pf_eligible,
      esi_eligible: statutory.data.esi_eligible,
      pt_eligible: statutory.data.pt_eligible,
      tds_eligible: statutory.data.tds_eligible,
    };

    if (typeof first_name === "string" && first_name.trim()) {
      updatePayload.first_name = first_name.trim();
    }
    if (typeof last_name === "string" && last_name.trim()) {
      updatePayload.last_name = last_name.trim();
    }
    if (typeof personal_email === "string" && personal_email.trim()) {
      updatePayload.personal_email = personal_email.trim().toLowerCase();
    }
    if (typeof mobile_number === "string" && mobile_number.trim()) {
      updatePayload.mobile_number = mobile_number.trim();
    }

    const { data: updatedCandidate, error: updateError } =
      await auth.admin
        .from("joining_candidates")
        .update(updatePayload)
        .eq("id", id)
        .select("*")
        .single();

    if (updateError) throw updateError;

    return NextResponse.json({
      message: "Offer details updated successfully.",
      candidate: updatedCandidate,
    });
  } catch (error) {
    console.error("[Joining Offer] Update failed:", error);

    return NextResponse.json(
      { error: "Failed to update offer details." },
      { status: 500 }
    );
  }
}

// ============================================================
// MASTER PAYROLL SALARY BREAKDOWN
// ============================================================

function buildOfferSalaryBreakdown(
  candidate: {
    id: string;
    first_name: string;
    last_name: string;
    designation: string;
    department: string;
    annual_ctc: number | string | null;
  },
  statutory: {
    pf_eligible: boolean;
    esi_eligible: boolean;
    pt_eligible: boolean;
    tds_eligible: boolean;
  }
): OfferSalaryBreakdown {
  const annualCtc = Number(candidate.annual_ctc);

  if (!Number.isFinite(annualCtc) || annualCtc < 0) {
    throw new Error("Candidate annual CTC is invalid.");
  }

  if (annualCtc === 0) {
    return {
      annualCtc: 0,
      monthlyCtc: 0,
      monthlyGross: 0,
      earnings: [],
      employerContributions: [],
      employeeDeductions: [],
      estimatedMonthlyTakeHome: 0,
      takeHomeNote: "Unpaid internship. No salary or deductions applicable.",
    };
  }

  // The Master Payroll Engine accepts monthly rupees in this range.
  // Its existing getMonthlyCtc() interprets values >= 1,000,000
  // as annual rupees, so do not silently miscalculate higher salaries.
  const monthlyCtc = annualCtc / 12;

  if (monthlyCtc >= 1_000_000) {
    throw new Error(
      "This annual CTC exceeds the currently supported monthly salary input range. " +
        "The Master Payroll Engine needs an explicit monthly-CTC input before this offer can be generated."
    );
  }

  const employee: MasterPayrollEmployee = {
    id: candidate.id,
    employee_id: candidate.id,
    first_name: candidate.first_name,
    last_name: candidate.last_name,
    joining_date: null,
    designation: candidate.designation,
    bank_name: null,
    bank_account_number: null,
    ifsc_code: null,
    pan_number: null,
    uan_number: null,
    pf_number: null,
    salary: monthlyCtc,
    status: "active",
    department: candidate.department,

    pf_eligible: statutory.pf_eligible,
    esi_healthcare_eligible: statutory.esi_eligible,
    pt_eligible: statutory.pt_eligible,
    tds_eligible: statutory.tds_eligible,
  };

  // 1. Initial master payroll calculation
  const initialRow = calculateMasterPayrollRow(
    employee,
    30,
    0,
    {
      lopDays: 0,
      incentive: 0,
      arrears: 0,
      advance: 0,
      tds: 0,
      recoverPendingStatutory: false,
    },
    null,
    {
      pf: 0,
      esi: 0,
    },
    30
  );

  // 2. Calculate ESI (Employee: 0.75%, Employer: 3.25%)
  // If HR marked ESI eligible, ensure ESI is calculated on gross salary
  const employeeEsi = statutory.esi_eligible
    ? (initialRow.esic_emp > 0
        ? initialRow.esic_emp
        : Math.round(initialRow.gross_salary * 0.0075))
    : 0;

  const employerEsi = statutory.esi_eligible
    ? (initialRow.esic_empr > 0
        ? initialRow.esic_empr
        : Math.round(initialRow.gross_salary * 0.0325))
    : 0;

  // 3. Calculate TDS (Income Tax withholding under New Tax Regime)
  let monthlyTds = 0;
  let annualTds = 0;
  let tdsNote = "TDS marked as not applicable at the offer stage.";

  if (statutory.tds_eligible) {
    const annualGross = initialRow.gross_salary * 12;
    const standardDeduction = 75000;
    const taxableIncome = Math.max(0, annualGross - standardDeduction);

    if (taxableIncome <= 700000) {
      monthlyTds = 0;
      annualTds = 0;
      tdsNote =
        "TDS applicable, but estimated tax is ₹0 due to Section 87A rebate (taxable income ≤ ₹7,00,000).";
    } else {
      let tax = 0;
      if (taxableIncome > 1500000) {
        tax += (taxableIncome - 1500000) * 0.3;
        tax += 300000 * 0.2;
        tax += 300000 * 0.15;
        tax += 300000 * 0.1;
        tax += 300000 * 0.05;
      } else if (taxableIncome > 1200000) {
        tax += (taxableIncome - 1200000) * 0.2;
        tax += 300000 * 0.15;
        tax += 300000 * 0.1;
        tax += 300000 * 0.05;
      } else if (taxableIncome > 900000) {
        tax += (taxableIncome - 900000) * 0.15;
        tax += 300000 * 0.1;
        tax += 300000 * 0.05;
      } else if (taxableIncome > 600000) {
        tax += (taxableIncome - 600000) * 0.1;
        tax += 300000 * 0.05;
      } else if (taxableIncome > 300000) {
        tax += (taxableIncome - 300000) * 0.05;
      }

      const cess = tax * 0.04;
      annualTds = Math.round(tax + cess);
      monthlyTds = Math.round(annualTds / 12);
      tdsNote =
        "Calculated based on New Tax Regime slabs (with standard deduction and 4% cess).";
    }
  }

  // 4. Recalculate payroll with the computed TDS adjustment
  const row = calculateMasterPayrollRow(
    employee,
    30,
    0,
    {
      lopDays: 0,
      incentive: 0,
      arrears: 0,
      advance: 0,
      tds: monthlyTds,
      recoverPendingStatutory: false,
    },
    null,
    {
      pf: 0,
      esi: 0,
    },
    30
  );

  const annualize = (monthlyAmount: number): number =>
    Math.round(monthlyAmount * 12);

  const earnings: OfferSalaryLine[] = [
    {
      label: "Basic Salary",
      monthlyAmount: row.basic,
      annualAmount: annualize(row.basic),
    },
    {
      label: "House Rent Allowance (HRA)",
      monthlyAmount: row.hra,
      annualAmount: annualize(row.hra),
    },
    {
      label: "Conveyance Allowance",
      monthlyAmount: row.conveyance,
      annualAmount: annualize(row.conveyance),
    },
    {
      label: "Medical Allowance",
      monthlyAmount: row.medical_allowance,
      annualAmount: annualize(row.medical_allowance),
    },
    {
      label: "Leave Travel Allowance",
      monthlyAmount: row.leave_travel_allowance,
      annualAmount: annualize(row.leave_travel_allowance),
    },
    {
      label: "Special Allowance",
      monthlyAmount: row.special_allowance,
      annualAmount: annualize(row.special_allowance),
    },
  ];

  const employerContributions: OfferEmployerContribution[] = [
    {
      label: "Employer ESI",
      monthlyAmount: employerEsi,
      annualAmount: annualize(employerEsi),
      includedInCtc: false,
    },
    {
      label: "PF Administration Charges",
      monthlyAmount: row.pf_admin,
      annualAmount: annualize(row.pf_admin),
      includedInCtc: false,
    },
  ];

  const employeeDeductions: OfferEmployeeDeduction[] = [
    {
      label: "Employee Provident Fund",
      monthlyAmount: row.epf,
      annualAmount: annualize(row.epf),
    },
    {
      label: "Employee ESI",
      monthlyAmount: employeeEsi,
      annualAmount: annualize(employeeEsi),
    },
    {
      label: "Professional Tax",
      monthlyAmount: row.pt,
      annualAmount: annualize(row.pt),
    },
    {
      label: "Tax Deducted at Source (TDS)",
      monthlyAmount: monthlyTds,
      annualAmount: annualTds,
      note: tdsNote,
    },
  ];

  const totalMonthlyDeductions =
    row.epf + employeeEsi + row.pt + monthlyTds;
  const estimatedMonthlyTakeHome = Math.max(
    0,
    row.gross_salary - totalMonthlyDeductions
  );

  const takeHomeNote =
    statutory.tds_eligible && monthlyTds > 0
      ? "Estimated full-month take-home after standard PF, ESI, PT, and TDS income tax withholding. Actual payroll may vary based on attendance, declarations, and other adjustments."
      : "Estimated full-month take-home using standard payroll calculations, assuming no LOP, advance, arrears, incentive, or other adjustments. Actual payroll may vary.";

  return {
    annualCtc,
    monthlyCtc: row.ctc,
    monthlyGross: row.gross_salary,
    earnings,
    employerContributions,
    employeeDeductions,
    estimatedMonthlyTakeHome,
    takeHomeNote,
  };
}

// ============================================================
// POST: GENERATE AND SAVE OFFER LETTER ONLY
// ============================================================

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  let uploadedPublicId: string | null = null;
  let documentSaved = false;

  try {
    const auth = await authorizeHr();

    if (!auth.ok) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const { id } = await context.params;

    if (!uuidPattern.test(id)) {
      return NextResponse.json(
        { error: "Invalid candidate ID." },
        { status: 400 }
      );
    }

    type OfferCandidate = {
      id: string;
      first_name: string;
      last_name: string;
      personal_email: string | null;
      designation: string | null;
      annual_ctc: number | null;
      status: string;
      gender: string | null;
      department: string | null;
      employment_type: string | null;
      work_location: string | null;
      experience_level: string | null;
      total_experience_years: number | null;
      total_experience_months: number | null;
      pf_eligible: boolean | null;
      esi_eligible: boolean | null;
      pt_eligible: boolean | null;
      tds_eligible: boolean | null;
      joining_date: string | null;
    };

    const { data: candidateData, error: candidateError } =
      await auth.admin
        .from("joining_candidates")
        .select(
          "id, first_name, last_name, personal_email, designation, annual_ctc, status, gender, department, employment_type, work_location, experience_level, total_experience_years, total_experience_months, pf_eligible, esi_eligible, pt_eligible, tds_eligible, joining_date"
        )
        .eq("id", id)
        .maybeSingle();

    if (candidateError) throw candidateError;

    const candidate =
      candidateData as unknown as OfferCandidate | null;

    if (!candidate) {
      return NextResponse.json(
        { error: "Joining candidate not found." },
        { status: 404 }
      );
    }

    const annualCtc = Number(candidate.annual_ctc);
    if ( candidate.annual_ctc === null || !Number.isFinite(annualCtc) || annualCtc < 0) 
    {
      return NextResponse.json(
        { error: "Please enter a valid annual CTC." },
        { status: 400 }
      );
    }

    if (
      !candidate.gender ||
      !allowedGenders.includes(candidate.gender) ||
      !candidate.department?.trim() ||
      !candidate.designation?.trim() ||
      !candidate.employment_type ||
      !allowedEmploymentTypes.includes(candidate.employment_type) ||
      !candidate.work_location?.trim()
    ) {
      return NextResponse.json(
        {
          error:
            "Complete gender, designation, department, employment type and work location before generating the offer.",
        },
        { status: 400 }
      );
    }

    if (!["selected", "offer_sent"].includes(candidate.status)) {
      return NextResponse.json(
        {
          error:
            "An offer cannot be generated for the candidate's current status.",
        },
        { status: 409 }
      );
    }

    if (
      !candidate.experience_level ||
      !allowedExperienceLevels.includes(candidate.experience_level)
    ) {
      return NextResponse.json(
        { error: "Please select the candidate's experience level." },
        { status: 400 }
      );
    }

    const experienceYears = Number(
      candidate.total_experience_years ?? 0
    );

    const experienceMonths = Number(
      candidate.total_experience_months ?? 0
    );

    if (
      !Number.isInteger(experienceYears) ||
      experienceYears < 0 ||
      experienceYears > 50 ||
      !Number.isInteger(experienceMonths) ||
      experienceMonths < 0 ||
      experienceMonths > 11
    ) {
      return NextResponse.json(
        { error: "Candidate experience details are invalid." },
        { status: 400 }
      );
    }

    if (
      candidate.experience_level === "fresher" &&
      (experienceYears !== 0 || experienceMonths !== 0)
    ) {
      return NextResponse.json(
        { error: "A fresher must have zero experience." },
        { status: 400 }
      );
    }

    if (
      candidate.experience_level === "experienced" &&
      experienceYears === 0 &&
      experienceMonths === 0
    ) {
      return NextResponse.json(
        { error: "Enter the candidate's total experience." },
        { status: 400 }
      );
    }

    const statutory = validateCandidateStatutory(
      candidate as unknown as Record<string, unknown>
    );

    if (!statutory.ok) {
      return NextResponse.json(
        { error: statutory.error },
        { status: 400 }
      );
    }

    // Email is deliberately not required during PDF generation.

    // Get next offer version.
    const { data: previousDocuments, error: versionError } =
      await auth.admin
        .from("joining_documents")
        .select("version")
        .eq("candidate_id", id)
        .eq("document_type", "offer_letter")
        .order("version", { ascending: false })
        .limit(1);

    if (versionError) throw versionError;

    const version =
      (previousDocuments?.[0]?.version ?? 0) + 1;

    // Build salary breakdown for the immutable offer snapshot.
    // For unpaid internships, this will contain zero salary components.
    const salaryBreakdown = buildOfferSalaryBreakdown(
      {
        id: candidate.id,
        first_name: candidate.first_name,
        last_name: candidate.last_name,
        designation: candidate.designation!,
        department: candidate.department!,
        annual_ctc: candidate.annual_ctc,
      },
      statutory.data
    );

    // Generate the appropriate PDF template.
    const pdf = annualCtc === 0 ? await generateInternshipOfferLetterPdf({
            firstName: candidate.first_name,
            lastName: candidate.last_name,
            gender: candidate.gender,
            personalEmail: candidate.personal_email,
            designation: candidate.designation!,
            candidateId: candidate.id,
            department: candidate.department!,
            workLocation: candidate.work_location!,
            joiningDate: candidate.joining_date,
          }) : await generateOfferLetterPdf({
            firstName: candidate.first_name,
            lastName: candidate.last_name,
            gender: candidate.gender,
            personalEmail: candidate.personal_email,
            designation: candidate.designation!,
            annualCtc,
            candidateId: candidate.id,
            department: candidate.department!,
            employmentType: candidate.employment_type!,
            workLocation: candidate.work_location!,
            joiningDate: candidate.joining_date,
            pfEligible: statutory.data.pf_eligible,
            esiEligible: statutory.data.esi_eligible,
            ptEligible: statutory.data.pt_eligible,
            tdsEligible: statutory.data.tds_eligible,
            salaryBreakdown,
          });

    // Upload privately.
    const publicId =
      `teens-hr/joining-offers/${candidate.id}/offer-v${version}`;

    const uploaded = await uploadPrivatePdf(pdf, publicId);
    uploadedPublicId = uploaded.public_id;

    // Prepare revision.
    const {
      data: prepareResult,
      error: prepareError,
    } = await auth.admin.rpc("prepare_joining_offer_revision", {
      p_candidate_id: candidate.id,
    });

    if (prepareError) throw prepareError;

    if (!prepareResult || prepareResult.success !== true) {
      throw new Error(
        prepareResult?.error ||
          "Unable to prepare this offer revision."
      );
    }

    // Immutable offer snapshot.
    const offerSnapshot = {
      schema_version: 1,
      currency: "INR",
      candidate: {
        id: candidate.id,
        first_name: candidate.first_name,
        last_name: candidate.last_name,
        designation: candidate.designation,
        department: candidate.department,
        employment_type: candidate.employment_type,
        work_location: candidate.work_location,
        experience_level: candidate.experience_level,
        total_experience_years: experienceYears,
        total_experience_months: experienceMonths,
      },
      compensation: salaryBreakdown,
      statutory: {
        pf_eligible: statutory.data.pf_eligible,
        esi_eligible: statutory.data.esi_eligible,
        pt_eligible: statutory.data.pt_eligible,
        tds_eligible: statutory.data.tds_eligible,
      },
    };

    const {
      data: documentRecord,
      error: insertError,
    } = await auth.admin
      .from("joining_documents")
      .insert({
        candidate_id: candidate.id,
        document_type: "offer_letter",
        version,
        storage_path: uploaded.public_id,
        created_by: auth.user.id,
        offer_snapshot: offerSnapshot,
      })
      .select(
        "id, candidate_id, document_type, version, generated_at"
      )
      .single();

    if (insertError) throw insertError;

    documentSaved = true;
    uploadedPublicId = null;

    return NextResponse.json(
      {
        message:
          "Offer letter generated successfully. You can preview it or send it by email.",
        document: documentRecord,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[Joining Offer] Generation failed:", error);

    if (uploadedPublicId && !documentSaved) {
      try {
        await cloudinary.uploader.destroy(uploadedPublicId, {
          resource_type: "raw",
          type: "authenticated",
        });
      } catch (cleanupError) {
        console.error(
          "[Joining Offer] Cloudinary cleanup failed:",
          cleanupError
        );
      }
    }

    return NextResponse.json(
      { error: "Failed to generate the offer letter." },
      { status: 500 }
    );
  }
}

