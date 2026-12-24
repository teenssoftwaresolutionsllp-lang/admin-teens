"use client";

import { showAppConfirm } from "@/lib/app-dialog";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useId,
} from "react";
import Image from "next/image";
import indianStates from "@/data/state-drop-down.json";
import countryPhoneCodesData from "@/data/phone-code.json";

/* ============================================================================
   TYPES
   ============================================================================ */

type Candidate = {
  firstName: string;
  lastName: string;
  email: string;
  designation: string;
  joiningDate: string | null;
  department: string;
  employmentType: string;
  experienceLevel: string;
  totalExperienceYears: number;
  totalExperienceMonths: number;
};

type Contact = {
  name: string;
  relation: string;
  countryCode: string;
  phone: string;
};

type EmploymentHistoryItem = {
  id: string;
  previousCompanyName: string;
  previousDesignation: string;
  employmentStartDate: string;
  employmentEndDate: string;
  referencePersonName: string;
  referencePersonDesignation: string;
  referenceCountryCode: string;
  referenceContactNumber: string;
  referenceOfficialEmail: string;
  reasonForLeaving: string;
  lastDrawnAnnualCtc: string;
};

type OnboardingData = {
  personalDetails?: unknown;
  addressDetails?: unknown;
  bankDetails?: unknown;
  educationDetails?: unknown;
  identityDetails?: {
    uanNumber?: unknown;
    [key: string]: unknown;
  };
  previousEmploymentDetails?: {
    uanNumber?: unknown;
    employmentHistory?: unknown;
    previousCompanyName?: unknown;
    previousDesignation?: unknown;
    employmentStartDate?: unknown;
    employmentEndDate?: unknown;
    referencePersonName?: unknown;
    referencePersonDesignation?: unknown;
    referenceCountryCode?: unknown;
    referenceContactNumber?: unknown;
    referenceOfficialEmail?: unknown;
  };
  emergencyContacts?: unknown;
};

type EducationDetails = {
  highestQualification: string;
  course: string;
  specialization: string;
  institution: string;
  university: string;
  yearOfPassing: string;
  percentageOrCgpa: string;

  tenthSchoolName: string;
  tenthBoard: string;
  tenthYearOfPassing: string;
  tenthResultType: string;
  tenthResult: string;
  tenthResultTotal: string;

  twelfthInstitution: string;
  twelfthBoard: string;
  twelfthStream: string;
  twelfthYearOfPassing: string;
  twelfthResultType: string;
  twelfthResult: string;
  twelfthResultTotal: string;

  diplomaInstitution: string;
  diplomaAuthority: string;
  diplomaCourse: string;
  diplomaSpecialization: string;
  diplomaYearOfPassing: string;
  diplomaResultType: string;
  diplomaResult: string;
  diplomaResultTotal: string;

  graduationInstitution: string;
  graduationUniversity: string;
  graduationCourse: string;
  graduationSpecialization: string;
  graduationYearOfPassing: string;
  graduationResultType: string;
  graduationResult: string;
  graduationResultTotal: string;

  postGraduationInstitution: string;
  postGraduationUniversity: string;
  postGraduationCourse: string;
  postGraduationSpecialization: string;
  postGraduationYearOfPassing: string;
  postGraduationResultType: string;
  postGraduationResult: string;
  postGraduationResultTotal: string;

  otherQualification: string;
  otherInstitution: string;
  otherAuthority: string;
  otherYearOfPassing: string;
  otherResultType: string;
  otherResult: string;
  otherResultTotal: string;
};

type FormValues = {
  personalDetails: {
    nameAsPerAadhaar: string;
    gender: string;
    motherFullName: string;
    fatherFullName: string;
    nomineeFullName: string;
    nomineeRelationship: string;
    mobileCountryCode: string;
    mobileNumber: string;
    dateOfBirth: string;
    bloodGroup: string;
    maritalStatus: string;
  };

  addressDetails: {
    permanentAddress: string;
    permanentCity: string;
    permanentState: string;
    permanentPincode: string;
    temporaryAddress: string;
    temporaryCity: string;
    temporaryState: string;
    temporaryPincode: string;
  };

  bankDetails: {
    accountHolderName: string;
    bankName: string;
    bankAccountNumber: string;
    bankIfsc: string;
  };

  educationDetails: EducationDetails;

  identityDetails: {
    aadhaarNumber: string;
    panNumber: string;
    passportNumber: string;
    drivingLicenseNumber: string;
    uanNumber: string;
  };

  previousEmploymentDetails: {
    uanNumber: string;
    employmentHistory: EmploymentHistoryItem[];
  };

  emergencyContacts: Contact[];
};

type OnboardingDocument = {
  id: string;
  document_type: string;
  employment_record_id: string | null;
  version: number;
  original_file_name: string;
  mime_type: string;
  file_size_bytes: number;
  verification_status: string;
  uploaded_at: string;
  reviewed_at: string | null;
};

type CorrectionItem = {
  type: "section" | "document";
  key: string;
  label: string;
  documentType: string | null;
  documentId: string | null;
  employmentRecordId: string | null;
  fileName: string | null;
  instruction: string;
};

type HasDocument = (
  documentType: string,
  employmentRecordId?: string
) => boolean;

type StepKey =
  | "personal"
  | "emergency"
  | "address"
  | "bank"
  | "identity"
  | "education"
  | "employment"
  | "review";

type Intermediate = "12th" | "Diploma";

type EduPrefix =
  | "tenth"
  | "twelfth"
  | "diploma"
  | "graduation"
  | "postGraduation"
  | "other";

/* ============================================================================
   CONSTANTS
   ============================================================================ */

const MAX_EMPLOYERS = 20;

const RELATIONSHIPS = ["Father", "Mother", "Spouse", "Brother", "Sister", "Son", "Daughter", "Guardian", "Friend", "Other"];

const PHONE_COUNTRY_CODES = countryPhoneCodesData.countries;

const STATES: string[] = indianStates.states;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ALL_STEPS: Array<{ key: StepKey; title: string }> = [
  { key: "personal", title: "Personal & Emergency" },
  // { key: "emergency", title: "Emergency Contacts" },
  { key: "address", title: "Address" },
  { key: "bank", title: "Bank" },
  { key: "identity", title: "Identity" },
  { key: "education", title: "Education" },
  { key: "employment", title: "Employment" },
  { key: "review", title: "Review & Submit" },
];

const CURRENT_YEAR = new Date().getFullYear();

// MINIMUM gaps (in years) between passing years. Gap years are allowed;
// finishing earlier than these minimums is rejected. Adjust to your policy
// (for example set pgAfterUg to 1 if you accept one-year PG programmes).
const MIN_GAP_YEARS = {
  minAgeAtTenth: 14,
  twelfthAfterTenth: 2,
  diplomaAfterTenth: 3,
  ugAfterTwelfth: 3,
  ugAfterDiploma: 3, // lateral-entry B.Tech / B.E. after a diploma takes 3 years
  pgAfterUg: 2,
};

const EXPERIENCE_DOCUMENTS = [
  { type: "experience_document", label: "Experience Letter / Certificate", required: true },
  { type: "relieving_letter", label: "Relieving Letter", required: true },
  { type: "previous_joining_letter", label: "Previous Company Joining Letter", required: true },
  { type: "payslip_1", label: "Payslip 1", required: false },
  { type: "payslip_2", label: "Payslip 2", required: false },
  { type: "payslip_3", label: "Payslip 3", required: false },
  { type: "payslip_4", label: "Payslip 4", required: false },
  { type: "payslip_5", label: "Payslip 5", required: false },
  { type: "payslip_6", label: "Payslip 6", required: false },
  { type: "salary_hike_letter", label: "Salary Hike / Increment Letter", required: true },
  { type: "bank_statement", label: "Bank Statements", required: true },
  { type: "form_16", label: "Form 16", required: true },
  { type: "appraisal_letter", label: "Appraisal Letter (Optional)", required: false },
] as const;

/* ============================================================================
   EMPTY VALUES
   ============================================================================ */

function createEmptyEmployment(): EmploymentHistoryItem {
  return {
    id: crypto.randomUUID(),
    previousCompanyName: "",
    previousDesignation: "",
    employmentStartDate: "",
    employmentEndDate: "",
    referencePersonName: "",
    referencePersonDesignation: "",
    referenceCountryCode: "+91",
    referenceContactNumber: "",
    referenceOfficialEmail: "",
    reasonForLeaving: "",
    lastDrawnAnnualCtc: "",
  };
}

function emptyEducation(): EducationDetails {
  return {
    highestQualification: "",
    course: "",
    specialization: "",
    institution: "",
    university: "",
    yearOfPassing: "",
    percentageOrCgpa: "",

    tenthSchoolName: "",
    tenthBoard: "",
    tenthYearOfPassing: "",
    tenthResultType: "",
    tenthResult: "",
    tenthResultTotal: "",

    twelfthInstitution: "",
    twelfthBoard: "",
    twelfthStream: "",
    twelfthYearOfPassing: "",
    twelfthResultType: "",
    twelfthResult: "",
    twelfthResultTotal: "",

    diplomaInstitution: "",
    diplomaAuthority: "",
    diplomaCourse: "",
    diplomaSpecialization: "",
    diplomaYearOfPassing: "",
    diplomaResultType: "",
    diplomaResult: "",
    diplomaResultTotal: "",

    graduationInstitution: "",
    graduationUniversity: "",
    graduationCourse: "",
    graduationSpecialization: "",
    graduationYearOfPassing: "",
    graduationResultType: "",
    graduationResult: "",
    graduationResultTotal: "",

    postGraduationInstitution: "",
    postGraduationUniversity: "",
    postGraduationCourse: "",
    postGraduationSpecialization: "",
    postGraduationYearOfPassing: "",
    postGraduationResultType: "",
    postGraduationResult: "",
    postGraduationResultTotal: "",

    otherQualification: "",
    otherInstitution: "",
    otherAuthority: "",
    otherYearOfPassing: "",
    otherResultType: "",
    otherResult: "",
    otherResultTotal: "",
  };
}

function emptyForm(): FormValues {
  return {
    personalDetails: {
      nameAsPerAadhaar: "",
      gender: "",
      motherFullName: "",
      fatherFullName: "",
      nomineeFullName: "",
      nomineeRelationship: "",
      mobileCountryCode: "+91",
      mobileNumber: "",
      dateOfBirth: "",
      bloodGroup: "",
      maritalStatus: "",
    },

    addressDetails: {
      permanentAddress: "",
      permanentCity: "",
      permanentState: "",
      permanentPincode: "",
      temporaryAddress: "",
      temporaryCity: "",
      temporaryState: "",
      temporaryPincode: "",
    },

    bankDetails: {
      accountHolderName: "",
      bankName: "",
      bankAccountNumber: "",
      bankIfsc: "",
    },

    educationDetails: emptyEducation(),

    identityDetails: {
      aadhaarNumber: "",
      panNumber: "",
      passportNumber: "",
      drivingLicenseNumber: "",
      uanNumber: "",
    },

    previousEmploymentDetails: {
      uanNumber: "",
      employmentHistory: [],
    },

    emergencyContacts: [{ name: "", relation: "", countryCode: "+91", phone: "" }],
  };
}

/* ============================================================================
   DATE / NUMBER HELPERS
   ============================================================================ */

function todayISO(): string {
  // The en-CA locale formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addYearsISO(iso: string, years: number): string {
  const [y, m, d] = iso.split("-");
  return `${Number(y) + years}-${m}-${d}`;
}

function getAge(dob: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;

  const parsed = new Date(`${dob}T00:00:00.000Z`);

  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== dob
  ) {
    return null;
  }

  const [ty, tm, td] = todayISO().split("-").map(Number);
  let age = ty - parsed.getUTCFullYear();

  if (
    tm < parsed.getUTCMonth() + 1 ||
    (tm === parsed.getUTCMonth() + 1 && td < parsed.getUTCDate())
  ) {
    age--;
  }

  return age;
}

function isValidYear(value: string): boolean {
  return (
    /^\d{4}$/.test(value.trim()) &&
    Number(value) >= 1960 &&
    Number(value) <= CURRENT_YEAR
  );
}

function sanitizeDecimal(value: string): string {
  return value
    .replace(/[^\d.]/g, "")
    .replace(/(\..*)\./g, "$1")
    .slice(0, 6);
}

/* ----------------------------- text & contact rules ----------------------------- */

/** "john smith" -> "John Smith" (also after - . and '). Used for person names, cities, states. */
function toTitleCase(value: string): string {
  return value
    .replace(/^\s+/, "")
    .replace(/\s{2,}/g, " ")
    .replace(/(^|[\s\-'.])([a-z])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** Only the very first letter is capitalised (company, institution, designation, address...). */
function capitalizeFirst(value: string): string {
  const trimmed = value.replace(/^\s+/, "").replace(/\s{2,}/g, " ");
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function isValidPersonName(value: string): boolean {
  const v = value.trim();
  return /^[A-Za-z][A-Za-z .'-]{1,149}$/.test(v) && !/(^|[\s\-.])[a-z]/.test(v);
}

const TITLE_CASE_FIELDS = new Set([
  "nameAsPerAadhaar",
  "motherFullName",
  "fatherFullName",
  "nomineeFullName",
  "nomineeRelationship",
  "accountHolderName",
  "temporaryCity",
  "temporaryState",
  "permanentCity",
  "permanentState",
]);

const CAPITALIZE_FIRST_FIELDS = new Set([
  "temporaryAddress",
  "permanentAddress",
  "bankName",
  "tenthSchoolName",
  "twelfthInstitution",
  "twelfthStream",
  "diplomaCourse",
  "diplomaAuthority",
  "diplomaInstitution",
  "diplomaSpecialization",
  "graduationInstitution",
  "graduationUniversity",
  "graduationCourse",
  "graduationSpecialization",
  "postGraduationInstitution",
  "postGraduationUniversity",
  "postGraduationCourse",
  "postGraduationSpecialization",
  "otherQualification",
  "otherInstitution",
  "otherAuthority",
]);

function formatTextField(field: string, value: string): string {
  if (TITLE_CASE_FIELDS.has(field)) return toTitleCase(value);
  if (CAPITALIZE_FIRST_FIELDS.has(field)) return capitalizeFirst(value);
  return value;
}

/**
 * Returns null when the number is acceptable, otherwise a short reason.
 * India (+91): 10 digits starting 6-9. Other countries: 7-10 digits.
 * Obvious fakes (all same digit, 1234567890, 9876543210) are rejected.
 */
function validatePhone(countryCode: string, number: string): string | null {
  const digits = number.trim();

  if (!/^\d+$/.test(digits)) return "must contain digits only";
  if (/^(\d)\1+$/.test(digits)) return "is not a valid number";

  const step = (offset: number) =>
    digits.split("").every(
      (d, i) => i === 0 || (Number(d) - Number(digits[i - 1]) + 10) % 10 === offset
    );

  if (digits.length >= 7 && (step(1) || step(9))) return "is not a valid number";

  if ((countryCode || "+91") === "+91") {
    if (!/^[6-9]\d{9}$/.test(digits)) {
      return "must be a valid 10-digit Indian mobile number starting with 6, 7, 8 or 9";
    }
    return null;
  }

  if (digits.length < 7 || digits.length > 10) return "must be 7 to 10 digits";
  return null;
}

function isValidEmail(email: string): boolean {
  const e = email.trim();

  return (
    e.length <= 254 &&
    !e.includes("..") &&
    !e.startsWith(".") &&
    !e.includes(".@") &&
    /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(e)
  );
}


const PERSONAL_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.in",
  "yahoo.co.in",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "rediffmail.com",
  "icloud.com",
  "proton.me",
  "protonmail.com",
]);

/* Aadhaar numbers carry a Verhoeff check digit; this catches typing mistakes. */
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

function isValidAadhaarChecksum(value: string): boolean {
  const digits = value.split("").reverse().map(Number);
  let c = 0;

  for (let i = 0; i < digits.length; i++) {
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][digits[i]]];
  }

  return c === 0;
}

function toUtc(iso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const value = Date.UTC(y, m - 1, d);
  return Number.isNaN(value) ? null : value;
}

function totalPreviousMonths(
  employmentHistory: { employmentStartDate: string; employmentEndDate: string }[]
): number {
  let totalMonths = 0;

  for (const employment of employmentHistory) {
    const start = toUtc(employment.employmentStartDate);
    const end = toUtc(employment.employmentEndDate);

    if (start === null || end === null || end < start) continue;

    const [sy, sm, sd] = employment.employmentStartDate.split("-").map(Number);
    const [ey, em, ed] = employment.employmentEndDate.split("-").map(Number);

    let months = (ey - sy) * 12 + (em - sm);
    if (ed < sd) months--;

    totalMonths += Math.max(0, months);
  }

  return totalMonths;
}

function formatMonths(totalMonths: number): string {
  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;

  return `${years} ${years === 1 ? "Year" : "Years"} ${months} ${
    months === 1 ? "Month" : "Months"
  }`;
}

type FormWarning = { step: StepKey; text: string };

/** Non-blocking warnings: shown to the candidate but they do not stop submission. */
function collectWarnings(
  form: FormValues,
  hasDoc: HasDocument,
  hrExperienceMonths: number
): FormWarning[] {
  const out: FormWarning[] = [];
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

  const aadhaarName = norm(form.personalDetails.nameAsPerAadhaar);
  const bankName = norm(form.bankDetails.accountHolderName);

  if (
    aadhaarName &&
    bankName &&
    aadhaarName !== bankName &&
    !aadhaarName.includes(bankName) &&
    !bankName.includes(aadhaarName)
  ) {
    out.push({
      step: "bank",
      text: "Your bank account name does not match your Aadhaar name. Salary or PF processing can be delayed if the names differ.",
    });
  }

  if (form.identityDetails.passportNumber.trim() && !hasDoc("passport")) {
    out.push({
      step: "identity",
      text: "You entered a passport number but have not uploaded the passport document.",
    });
  }

  if (form.identityDetails.drivingLicenseNumber.trim() && !hasDoc("driving_license")) {
    out.push({
      step: "identity",
      text: "You entered a driving licence number but have not uploaded the licence document.",
    });
  }

  const history = form.previousEmploymentDetails.employmentHistory;

  history.forEach((emp, index) => {
    const domain = emp.referenceOfficialEmail.trim().toLowerCase().split("@")[1];

    if (domain && PERSONAL_EMAIL_DOMAINS.has(domain)) {
      out.push({
        step: "employment",
        text: `The Reference Official Email for Previous Employer ${index + 1} looks like a personal address (${domain}). Please use the reference person's company email if you can.`,
      });
    }
  });

  if (history.length > 0) {
    if (hrExperienceMonths > 0) {
      const entered = totalPreviousMonths(history);

      if (Math.abs(entered - hrExperienceMonths) > 2) {
        out.push({
          step: "employment",
          text: `The experience calculated from your employers (${formatMonths(entered)}) differs from the experience recorded by HR (${formatMonths(hrExperienceMonths)}). Please check your employment dates.`,
        });
      }
    }

    const sorted = history
      .filter(
        (h) => toUtc(h.employmentStartDate) !== null && toUtc(h.employmentEndDate) !== null
      )
      .map((h, i) => ({ ...h, i }))
      .sort((a, b) => a.employmentStartDate.localeCompare(b.employmentStartDate));

    let latest = sorted[0];

    for (let k = 1; k < sorted.length; k++) {
      const gapDays = Math.round(
        ((toUtc(sorted[k].employmentStartDate) as number) -
          (toUtc(latest.employmentEndDate) as number)) /
          86400000
      );

      if (gapDays > 90) {
        out.push({
          step: "employment",
          text: `There is a gap of about ${Math.round(gapDays / 30)} months between two of your employers. HR may ask you to explain it.`,
        });
      }

      if (sorted[k].employmentEndDate > latest.employmentEndDate) latest = sorted[k];
    }
  }

  return out;
}

/* ============================================================================
   VALIDATION
   ============================================================================ */

/**
 * Percentage -> single value 0-100
 * CGPA       -> value not greater than the selected scale
 * Grade      -> free text
 */
function validateResult(
  label: string,
  type: string,
  result: string,
  total: string
): string | null {
  if (!type.trim()) return `Please select the Result Type for ${label}.`;

  const value = Number(result);

  if (type === "Percentage") {
    if (!result.trim() || !Number.isFinite(value) || value <= 0 || value > 100) {
      return `Please enter a valid percentage (0–100) for ${label}.`;
    }
    return null;
  }

  if (type === "CGPA") {
    const scale = Number(total);

    if (!total.trim() || ![4, 5, 7, 10].includes(scale)) {
      return `Please select the CGPA scale (4, 5, 7 or 10) for ${label}.`;
    }

    if (!result.trim() || !Number.isFinite(value) || value <= 0 || value > scale) {
      return `CGPA for ${label} must be greater than 0 and not more than ${scale}.`;
    }
    return null;
  }

  if (type === "Grade") {
    if (!result.trim()) return `Please enter the grade for ${label}.`;
    return null;
  }

  return `Please select a valid Result Type for ${label}.`;
}

function checkLevel(opts: {
  label: string;
  fields: Array<[string, string]>;
  year: string;
  result: [string, string, string];
  afterYear?: number;
  minGap?: number;
  afterLabel?: string;
}): string | null {
  for (const [fieldLabel, value] of opts.fields) {
    if (!value.trim()) return `Please complete ${fieldLabel} in ${opts.label}.`;
  }

  if (!isValidYear(opts.year)) {
    return `Please enter a valid Year of Passing (1960–${CURRENT_YEAR}) in ${opts.label}.`;
  }

  if (opts.afterYear && opts.minGap !== undefined) {
    const year = Number(opts.year);

    if (year - opts.afterYear < opts.minGap) {
      return opts.minGap === 0
        ? `${opts.label}: Year of Passing (${year}) cannot be earlier than ${opts.afterLabel} (${opts.afterYear}).`
        : `${opts.label}: Year of Passing (${year}) must be at least ${opts.minGap} years after ${opts.afterLabel} (${opts.afterYear}).`;
    }
  }

  return validateResult(opts.label, ...opts.result);
}

function validatePersonal(
  form: FormValues,
  hasDoc: HasDocument
): string | null {
  const p = form.personalDetails;
  const nameRe = { test: (s: string) => isValidPersonName(s) };

  if (!nameRe.test(p.nameAsPerAadhaar.trim())) {
    return "Please enter your full name as per Aadhaar (letters only, first letter of each word in capitals).";
  }
  if (!p.gender.trim()) return "Please select your gender.";

  if (!p.dateOfBirth) return "Please enter your Date of Birth.";

  const age = getAge(p.dateOfBirth);
  if (age === null) return "Please enter a valid Date of Birth.";
  if (age < 18) return "You must be at least 18 years old to submit onboarding.";
  if (age > 70) return "Please check your Date of Birth.";

  const mobileError = validatePhone(p.mobileCountryCode || "+91", p.mobileNumber);
  if (mobileError) return `Please enter a valid Mobile Number: it ${mobileError}.`;

  if (!nameRe.test(p.motherFullName.trim())) return "Please enter your Mother's Full Name.";
  if (!nameRe.test(p.fatherFullName.trim())) return "Please enter your Father's Full Name.";
  if (!nameRe.test(p.nomineeFullName.trim())) return "Please enter your Nominee Full Name.";
  if (!p.nomineeRelationship.trim()) return "Please enter your Nominee's relationship to you.";
  if (!p.maritalStatus.trim()) return "Please select your Marital Status.";

  if (!hasDoc("passport_photo")) {
    return "Please upload your mandatory Passport-size Photograph.";
  }

  return null;
}

function validateEmergency(form: FormValues): string | null {
  const complete = form.emergencyContacts.filter(
    (c) => c.name.trim() && c.relation.trim() && c.phone.trim()
  );

  if (complete.length === 0) {
    return "Please add at least one emergency contact with Name, Relationship and Phone.";
  }

  const own = `${form.personalDetails.mobileCountryCode || "+91"}${form.personalDetails.mobileNumber.trim()}`;
  const seen = new Set<string>();

  for (let i = 0; i < form.emergencyContacts.length; i++) {
    const c = form.emergencyContacts[i];
    const n = i + 1;

    if (!c.name.trim() && !c.relation.trim() && !c.phone.trim()) continue;

    if (!c.name.trim() || !c.relation.trim() || !c.phone.trim()) {
      return `Please complete Name, Relationship and Phone for Emergency Contact ${n}.`;
    }

    if (!isValidPersonName(c.name)) {
      return `Please enter a valid name for Emergency Contact ${n} (letters only, first letter of each word in capitals).`;
    }

    if (!/^[A-Z][A-Za-z .'\/-]{1,59}$/.test(c.relation.trim())) {
      return `Please enter a valid relationship for Emergency Contact ${n} (letters only, starting with a capital letter).`;
    }

    const phoneError = validatePhone(c.countryCode || "+91", c.phone);
    if (phoneError) return `Emergency Contact ${n}: the phone number ${phoneError}.`;

    const full = `${c.countryCode || "+91"}${c.phone.trim()}`;

    if (full === own) {
      return `Emergency Contact ${n} cannot have the same phone number as your own mobile number.`;
    }
    if (seen.has(full)) {
      return "Each emergency contact must have a different phone number.";
    }

    seen.add(full);
  }

  return null;
}

function validateAddress(form: FormValues): string | null {
  const a = form.addressDetails;

  const groups: Array<[string, string, string, string, string]> = [
    ["Temporary", a.temporaryAddress, a.temporaryCity, a.temporaryState, a.temporaryPincode],
    ["Permanent", a.permanentAddress, a.permanentCity, a.permanentState, a.permanentPincode],
  ];

  for (const [name, address, city, state, pin] of groups) {
    if (address.trim().length < 5) return `Please enter your ${name} Address.`;
    if (!city.trim()) return `Please enter ${name} City.`;
    if (!state.trim()) {
      if (!STATES.includes(state.trim())) return `Please select a valid ${name} State.`;
      return `Please enter ${name} State.`;
    }
    if (!/^[1-9]\d{5}$/.test(pin.trim())) {
      return `Please enter a valid 6-digit ${name} Address Pincode.`;
    }
  }

  return null;
}

function validateBank(form: FormValues, hasDoc: HasDocument): string | null {
  const b = form.bankDetails;

  if (!isValidPersonName(b.accountHolderName)) {
    return "Please enter your full name as per bank account.";
  }
  if (!b.bankName.trim()) return "Please enter your Bank Name.";
  if (!/^\d{9,18}$/.test(b.bankAccountNumber.trim())) {
    return "Please enter a valid Bank Account Number (9–18 digits).";
  }
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(b.bankIfsc.trim())) {
    return "Please enter a valid 11-character IFSC Code.";
  }
  if (!hasDoc("bank_account_proof")) {
    return "Please upload your mandatory Bank Account Proof.";
  }

  return null;
}

function validateIdentity(
  form: FormValues,
  hasDoc: HasDocument
): string | null {
  const i = form.identityDetails;

  if (!/^[2-9]\d{11}$/.test(i.aadhaarNumber.trim())) {
    return "Please enter a valid 12-digit Aadhaar Number.";
  }
  if (!isValidAadhaarChecksum(i.aadhaarNumber.trim())) {
    return "This Aadhaar Number looks incorrect (check digit mismatch). Please re-check each digit.";
  }
  if (!/^[A-Z]{3}[ABCFGHJLPTK][A-Z]\d{4}[A-Z]$/.test(i.panNumber.trim())) {
    return "Please enter a valid PAN Number (for example, ABCDE1234F).";
  }
  if (
    i.passportNumber.trim() &&
    !/^[A-PR-WY][1-9]\d{5}[1-9]$/.test(i.passportNumber.trim())
  ) {
    return "Please enter a valid Passport Number (for example, A1234567) or leave it blank.";
  }
  if (
    i.drivingLicenseNumber.trim() &&
    !/^[A-Z0-9\- /]{8,20}$/.test(i.drivingLicenseNumber.trim())
  ) {
    return "Please enter a valid Driving Licence Number or leave it blank.";
  }
  if (!hasDoc("aadhaar_card")) return "Please upload your mandatory Aadhaar Card.";
  if (!hasDoc("pan_card")) return "Please upload your mandatory PAN Card.";

  return null;
}

function validateEducation(
  form: FormValues,
  inter: Intermediate,
  hasDoc: HasDocument
): string | null {
  const e = form.educationDetails;
  const dobYear =
    Number(form.personalDetails.dateOfBirth.slice(0, 4)) || undefined;

  let err: string | null;

  // 1. 10th
  err = checkLevel({
    label: "10th Standard",
    fields: [
      ["School Name", e.tenthSchoolName],
      ["Board", e.tenthBoard],
    ],
    year: e.tenthYearOfPassing,
    result: [e.tenthResultType, e.tenthResult, e.tenthResultTotal],
    afterYear: dobYear,
    minGap: MIN_GAP_YEARS.minAgeAtTenth,
    afterLabel: "your birth year",
  });
  if (err) return err;
  if (!hasDoc("education_10th")) return "Please upload your mandatory 10th Certificate.";

  const tenthYear = Number(e.tenthYearOfPassing);

  // 2. 12th OR Diploma (must come after 10th)
  let interYear: number;
  let ugGap: number;

  if (inter === "12th") {
    err = checkLevel({
      label: "12th Standard",
      fields: [
        ["School / College Name", e.twelfthInstitution],
        ["Board", e.twelfthBoard],
        ["Stream", e.twelfthStream],
      ],
      year: e.twelfthYearOfPassing,
      result: [e.twelfthResultType, e.twelfthResult, e.twelfthResultTotal],
      afterYear: tenthYear,
      minGap: MIN_GAP_YEARS.twelfthAfterTenth,
      afterLabel: "10th",
    });
    if (err) return err;
    if (!hasDoc("education_12th")) return "Please upload your 12th Standard Certificate.";

    interYear = Number(e.twelfthYearOfPassing);
    ugGap = MIN_GAP_YEARS.ugAfterTwelfth;
  } else {
    err = checkLevel({
      label: "Diploma",
      fields: [
        ["Course", e.diplomaCourse],
        ["Board / Authority", e.diplomaAuthority],
        ["Institution Name", e.diplomaInstitution],
        ["Specialization", e.diplomaSpecialization],
      ],
      year: e.diplomaYearOfPassing,
      result: [e.diplomaResultType, e.diplomaResult, e.diplomaResultTotal],
      afterYear: tenthYear,
      minGap: MIN_GAP_YEARS.diplomaAfterTenth,
      afterLabel: "10th",
    });
    if (err) return err;
    if (!hasDoc("education_diploma")) return "Please upload your Diploma Certificate.";

    interYear = Number(e.diplomaYearOfPassing);
    ugGap = MIN_GAP_YEARS.ugAfterDiploma;
  }

  // 3. UG (must come after 12th / Diploma)
  err = checkLevel({
    label: "UG (Undergraduate)",
    fields: [
      ["College Name", e.graduationInstitution],
      ["University", e.graduationUniversity],
      ["Degree / Course", e.graduationCourse],
      ["Specialization", e.graduationSpecialization],
    ],
    year: e.graduationYearOfPassing,
    result: [e.graduationResultType, e.graduationResult, e.graduationResultTotal],
    afterYear: interYear,
    minGap: ugGap,
    afterLabel: inter === "12th" ? "12th" : "Diploma",
  });
  if (err) return err;
  if (!hasDoc("education_graduation")) return "Please upload your mandatory UG Certificate.";

  const ugYear = Number(e.graduationYearOfPassing);

  // 4. PG (optional; complete if started; must come after UG)
  const pgStarted = [
    e.postGraduationInstitution,
    e.postGraduationUniversity,
    e.postGraduationCourse,
    e.postGraduationSpecialization,
    e.postGraduationYearOfPassing,
    e.postGraduationResultType,
    e.postGraduationResult,
  ].some((v) => v.trim());

  if (pgStarted) {
    err = checkLevel({
      label: "PG (Postgraduate)",
      fields: [
        ["College Name", e.postGraduationInstitution],
        ["University", e.postGraduationUniversity],
        ["Degree / Course", e.postGraduationCourse],
        ["Specialization", e.postGraduationSpecialization],
      ],
      year: e.postGraduationYearOfPassing,
      result: [e.postGraduationResultType, e.postGraduationResult, e.postGraduationResultTotal],
      afterYear: ugYear,
      minGap: MIN_GAP_YEARS.pgAfterUg,
      afterLabel: "UG",
    });
    if (err) return err;
    if (!hasDoc("education_post_graduation")) 
    return "Please upload your PG Certificate.";
  }

  // 5. Additional qualifications (optional; complete if started)
  const otherStarted = [
    e.otherQualification,
    e.otherInstitution,
    e.otherAuthority,
    e.otherYearOfPassing,
    e.otherResultType,
    e.otherResult,
  ].some((v) => v.trim());

  if (otherStarted) {
    err = checkLevel({
      label: "Additional Qualifications / Certifications",
      fields: [
        ["Qualification Name", e.otherQualification],
        ["Institution Name", e.otherInstitution],
        ["Board / University / Authority", e.otherAuthority],
      ],
      year: e.otherYearOfPassing,
      result: [e.otherResultType, e.otherResult, e.otherResultTotal],
      afterYear: tenthYear,
      minGap: 0,
      afterLabel: "10th",
    });
    if (err) return err;
    if (!hasDoc("education_other")) 
    return "Please upload your additional qualification certificate.";
  }

  return null;
}

function validateEmployment(
  form: FormValues,
  hasDoc: HasDocument,
  joiningDate?: string | null
): string | null {
  const { uanNumber, employmentHistory } = form.previousEmploymentDetails;

  if (uanNumber.trim() && !/^\d{12}$/.test(uanNumber.trim())) {
    return "PF-UAN must be exactly 12 digits (or leave it blank).";
  }

  if (employmentHistory.length === 0) {
    return "Please add your previous employment details.";
  }

  const today = todayISO();
  const minStart = form.personalDetails.dateOfBirth
    ? addYearsISO(form.personalDetails.dateOfBirth, 18)
    : "";

  for (let index = 0; index < employmentHistory.length; index++) {
    const emp = employmentHistory[index];
    const n = index + 1;

    const required: Array<[string, string]> = [
      ["Previous Company Name", emp.previousCompanyName],
      ["Designation / Job Title", emp.previousDesignation],
      ["Employment Start Date", emp.employmentStartDate],
      ["Employment End Date", emp.employmentEndDate],
      ["Reference Person Name", emp.referencePersonName],
      ["Reference Person Designation", emp.referencePersonDesignation],
      ["Reference Official Email", emp.referenceOfficialEmail],
      ["Reason for Leaving", emp.reasonForLeaving],
    ];

    for (const [label, value] of required) {
      if (!value.trim()) return `Please complete ${label} for Previous Employer ${n}.`;
    }

    if (emp.employmentEndDate < emp.employmentStartDate) {
      return `Employment End Date cannot be before the Start Date for Previous Employer ${n}.`;
    }
    if (emp.employmentEndDate > today) {
      return `Employment End Date cannot be in the future for Previous Employer ${n}.`;
    }
    if (joiningDate && emp.employmentEndDate > joiningDate) {
      return `Employment End Date for Previous Employer ${n} is after your joining date (${joiningDate}) with this company.`;
    }
    if (emp.lastDrawnAnnualCtc.trim() && !/^\d{4,10}$/.test(emp.lastDrawnAnnualCtc.trim())) {
      return `Please enter the Last Drawn Annual CTC for Previous Employer ${n} as whole rupees (digits only) or leave it blank.`;
    }
    if (minStart && emp.employmentStartDate < minStart) {
      return `Employment Start Date for Previous Employer ${n} is before you turned 18. Please check the date.`;
    }
    if (!isValidPersonName(emp.referencePersonName)) {
      return `Please enter a valid Reference Person Name for Previous Employer ${n} (letters only, first letter of each word in capitals).`;
    }
    if (!isValidEmail(emp.referenceOfficialEmail)) {
      return `Please enter a valid Reference Official Email for Previous Employer ${n}.`;
    }
    const domain = emp.referenceOfficialEmail.trim().toLowerCase().split("@")[1];
    if (PERSONAL_EMAIL_DOMAINS.has(domain)) {
      return `Please enter a company email (not ${domain}) for the reference of Previous Employer ${n}.`;
    }
    if (emp.referenceContactNumber.trim()) {
      const refPhoneError = validatePhone(
        emp.referenceCountryCode || "+91",
        emp.referenceContactNumber
      );
      if (refPhoneError) {
        return `The Reference Contact Number of Previous Employer ${n} ${refPhoneError}.`;
      }

      const ref = `${emp.referenceCountryCode || "+91"}${emp.referenceContactNumber.trim()}`;
      const own = `${form.personalDetails.mobileCountryCode || "+91"}${form.personalDetails.mobileNumber.trim()}`;
      const isEmergency = form.emergencyContacts.some(
        (c) => `${c.countryCode || "+91"}${c.phone.trim()}` === ref
      );
      if (ref === own || isEmergency) {
        return `The reference number of Previous Employer ${n} cannot be your own or an emergency contact's number.`;
      }
    }

    for (const doc of EXPERIENCE_DOCUMENTS.filter((d) => d.required)) {
      if (!hasDoc(doc.type, emp.id)) {
        return `Please upload ${doc.label} for Previous Employer ${n}.`;
      }
    }

    if (index === 0) {
      const payslips = ["payslip_1", "payslip_2", "payslip_3"].filter((t) =>
        hasDoc(t, emp.id)
      );
      if (payslips.length < 3) {
        return "Please upload at least 3 payslips for your most recent employer.";
      }
    }
  }

  // Overlapping employers.
  const sorted = employmentHistory
    .map((item, i) => ({ ...item, i }))
    .sort((a, b) => a.employmentStartDate.localeCompare(b.employmentStartDate));

  let latest = sorted[0];

  for (let k = 1; k < sorted.length; k++) {
    if (sorted[k].employmentStartDate < latest.employmentEndDate) {
      return `Previous Employer ${sorted[k].i + 1} overlaps with Previous Employer ${latest.i + 1}. Please check the dates.`;
    }
    if (sorted[k].employmentEndDate > latest.employmentEndDate) {
      latest = sorted[k];
    }
  }

  return null;
}

function validateStep(
  step: StepKey,
  form: FormValues,
  inter: Intermediate,
  hasDoc: HasDocument,
  joiningDate?: string | null
): string | null {
  switch (step) {
    case "personal":
      return validatePersonal(form, hasDoc);
    case "emergency":
      return validateEmergency(form);
    case "address":
      return validateAddress(form);
    case "bank":
      return validateBank(form, hasDoc);
    case "identity":
      return validateIdentity(form, hasDoc);
    case "education":
      return validateEducation(form, inter, hasDoc);
    case "employment":
      return validateEmployment(form, hasDoc, joiningDate);
    default:
      return null;
  }
}

function validateFinalSubmission(
  form: FormValues,
  inter: Intermediate,
  hasDoc: HasDocument,
  hasPreviousExperience: boolean,
  joiningDate?: string | null
): string | null {
  const steps: StepKey[] = [
    "personal",
    "emergency",
    "address",
    "bank",
    "identity",
    "education",
  ];

  if (hasPreviousExperience) steps.push("employment");

  for (const step of steps) {
    const err = validateStep(step, form, inter, hasDoc, joiningDate);
    if (err) return err;
  }

  return null;
}

/* ============================================================================
   READERS (load saved data safely)
   ============================================================================ */

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function readSection<T extends Record<string, string>>(
  source: unknown,
  defaults: T
): T {
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    return { ...defaults };
  }

  const result = { ...defaults };

  for (const key of Object.keys(defaults) as (keyof T)[]) {
    result[key] = readString(
      (source as Record<string, unknown>)[key as string]
    ) as T[keyof T];
  }

  return result;
}

/**
 * Converts old saved rows (for example 540 out of 600 stored as "Percentage")
 * into a plain percentage out of 100.
 */
function normalizeLegacyResults(education: EducationDetails): EducationDetails {
  const next = { ...education } as Record<string, string>;

  for (const prefix of [
    "tenth",
    "twelfth",
    "diploma",
    "graduation",
    "postGraduation",
    "other",
  ]) {
    const type = next[`${prefix}ResultType`];
    const result = Number(next[`${prefix}Result`]);
    const total = Number(next[`${prefix}ResultTotal`]);

    if (type === "Percentage") {
      if (total > 0 && total !== 100 && result > 0) {
        next[`${prefix}Result`] = ((result / total) * 100).toFixed(2);
      }
      next[`${prefix}ResultTotal`] = "100";
    }
  }

  return next as EducationDetails;
}

function readContacts(value: unknown): Contact[] {
  if (!Array.isArray(value) || value.length === 0) {
    return [{ name: "", relation: "", countryCode: "+91", phone: "" }];
  }

  return value.slice(0, 3).map((item) => {
    let digits = readString(item?.phone).replace(/\D/g, "");

    // Older drafts stored free text such as "+91 98765 43210".
    if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);

    return {
      name: readString(item?.name),
      relation: readString(item?.relation),
      countryCode: readString(item?.countryCode) || "+91",
      phone: digits.slice(0, 10),
    };
  });
}

function readEmploymentHistory(value: unknown): EmploymentHistoryItem[] {
  if (!Array.isArray(value)) return [];

  return value.slice(0, MAX_EMPLOYERS).map((item) => ({
    id:
      typeof item?.id === "string" && UUID_REGEX.test(item.id)
        ? item.id
        : crypto.randomUUID(),

    previousCompanyName: readString(item?.previousCompanyName),
    previousDesignation: readString(item?.previousDesignation),
    employmentStartDate: readString(item?.employmentStartDate),
    employmentEndDate: readString(item?.employmentEndDate),
    referencePersonName: readString(item?.referencePersonName),
    referencePersonDesignation: readString(item?.referencePersonDesignation),
    referenceCountryCode: readString(item?.referenceCountryCode) || "+91",
    referenceContactNumber: readString(item?.referenceContactNumber),
    referenceOfficialEmail: readString(item?.referenceOfficialEmail),
    reasonForLeaving: readString(item?.reasonForLeaving),
    lastDrawnAnnualCtc: readString(item?.lastDrawnAnnualCtc),
  }));
}

function readPreviousEmployment(
  data: OnboardingData,
  hasPreviousExperience: boolean
): FormValues["previousEmploymentDetails"] {
  const previous = data.previousEmploymentDetails ?? {};

  const uanNumber =
    readString(previous.uanNumber) ||
    readString(data.identityDetails?.uanNumber);

  const savedHistory = readEmploymentHistory(previous.employmentHistory);

  if (savedHistory.length > 0) {
    return { uanNumber, employmentHistory: savedHistory };
  }

  // Backward compatibility with the old single-employer format.
  const hasLegacyEmployer =
    !!readString(previous.previousCompanyName) ||
    !!readString(previous.previousDesignation);

  if (hasLegacyEmployer) {
    return {
      uanNumber,
      employmentHistory: [
        {
          ...createEmptyEmployment(),
          previousCompanyName: readString(previous.previousCompanyName),
          previousDesignation: readString(previous.previousDesignation),
          employmentStartDate: readString(previous.employmentStartDate),
          employmentEndDate: readString(previous.employmentEndDate),
          referencePersonName: readString(previous.referencePersonName),
          referencePersonDesignation: readString(previous.referencePersonDesignation),
          referenceContactNumber: readString(previous.referenceContactNumber),
          referenceOfficialEmail: readString(previous.referenceOfficialEmail),
        },
      ],
    };
  }

  return {
    uanNumber,
    employmentHistory: hasPreviousExperience ? [createEmptyEmployment()] : [],
  };
}

/* ============================================================================
   EXPERIENCE CALCULATIONS
   ============================================================================ */

function calculateEmploymentExperience(
  startDate: string,
  endDate: string
): string {
  if (!startDate || !endDate) return "Enter joining and exit dates";

  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);

  const start = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return "Invalid date";
  }

  if (end < start) return "Exit date cannot be before joining date";

  let years = ey - sy;
  let months = em - sm;

  if (ed < sd) months--;

  if (months < 0) {
    years--;
    months += 12;
  }

  const result: string[] = [];

  if (years > 0) result.push(`${years} ${years === 1 ? "Year" : "Years"}`);
  if (months > 0) result.push(`${months} ${months === 1 ? "Month" : "Months"}`);

  if (result.length === 0) {
    const days = Math.floor((end.getTime() - start.getTime()) / 86400000);
    return `${days} ${days === 1 ? "Day" : "Days"}`;
  }

  return result.join(" ");
}

function calculateTotalPreviousExperience(
  employmentHistory: { employmentStartDate: string; employmentEndDate: string }[]
): string {
  return formatMonths(totalPreviousMonths(employmentHistory));
}

/* ============================================================================
   SMALL UI COMPONENTS
   ============================================================================ */

/** Lets a read-only Section disable its inputs without disabling document uploads. */
const EditableContext = createContext(true);

function Field({
  label,
  value,
  onChange,
  type = "text",
  maxLength,
  required = false,
  max,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  maxLength?: number;
  required?: boolean;
  max?: string;
}) {
  const editable = useContext(EditableContext);
  const numeric = /year of passing|pincode|aadhaar number|account number|uan/i.test(label);

  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">
        {label}
        {required && <span className="text-red-600"> *</span>}
      </span>

      <input
        type={type}
        value={value}
        maxLength={maxLength}
        max={max}
        inputMode={numeric ? "numeric" : undefined}
        disabled={!editable}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100 disabled:text-slate-500"
      />
    </label>
  );
}

function PhoneField({
  label,
  countryCode,
  number,
  onCountryCodeChange,
  onNumberChange,
  required = false,
  className = "",
}: {
  label: string;
  countryCode: string;
  number: string;
  onCountryCodeChange: (value: string) => void;
  onNumberChange: (value: string) => void;
  required?: boolean;
  className?: string;
}) {
  const editable = useContext(EditableContext);

  return (
    <div className={`block ${className}`}>
      <span className="mb-1 block text-sm font-medium text-slate-700">
        {label}
        {required && <span className="text-red-600"> *</span>}
      </span>

      <div className="grid grid-cols-[minmax(112px,0.8fr)_minmax(0,1.5fr)] gap-2">
        <select
          value={countryCode || "+91"}
          disabled={!editable}
          onChange={(event) => onCountryCodeChange(event.target.value)}
          aria-label={`${label} country code`}
          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100 disabled:text-slate-500"
        >
          {PHONE_COUNTRY_CODES.map((country) => (
            <option key={country.iso2} value={country.callingCode}>
              {country.flag} {country.callingCode} ({country.name})
            </option>
          ))}
        </select>

        <input
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          value={number}
          maxLength={10}
          disabled={!editable}
          placeholder="10-digit phone number"
          aria-label={`${label} number`}
          onChange={(event) =>
            onNumberChange(event.target.value.replace(/\D/g, "").slice(0, 10))
          }
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100 disabled:text-slate-500"
        />
      </div>

      <p className="mt-1 text-xs text-slate-500">
        Indian numbers must be 10 digits starting with 6, 7, 8 or 9.
      </p>
    </div>
  );
}

function StateField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const editable = useContext(EditableContext);
  const listId = useId();

  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">
        State<span className="text-red-600"> *</span>
      </span>

      <input
        list={listId}
        value={value}
        maxLength={100}
        disabled={!editable}
        placeholder="Type or select a state"
        onChange={(event) => {
          const typed = event.target.value;
          const match = STATES.find((s) => s.toLowerCase() === typed.trim().toLowerCase());
          onChange(match ?? typed);
        }}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100 disabled:text-slate-500"
      />

      <datalist id={listId}>
        {STATES.map((state) => (
          <option key={state} value={state} />
        ))}
      </datalist>
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  required?: boolean;
}) {
  const editable = useContext(EditableContext);

  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">
        {label}
        {required && <span className="text-red-600"> *</span>}
      </span>

      <select
        value={value}
        disabled={!editable}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100 disabled:text-slate-500"
      >
        <option value="">Select</option>

        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Percentage -> ONE field (0-100)
 * CGPA       -> CGPA obtained + scale dropdown
 * Grade      -> grade only
 * Changing the type clears the previous values.
 */
function EducationResultFields({
  resultType,
  result,
  resultTotal,
  onResultTypeChange,
  onResultChange,
  onResultTotalChange,
  required = false,
}: {
  resultType: string;
  result: string;
  resultTotal: string;
  onResultTypeChange: (value: string) => void;
  onResultChange: (value: string) => void;
  onResultTotalChange: (value: string) => void;
  required?: boolean;
}) {
  function handleTypeChange(value: string) {
    onResultTypeChange(value);
    onResultChange("");
    // Percentage is always out of 100; keep the stored total consistent for HR/backend.
    onResultTotalChange(value === "Percentage" ? "100" : "");
  }

  return (
    <>
      <SelectField
        label="Result Type"
        value={resultType}
        onChange={handleTypeChange}
        options={["Percentage", "CGPA", "Grade"]}
        required={required}
      />

      {resultType === "Percentage" && (
        <Field
          label="Percentage (%)"
          value={result}
          maxLength={3}
          onChange={(v) => {
            const digits = v.replace(/\D/g, "").slice(0, 3);
            if (Number(digits) <= 100) onResultChange(digits);
          }}
          required={required}
        />
      )}

      {resultType === "CGPA" && (
        <>
          <Field
            label="CGPA Obtained"
            value={result}
            maxLength={5}
            onChange={(v) => onResultChange(sanitizeDecimal(v))}
            required={required}
          />

          <SelectField
            label="CGPA Scale (out of)"
            value={resultTotal}
            onChange={onResultTotalChange}
            options={["4", "5", "7", "10"]}
            required={required}
          />
        </>
      )}

      {resultType === "Grade" && (
        <Field
          label="Grade Obtained"
          value={result}
          maxLength={20}
          onChange={onResultChange}
          required={required}
        />
      )}
    </>
  );
}

function DocumentUpload({
  documentType,
  label,
  documents,
  uploading,
  onUpload,
  employmentRecordId,
  correctionItems,
  isCorrection,
}: {
  documentType: string;
  label: string;
  documents: OnboardingDocument[];
  uploading: string | null;
  onUpload: (documentType: string, file?: File, employmentRecordId?: string) => void;
  employmentRecordId?: string;
  correctionItems: CorrectionItem[];
  isCorrection: boolean;
}) {
  const uploadKey = `${employmentRecordId ?? "general"}:${documentType}`;

  const matchingDocuments = documents
    .filter(
      (item) =>
        item.document_type === documentType &&
        (item.employment_record_id ?? null) === (employmentRecordId ?? null)
    )
    .sort((a, b) => b.version - a.version);

  const requestedCorrection = correctionItems.find(
    (item) =>
      item.type === "document" &&
      item.documentId !== null &&
      item.documentType === documentType &&
      (item.employmentRecordId ?? null) === (employmentRecordId ?? null)
  );

  const requestedDocument = requestedCorrection
    ? matchingDocuments.find((item) => item.id === requestedCorrection.documentId)
    : undefined;

  const replacementDocument = requestedDocument
    ? matchingDocuments.find(
        (item) =>
          item.id !== requestedDocument.id &&
          item.version > requestedDocument.version
      )
    : undefined;

  const approvedDocument = matchingDocuments.find(
    (item) => item.verification_status === "approved"
  );

  const document =
    replacementDocument ??
    requestedDocument ??
    approvedDocument ??
    matchingDocuments[0];

  const canUpload =
    !isCorrection ||
    (Boolean(requestedCorrection) &&
      Boolean(requestedDocument) &&
      !replacementDocument);

  return (
    <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">
      <p className="text-sm font-semibold text-slate-800">
        {label.replace(/\s\*$/, "")}
        {label.trimEnd().endsWith("*") && <span className="text-red-600"> *</span>}
      </p>

      <p className="mt-1 break-words text-xs text-slate-500">
        {document
          ? `${document.original_file_name} · ${document.verification_status.replaceAll("_", " ")} · Version ${document.version}`
          : "Not uploaded"}
      </p>

      {canUpload ? (
        <label className="mt-3 inline-flex cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
          {uploading === uploadKey
            ? "Uploading..."
            : document
              ? "Upload replacement"
              : "Choose file"}

          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            disabled={uploading !== null}
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];

              if (file) {
                onUpload(documentType, file, employmentRecordId);
              }

              event.currentTarget.value = "";
            }}
          />
        </label>
      ) : (
        <p className="mt-2 text-xs font-medium text-emerald-700">
          {replacementDocument
            ? "Replacement uploaded — awaiting HR review"
            : document?.verification_status === "approved"
              ? "Approved by HR — replacement is locked"
              : "No document replacement requested by HR"}
        </p>
      )}

      {requestedCorrection && canUpload && (
        <p className="mt-2 text-xs text-amber-800">
          HR correction: {requestedCorrection.instruction}
        </p>
      )}
    </div>
  );
}

function Section({
  title,
  description,
  children,
  editable = true,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  editable?: boolean;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4">
        <h2 className="text-lg font-semibold text-slate-900">
          {title.replace(/\s\*$/, "")}
          {title.trimEnd().endsWith("*") && <span className="text-red-600"> *</span>}
        </h2>

        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}

        {!editable && (
          <p className="mt-1 text-xs font-medium text-slate-500">
            Read-only — this section has not been requested for correction.
          </p>
        )}
      </div>

      <EditableContext.Provider value={editable}>{children}</EditableContext.Provider>
    </section>
  );
}

function Stepper({
  steps,
  current,
  furthest,
  onSelect,
}: {
  steps: Array<{ key: StepKey; title: string }>;
  current: number;
  furthest: number;
  onSelect: (index: number) => void;
}) {
  const reachableUpTo = Math.max(current, furthest);

  return (
    <nav aria-label="Onboarding progress" className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-sm font-semibold text-slate-800">
        Step {current + 1} of {steps.length}: {steps[current].title}
      </p>

      <ol className="mt-3 flex flex-wrap items-center gap-2">
        {steps.map((step, index) => (
          <li key={step.key}>
            <button
              type="button"
              disabled={index > reachableUpTo}
              onClick={() => onSelect(index)}
              aria-current={index === current ? "step" : undefined}
              aria-label={`Step ${index + 1}: ${step.title}`}
              title={step.title}
              className={
                "h-9 w-9 rounded-full text-sm font-semibold disabled:cursor-not-allowed " +
                (index === current
                  ? "bg-blue-700 text-white"
                  : index <= reachableUpTo
                    ? "bg-blue-50 text-blue-700 hover:bg-blue-100"
                    : "bg-slate-100 text-slate-400")
              }
            >
              {index + 1}
            </button>
          </li>
        ))}

        {current < steps.length - 1 && reachableUpTo >= steps.length - 1 && (
          <li>
            <button
              type="button"
              onClick={() => onSelect(steps.length - 1)}
              className="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Last
            </button>
          </li>
        )}
      </ol>
    </nav>
  );
}

function ReviewPanel({
  steps,
  form,
  inter,
  hasDoc,
  joiningDate,
  warnings,
  onEdit,
}: {
  steps: Array<{ key: StepKey; title: string }>;
  form: FormValues;
  inter: Intermediate;
  hasDoc: HasDocument;
  joiningDate?: string | null;
  warnings: FormWarning[];
  onEdit: (index: number) => void;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">Review and submit</h2>

      <p className="mt-1 text-sm text-slate-500">
        Every step must be complete before you can submit. You cannot edit
        after submitting.
      </p>

      <ul className="mt-4 divide-y divide-slate-100">
        {steps
          .filter((s) => s.key !== "review")
          .map((step, index) => {
            const err = validateStep(step.key, form, inter, hasDoc, joiningDate) || (step.key === "personal" ? validateEmergency(form) : null);
            const stepWarnings = warnings.filter((w) => w.step === step.key);

            return (
              <li key={step.key} className="flex items-start justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-800">
                    {err ? "✗" : "✓"} {step.title}
                  </p>

                  {err && <p className="mt-1 text-xs text-red-700">{err}</p>}

                  {stepWarnings.map((w, i) => (
                    <p key={i} className="mt-1 text-xs text-amber-800">
                      Note: {w.text}
                    </p>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => onEdit(index)}
                  className="shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {err ? "Fix" : "Edit"}
                </button>
              </li>
            );
          })}
      </ul>

      {warnings.length > 0 && (
        <p className="mt-3 text-xs text-slate-500">
          Notes do not block submission, but please check them before you submit.
        </p>
      )}
    </section>
  );
}

/* ============================================================================
   MAIN COMPONENT
   ============================================================================ */

export default function CandidateOnboardingForm({ token }: { token: string }) {
  const mainRef = useRef<HTMLElement>(null);
  const lastSavedRef = useRef<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [submissionStatus, setSubmissionStatus] = useState<"draft" | "submitted">("draft");

  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [isCorrection, setIsCorrection] = useState(false);
  const [correctionInstructions, setCorrectionInstructions] = useState("");
  const [correctionItems, setCorrectionItems] = useState<CorrectionItem[]>([]);
  const [submissionData, setSubmissionData] = useState<Record<string, unknown>>({});

  const [form, setForm] = useState<FormValues>(emptyForm());
  const [intermediateQualification, setIntermediateQualification] =
    useState<Intermediate>("12th");

  const [documents, setDocuments] = useState<OnboardingDocument[]>([]);
  const [uploading, setUploading] = useState<string | null>(null);

  const [stepIndex, setStepIndex] = useState(0);
  const [furthest, setFurthest] = useState(0);
  const [consent, setConsent] = useState(false);

  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const isSubmitted = submissionStatus === "submitted";

  const canEditSection = (sectionKey: string) => {
    if (isSubmitted) return false;

    // During normal onboarding, all sections are editable.
    if (!isCorrection) return true;

    // During corrections, only sections explicitly requested by HR are editable.
    return correctionItems.some(
      (item) => item.type === "section" &&  (item.key === sectionKey || (sectionKey === "emergency" && item.key === "personal"))
    );
  };

  const hasPreviousExperience = (() => {
    const level = String(candidate?.experienceLevel ?? "").trim().toLowerCase();

    if (level === "fresher") return false;
    if (level === "experienced") return true;

    return (
      Number(candidate?.totalExperienceYears ?? 0) > 0 ||
      Number(candidate?.totalExperienceMonths ?? 0) > 0
    );
  })();

  const joiningDate = candidate?.joiningDate
    ? String(candidate.joiningDate).slice(0, 10)
    : null;

  const steps = ALL_STEPS.filter(
    (s) => s.key !== "employment" || hasPreviousExperience
  );
  const safeStepIndex = Math.min(stepIndex, steps.length - 1);
  const currentStep = steps[safeStepIndex];
  const isLastStep = currentStep.key === "review";

  const hasDocument: HasDocument = (documentType, employmentRecordId) =>
    documents.some(
      (d) =>
        d.document_type === documentType &&
        (d.employment_record_id ?? null) === (employmentRecordId ?? null)
    );

  const loadDocuments = useCallback(async () => {
    const response = await fetch("/api/candidate-onboarding/documents", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.error || "Unable to load uploaded documents.");
    }

    setDocuments(result.documents ?? []);
  }, [setDocuments]);

  useEffect(() => {
    let cancelled = false;

    async function initialize() {
      try {
        if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
          throw new Error("The onboarding link is invalid.");
        }

        const response = await fetch("/api/candidate-onboarding/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          cache: "no-store",
          body: JSON.stringify({ token }),
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(result.error || "Unable to open onboarding.");
        }

        if (cancelled) return;

        const data: OnboardingData =
          result.submission?.data &&
          typeof result.submission.data === "object" &&
          !Array.isArray(result.submission.data)
            ? result.submission.data
            : {};

        const experienced =
          Number(result.candidate?.totalExperienceYears ?? 0) > 0 ||
          Number(result.candidate?.totalExperienceMonths ?? 0) > 0 ||
          /experienced/i.test(result.candidate?.experienceLevel ?? "");

        setCandidate(result.candidate);
        setSubmissionData(data);
        setIsCorrection(result.isCorrection === true);
        setCorrectionInstructions(
          typeof result.correctionInstructions === "string"
            ? result.correctionInstructions
            : ""
        );
        setCorrectionItems(
          Array.isArray(result.correctionItems) ? result.correctionItems : []
        );

        if (result.submission?.status === "submitted") {
          setSubmissionStatus("submitted");
        }

        const defaults = emptyForm();

        const savedEducation =
          data.educationDetails && typeof data.educationDetails === "object"
            ? (data.educationDetails as Record<string, unknown>)
            : {};

        const savedHasDiploma = [
          "diplomaCourse",
          "diplomaAuthority",
          "diplomaInstitution",
          "diplomaSpecialization",
          "diplomaYearOfPassing",
          "diplomaResultType",
          "diplomaResult",
        ].some((key) => String(savedEducation[key] ?? "").trim());

        const savedHasTwelfth = [
          "twelfthInstitution",
          "twelfthBoard",
          "twelfthStream",
          "twelfthYearOfPassing",
          "twelfthResultType",
          "twelfthResult",
        ].some((key) => String(savedEducation[key] ?? "").trim());

        setIntermediateQualification(
          savedHasDiploma && !savedHasTwelfth ? "Diploma" : "12th"
        );

        const loaded: FormValues = {
          personalDetails: readSection(data.personalDetails, defaults.personalDetails),
          addressDetails: readSection(data.addressDetails, defaults.addressDetails),
          bankDetails: readSection(data.bankDetails, defaults.bankDetails),
          educationDetails: normalizeLegacyResults(
            readSection(data.educationDetails, defaults.educationDetails)
          ),
          identityDetails: readSection(data.identityDetails, defaults.identityDetails),
          previousEmploymentDetails: readPreviousEmployment(data, experienced),
          emergencyContacts: readContacts(data.emergencyContacts),
        };

        // Tidy older drafts so they pass the same rules as new input.
        const pd = loaded.personalDetails;
        pd.mobileCountryCode = pd.mobileCountryCode || "+91";
        pd.mobileNumber = pd.mobileNumber.replace(/\D/g, "").slice(0, 10);
        for (const key of [
          "nameAsPerAadhaar",
          "motherFullName",
          "fatherFullName",
          "nomineeFullName",
          "nomineeRelationship",
        ] as const) {
          pd[key] = toTitleCase(pd[key]);
        }
        loaded.bankDetails.accountHolderName = toTitleCase(loaded.bankDetails.accountHolderName);
        loaded.emergencyContacts = loaded.emergencyContacts.map((c) => ({
          ...c,
          name: toTitleCase(c.name),
          relation: toTitleCase(c.relation),
        }));
        loaded.previousEmploymentDetails.employmentHistory =
          loaded.previousEmploymentDetails.employmentHistory.map((h) => ({
            ...h,
            referencePersonName: toTitleCase(h.referencePersonName),
            referenceOfficialEmail: h.referenceOfficialEmail.toLowerCase().trim(),
          }));

          if (!result.isCorrection) {
            const match = (v: string) => RELATIONSHIPS.find((r) => r.toLowerCase() === v.trim().toLowerCase()) ?? "";
            loaded.personalDetails.nomineeRelationship = match(loaded.personalDetails.nomineeRelationship);
            loaded.emergencyContacts = loaded.emergencyContacts.map((c) => ({ ...c, relation: match(c.relation) }));
          }

        setForm(loaded);
        lastSavedRef.current = JSON.stringify(loaded);

        // Returning candidates can jump between steps; the Review step re-checks everything.
        if (Object.keys(data).length > 0) setFurthest(99);

        await loadDocuments();
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to open onboarding.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    initialize();

    return () => {
      cancelled = true;
    };
  }, [token, loadDocuments]);

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (submissionStatus === "submitted") return;
      if (lastSavedRef.current === null) return;
      if (JSON.stringify(form) === lastSavedRef.current) return;

      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [form, submissionStatus]);

  /* ------------------------------ form updates ------------------------------ */

  function updateSection<
    K extends
      | "personalDetails"
      | "addressDetails"
      | "bankDetails"
      | "educationDetails"
      | "identityDetails"
  >(section: K, field: keyof FormValues[K], value: string) {
    if (isSubmitted) return;

    const formatted = formatTextField(String(field), value);

    setForm((current) => ({
      ...current,
      [section]: {
        ...current[section],
        [field]: formatted,
      },
    }));
  }

  const setEdu = (field: keyof EducationDetails) => (value: string) =>
    updateSection("educationDetails", field, value);

  const setEduYear = (field: keyof EducationDetails) => (value: string) =>
    updateSection("educationDetails", field, value.replace(/\D/g, ""));

  function updateEmployment(
    employmentId: string,
    field: keyof Omit<EmploymentHistoryItem, "id">,
    value: string
  ) {
    if (!canEditSection("employment")) return;

    let formatted = value;

    if (field === "referencePersonName") formatted = toTitleCase(value);
    else if (
      field === "previousCompanyName" ||
      field === "previousDesignation" ||
      field === "referencePersonDesignation" ||
      field === "reasonForLeaving"
    ) {
      formatted = capitalizeFirst(value);
    } else if (field === "referenceOfficialEmail") {
      formatted = value.toLowerCase().replace(/\s/g, "");
    }

    setForm((current) => ({
      ...current,
      previousEmploymentDetails: {
        ...current.previousEmploymentDetails,
        employmentHistory: current.previousEmploymentDetails.employmentHistory.map(
          (item) => (item.id === employmentId ? { ...item, [field]: formatted } : item)
        ),
      },
    }));
  }

  function addEmployment() {
    if (!canEditSection("employment")) return;

    setForm((current) => {
      if (
        current.previousEmploymentDetails.employmentHistory.length >= MAX_EMPLOYERS
      ) {
        return current;
      }

      return {
        ...current,
        previousEmploymentDetails: {
          ...current.previousEmploymentDetails,
          employmentHistory: [
            ...current.previousEmploymentDetails.employmentHistory,
            createEmptyEmployment(),
          ],
        },
      };
    });
  }

  function removeEmployment(employmentId: string) {
    if (!canEditSection("employment")) return;

    const history = form.previousEmploymentDetails.employmentHistory;

    if (history.length <= 1) {
      setError("At least one previous employer record must remain.");
      return;
    }

    const hasUploadedDocuments = documents.some(
      (d) => d.employment_record_id === employmentId
    );

    if (hasUploadedDocuments) {
      setError(
        "This employer has uploaded documents. Please contact HR before removing this employment record so its document history is preserved."
      );
      return;
    }

    setError("");

    setForm((current) => ({
      ...current,
      previousEmploymentDetails: {
        ...current.previousEmploymentDetails,
        employmentHistory: current.previousEmploymentDetails.employmentHistory.filter(
          (item) => item.id !== employmentId
        ),
      },
    }));
  }

  function addEmergencyContact() {
    if (isSubmitted || form.emergencyContacts.length >= 3) return;

    setForm((current) => ({
      ...current,
      emergencyContacts: [
        ...current.emergencyContacts,
        { name: "", relation: "", countryCode: "+91", phone: "" },
      ],
    }));
  }

  function updateContact(index: number, field: keyof Contact, value: string) {
    if (isSubmitted) return;

    const formatted =
      field === "name" || field === "relation"
        ? toTitleCase(value)
        : field === "phone"
          ? value.replace(/\D/g, "").slice(0, 10)
          : value;

    setForm((current) => ({
      ...current,
      emergencyContacts: current.emergencyContacts.map((contact, i) =>
        i === index ? { ...contact, [field]: formatted } : contact
      ),
    }));
  }

  function removeContact(index: number) {
    if (isSubmitted) return;

    setForm((current) => {
      if (current.emergencyContacts.length <= 1) return current;

      return {
        ...current,
        emergencyContacts: current.emergencyContacts.filter((_, i) => i !== index),
      };
    });
  }

  /* ------------------------------ save / submit ----------------------------- */

  async function saveDraft(event?: React.FormEvent): Promise<boolean> {
    event?.preventDefault();

    if (isSubmitted || submitting) return false;

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/candidate-onboarding/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ data: form }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to save your details.");
      }

      lastSavedRef.current = JSON.stringify(form);
      setMessage("Your onboarding details have been saved successfully.");
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save your details.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  function scrollToTop() {
    mainRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function goNext() {
    setError("");
    setMessage("");

    const keys: StepKey[] =
      currentStep.key === "personal" ? ["personal", "emergency"] : [currentStep.key];

    // In correction mode, only check the sections HR asked to fix.
    const editable = keys.filter((key) => canEditSection(key));

    if (!isSubmitted && editable.length > 0) {
      for (const key of editable) {
        const err = validateStep(
          key,
          form,
          intermediateQualification,
          hasDocument,
          joiningDate
        );

        if (err) {
          setError(err);
          scrollToTop();
          return;
        }
      }

      if (!(await saveDraft())) {
        scrollToTop();
        return;
      }

      setMessage("");
    }

    setStepIndex(Math.min(safeStepIndex + 1, steps.length - 1));
    setFurthest((f) => Math.max(f, safeStepIndex + 1));
    scrollToTop();
  }

  function goBack() {
    setError("");
    setMessage("");
    setStepIndex(Math.max(safeStepIndex - 1, 0));
    scrollToTop();
  }

  function jumpTo(index: number) {
    setError("");
    setMessage("");
    setStepIndex(index);
    scrollToTop();
  }

  async function submitOnboarding() {
    if (isSubmitted || saving || submitting || uploading !== null) return;

    setError("");
    setMessage("");

    const validationError = validateFinalSubmission(
      form,
      intermediateQualification,
      hasDocument,
      hasPreviousExperience,
      joiningDate
    );

    if (validationError) {
      setError(validationError);
      scrollToTop();
      return;
    }

    if (!consent) {
      setError("Please confirm that the information you provided is true and complete.");
      scrollToTop();
      return;
    }

    const confirmed = await showAppConfirm(
      "Are you sure you want to submit your onboarding details to HR? You will not be able to edit your submission after submitting.",
      {
        title: "Submit onboarding details",
        confirmLabel: "Submit",
      }
    );

    if (!confirmed) return;

    setSubmitting(true);

    try {
      const saveResponse = await fetch("/api/candidate-onboarding/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ data: form }),
      });

      const saveResult = await saveResponse.json();

      if (!saveResponse.ok || !saveResult.success) {
        throw new Error(
          saveResult.error || "Unable to save your latest onboarding details."
        );
      }

      const response = await fetch("/api/candidate-onboarding/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to submit your onboarding.");
      }

      setSubmissionStatus("submitted");
      setMessage(
        result.message ||
          "Your onboarding details have been submitted successfully. HR will review your information and documents."
      );
      scrollToTop();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit your onboarding.");
      scrollToTop();
    } finally {
      setSubmitting(false);
    }
  }

  async function uploadDocument(
    documentType: string,
    file?: File,
    employmentRecordId?: string
  ) {
    if (!file || isSubmitted || submitting) return;

    const uploadKey = `${employmentRecordId ?? "general"}:${documentType}`;

    setUploading(uploadKey);
    setError("");
    setMessage("");

    try {
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
      const allowedTypes = ["application/pdf", "image/jpeg", "image/png"];
      const typeOk =
        allowedTypes.includes(file.type) ||
        (!file.type && ["pdf", "jpg", "jpeg", "png"].includes(extension));

      if (file.size === 0) {
        throw new Error("The selected file is empty. Please choose another file.");
      }
      if (!typeOk) {
        throw new Error("Only PDF, JPG or PNG files can be uploaded.");
      }
      if (documentType === "passport_photo" && extension === "pdf") {
        throw new Error("The passport-size photograph must be a JPG or PNG image.");
      }
      if (file.size > 10 * 1024 * 1024) {
        throw new Error("Each document must be smaller than 10 MB.");
      }

      // Employment documents are registered against an employer ID that must
      // already exist in the active submission_data JSON. Persist the latest
      // form before uploading, otherwise the database RPC cannot find that ID.
      if (employmentRecordId) {
        const employmentRecord =
          form.previousEmploymentDetails.employmentHistory.find(
            (item) => item.id === employmentRecordId
          );

        if (!employmentRecord || !UUID_REGEX.test(employmentRecordId)) {
          throw new Error(
            "The selected previous employment record is invalid. Please refresh the form and try again."
          );
        }

        const saveResponse = await fetch("/api/candidate-onboarding/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          cache: "no-store",
          body: JSON.stringify({ data: form }),
        });

        const saveResult = await saveResponse.json();

        if (!saveResponse.ok || !saveResult.success) {
          throw new Error(
            saveResult.error ||
              "Unable to save the previous employment details before uploading this document. Please try again."
          );
        }
      }

      const body = new FormData();

      body.append("file", file);
      body.append("documentType", documentType);

      if (employmentRecordId) {
        body.append("employmentRecordId", employmentRecordId);
      }

      const response = await fetch("/api/candidate-onboarding/documents", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        body,
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Document upload failed.");
      }

      await loadDocuments();

      setMessage(`${file.name} uploaded successfully.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Document upload failed.");
    } finally {
      setUploading(null);
    }
  }

  /* ------------------------------ early returns ----------------------------- */

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <p className="text-sm text-slate-600">Loading your onboarding form...</p>
      </main>
    );
  }

  if (error && !candidate) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-lg rounded-xl border border-red-200 bg-white p-6">
          <h1 className="text-xl font-semibold text-slate-900">
            Unable to open onboarding
          </h1>

          <p className="mt-3 text-sm text-red-700">{error}</p>

          <p className="mt-4 text-sm text-slate-600">
            Please contact HR and request a new onboarding link if your link
            has expired.
          </p>
        </div>
      </main>
    );
  }

  if (!candidate) return null;

  /* ------------------------------ derived values ---------------------------- */

  const edu = form.educationDetails;

  const pgStarted = [
    edu.postGraduationInstitution,
    edu.postGraduationUniversity,
    edu.postGraduationCourse,
    edu.postGraduationSpecialization,
    edu.postGraduationYearOfPassing,
    edu.postGraduationResultType,
    edu.postGraduationResult,
  ].some((value) => value.trim());

  const otherStarted = [
    edu.otherQualification,
    edu.otherInstitution,
    edu.otherAuthority,
    edu.otherYearOfPassing,
    edu.otherResultType,
    edu.otherResult,
  ].some((value) => value.trim());

  const acceptedOffer =
    submissionData.acceptedOffer &&
    typeof submissionData.acceptedOffer === "object" &&
    !Array.isArray(submissionData.acceptedOffer)
      ? (submissionData.acceptedOffer as Record<string, unknown>)
      : null;

  const hrExperienceMonths =
    Number(candidate.totalExperienceYears ?? 0) * 12 +
    Number(candidate.totalExperienceMonths ?? 0);

  const warnings = collectWarnings(
    form,
    hasDocument,
    hasPreviousExperience ? hrExperienceMonths : 0
  );

  const docProps = {
    documents,
    uploading,
    onUpload: uploadDocument,
    correctionItems,
    isCorrection,
  };

  const resultFields = (prefix: EduPrefix, required: boolean) => (
    <EducationResultFields
      required={required}
      resultType={edu[`${prefix}ResultType` as const]}
      result={edu[`${prefix}Result` as const]}
      resultTotal={edu[`${prefix}ResultTotal` as const]}
      onResultTypeChange={setEdu(`${prefix}ResultType` as const)}
      onResultChange={setEdu(`${prefix}Result` as const)}
      onResultTotalChange={setEdu(`${prefix}ResultTotal` as const)}
    />
  );

  const cardClass = "space-y-4 rounded-lg border border-slate-200 p-4";
  const gridClass = "grid gap-4 sm:grid-cols-2";
  const boards = ["CBSE", "ICSE", "ISC", "State Board", "NIOS", "Other"];

  const maxDob = (() => {
    const today = new Date();
    const cutoff = new Date(today.getFullYear() - 18, today.getMonth(), today.getDate());

    return [
      cutoff.getFullYear(),
      String(cutoff.getMonth() + 1).padStart(2, "0"),
      String(cutoff.getDate()).padStart(2, "0"),
    ].join("-");
  })();

  const today = todayISO();

  /* --------------------------------- render --------------------------------- */

  return (
    <main
      ref={mainRef}
      className="h-screen overflow-y-auto overscroll-y-contain bg-slate-50"
    >
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <header className="mb-6 rounded-xl bg-slate-900 p-6 text-white">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center">
              <Image
                src="/teens-hrm-logo.png"
                alt="TEENS SOFTWARE SOLUTIONS Logo"
                width={120}
                height={120}
                priority
                className="h-full w-full object-contain"
              />
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-blue-200">
                TEENS SOFTWARE SOLUTIONS
              </p>

              <h1 className="mt-2 text-2xl font-bold">Employee Onboarding</h1>
            </div>
          </div>

          <p className="mt-4 text-sm text-slate-300">
            Complete your personal information and upload the required
            documents.
          </p>
        </header>

        <div className="mb-6 rounded-xl border border-blue-200 bg-blue-50 p-4">
          <h2 className="font-semibold text-blue-950">
            Welcome, {candidate.firstName} {candidate.lastName}
          </h2>

          <p className="mt-1 text-sm text-blue-900">
            Please complete the form carefully. Your accepted offer details are
            controlled by HR and cannot be edited here. Your progress is saved
            each time you press Save &amp; Continue.
          </p>
        </div>

        {isCorrection && (
          <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4">
            <h2 className="font-semibold text-amber-950">HR has requested corrections</h2>

            <p className="mt-1 text-sm text-amber-900">
              Please review the instructions below, correct the relevant
              information, and submit your onboarding details again.
            </p>

            {correctionItems.length > 0 && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-white p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                  Items requiring correction
                </p>

                <div className="mt-3 space-y-3">
                  {correctionItems.map((item, index) => (
                    <div
                      key={`${item.type}-${item.key}-${index}`}
                      className="rounded-lg border border-slate-200 p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">
                          {item.label || item.key}
                        </span>

                        <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800">
                          {item.type === "document" ? "Document" : "Section"}
                        </span>
                      </div>

                      {item.fileName && (
                        <p className="mt-1 text-xs text-slate-500">File: {item.fileName}</p>
                      )}

                      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                        {item.instruction}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-3 rounded-lg border border-amber-200 bg-white p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                General instructions from HR
              </p>

              <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">
                {correctionInstructions}
              </p>
            </div>

            <p className="mt-3 text-xs text-amber-900">
              Your previously submitted information has been retained. You can
              edit the form and upload corrected documents.
            </p>
          </div>
        )}

        {isSubmitted && (
          <div className="mb-6 rounded-xl border border-green-200 bg-green-50 p-4">
            <h2 className="font-semibold text-green-900">
              Onboarding submitted successfully
            </h2>

            <p className="mt-1 text-sm text-green-800">
              Your details and documents have been submitted to HR for
              verification. You can no longer edit this submission.
            </p>
          </div>
        )}

        <Stepper
          steps={steps}
          current={safeStepIndex}
          furthest={furthest}
          onSelect={jumpTo}
        />

        <p className="mb-4 text-xs text-slate-600">
          Fields marked <span className="font-semibold text-red-600">*</span> are mandatory.
        </p>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        {message && (
          <div
            role="status"
            className="mb-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800"
          >
            {message}
          </div>
        )}

        <form onSubmit={saveDraft} className="space-y-5">
          <fieldset disabled={isSubmitted} className="contents">
            {/* ============================ STEP: PERSONAL ============================ */}

            {currentStep.key === "personal" && (
              <>
                <Section
                  title="Offer and Joining Details"
                  description="These details are taken from your accepted offer and cannot be changed here."
                >
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-slate-500">Full name</p>
                      <p className="font-medium">
                        {candidate.firstName} {candidate.lastName}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-slate-500">Email</p>
                      <p className="font-medium">{candidate.email}</p>
                    </div>

                    <div>
                      <p className="text-xs text-slate-500">Designation</p>
                      <p className="font-medium">{candidate.designation || "—"}</p>
                    </div>

                    <div>
                      <p className="text-xs text-slate-500">Department</p>
                      <p className="font-medium">{candidate.department || "—"}</p>
                    </div>

                    <div>
                      <p className="text-xs text-slate-500">Employment type</p>
                      <p className="font-medium">{candidate.employmentType || "—"}</p>
                    </div>
                  </div>

                  {acceptedOffer !== null && (
                    <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
                      <h3 className="text-sm font-semibold text-slate-800">
                        Accepted Offer Letter
                      </h3>

                      <p className="mt-1 text-xs text-slate-600">
                        This is the original offer letter accepted by you. Its
                        terms are controlled by HR.
                      </p>

                      <a
                        href="/api/candidate-onboarding/accepted-offer"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-3 inline-flex items-center rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
                      >
                        View Accepted Offer PDF
                      </a>
                    </div>
                  )}
                </Section>

                <Section title="Personal Details" editable={canEditSection("personal")}>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <Field
                      label="Full Name as per Aadhaar"
                      value={form.personalDetails.nameAsPerAadhaar}
                      maxLength={150}
                      onChange={(value) => updateSection("personalDetails", "nameAsPerAadhaar", value)}
                      required
                    />

                    <SelectField
                      label="Gender"
                      value={form.personalDetails.gender}
                      onChange={(value) => updateSection("personalDetails", "gender", value)}
                      options={["Male", "Female", "Other", "Prefer not to say"]}
                      required
                    />

                    <Field
                      label="Date of birth"
                      type="date"
                      value={form.personalDetails.dateOfBirth}
                      max={maxDob}
                      onChange={(value) => updateSection("personalDetails", "dateOfBirth", value)}
                      required
                    />

                    <Field
                      label="Mother's Full Name"
                      value={form.personalDetails.motherFullName}
                      maxLength={150}
                      onChange={(value) => updateSection("personalDetails", "motherFullName", value)}
                      required
                    />

                    <Field
                      label="Father's Full Name"
                      value={form.personalDetails.fatherFullName}
                      maxLength={150}
                      onChange={(value) => updateSection("personalDetails", "fatherFullName", value)}
                      required
                    />

                    <Field
                      label="Nominee Full Name"
                      value={form.personalDetails.nomineeFullName}
                      maxLength={150}
                      onChange={(value) => updateSection("personalDetails", "nomineeFullName", value)}
                      required
                    />

                    <SelectField
                      label="Nominee Relationship"
                      value={form.personalDetails.nomineeRelationship}
                      options={RELATIONSHIPS}
                      onChange={(value) => updateSection("personalDetails", "nomineeRelationship", value)}
                      required
                    />

                    <PhoneField
                      label="Your Mobile Number"
                      className="sm:col-span-2"
                      countryCode={form.personalDetails.mobileCountryCode}
                      number={form.personalDetails.mobileNumber}
                      onCountryCodeChange={(value) =>
                        updateSection("personalDetails", "mobileCountryCode", value)
                      }
                      onNumberChange={(value) =>
                        updateSection("personalDetails", "mobileNumber", value)
                      }
                      required
                    />

                    <SelectField
                      label="Blood group"
                      value={form.personalDetails.bloodGroup}
                      onChange={(value) => updateSection("personalDetails", "bloodGroup", value)}
                      options={["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]}
                    />

                    <label className="block">
                      <span className="mb-1 block text-sm font-medium text-slate-700">
                        Marital status <span className="text-red-600">*</span>
                      </span>

                      <select
                        value={form.personalDetails.maritalStatus}
                        disabled={!canEditSection("personal")}
                        onChange={(event) =>
                          updateSection("personalDetails", "maritalStatus", event.target.value)
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      >
                        <option value="">Select</option>
                        <option value="single">Single</option>
                        <option value="married">Married</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                  </div>

                  <div className="mt-6 border-t border-slate-200 pt-5">
                    <DocumentUpload
                      documentType="passport_photo"
                      label="Passport-size Photograph *"
                      {...docProps}
                    />
                  </div>
                </Section>
              </>
            )}

            {/* ========================= STEP: EMERGENCY CONTACTS ===================== */}

            {currentStep.key === "personal" && (
              <Section
                title="Emergency Contacts"
                editable={canEditSection("emergency")}
                description="Provide at least one and up to three emergency contacts."
              >
                <div className="space-y-4">
                  {form.emergencyContacts.map((contact, index) => (
                    <div key={index} className="rounded-lg border border-slate-200 p-4">
                      <div className="mb-3 flex items-center justify-between">
                        <h3 className="text-sm font-semibold">Contact {index + 1}</h3>

                        {form.emergencyContacts.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeContact(index)}
                            disabled={!canEditSection("emergency")}
                            className="text-xs font-medium text-red-600"
                          >
                            Remove
                          </button>
                        )}
                      </div>

                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field
                          label="Name"
                          value={contact.name}
                          maxLength={120}
                          onChange={(value) => updateContact(index, "name", value)}
                          required={index === 0}
                        />

                        <SelectField
                          label="Relationship"
                          value={contact.relation}
                          options={RELATIONSHIPS}
                          onChange={(value) => updateContact(index, "relation", value)}
                          required={index === 0}
                        />

                        <PhoneField
                          label="Phone"
                          countryCode={contact.countryCode}
                          number={contact.phone}
                          onCountryCodeChange={(value) => updateContact(index, "countryCode", value)}
                          onNumberChange={(value) => updateContact(index, "phone", value)}
                          required={index === 0}
                        />
                      </div>
                    </div>
                  ))}

                  {form.emergencyContacts.length < 3 && (
                    <button
                      type="button"
                      onClick={addEmergencyContact}
                      disabled={!canEditSection("emergency")}
                      className="rounded-lg border border-blue-300 px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50"
                    >
                      + Add emergency contact
                    </button>
                  )}
                </div>
              </Section>
            )}

            {/* ============================ STEP: ADDRESS ============================= */}

            {currentStep.key === "address" && (
              <Section
                title="Address Details"
                editable={canEditSection("address")}
                description="Provide your permanent and current communication addresses."
              >
                <div className="space-y-5">
                  <div>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-slate-800">
                        Temporary / communication address
                      </h3>
                    </div>

                    <div className={gridClass}>
                      <Field
                        label="Address"
                        value={form.addressDetails.temporaryAddress}
                        maxLength={500}
                        onChange={(value) => updateSection("addressDetails", "temporaryAddress", value)}
                        required
                      />

                      <Field
                        label="City"
                        value={form.addressDetails.temporaryCity}
                        maxLength={100}
                        onChange={(value) => updateSection("addressDetails", "temporaryCity", value)}
                        required
                      />

                      <StateField
                        value={form.addressDetails.temporaryState}
                        onChange={(value) => updateSection("addressDetails", "temporaryState", value)}
                      />

                      <Field
                        label="Pincode"
                        value={form.addressDetails.temporaryPincode}
                        maxLength={6}
                        onChange={(value) =>
                          updateSection("addressDetails", "temporaryPincode", value.replace(/\D/g, ""))
                        }
                        required
                      />
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-slate-800">Permanent address</h3>

                      <button disabled={!canEditSection("address")}
                        type="button"
                        onClick={() => {
                          setForm((current) => ({
                            ...current,
                            addressDetails: {
                              ...current.addressDetails,
                              permanentAddress: current.addressDetails.temporaryAddress,
                              permanentCity: current.addressDetails.temporaryCity,
                              permanentState: current.addressDetails.temporaryState,
                              permanentPincode: current.addressDetails.temporaryPincode,
                            },
                          }));
                        }}
                        className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
                      >
                        Same as Temporary Address
                      </button>
                    </div>

                    <div className={gridClass}>
                      <Field
                        label="Address"
                        value={form.addressDetails.permanentAddress}
                        maxLength={500}
                        onChange={(value) => updateSection("addressDetails", "permanentAddress", value)}
                        required
                      />

                      <Field
                        label="City"
                        value={form.addressDetails.permanentCity}
                        maxLength={100}
                        onChange={(value) => updateSection("addressDetails", "permanentCity", value)}
                        required
                      />

                      <StateField
                        value={form.addressDetails.permanentState}
                        onChange={(value) => updateSection("addressDetails", "permanentState", value)}
                      />

                      <Field
                        label="Pincode"
                        value={form.addressDetails.permanentPincode}
                        maxLength={6}
                        onChange={(value) =>
                          updateSection("addressDetails", "permanentPincode", value.replace(/\D/g, ""))
                        }
                        required
                      />
                    </div>
                  </div>
                </div>
              </Section>
            )}

            {/* ============================== STEP: BANK ============================== */}

            {currentStep.key === "bank" && (
              <Section
                title="Bank Details"
                editable={canEditSection("bank")}
                description="Enter the account details where your salary should be credited."
              >
                <div className={gridClass}>
                  <Field
                    label="Full Name as per Bank Account"
                    value={form.bankDetails.accountHolderName}
                    maxLength={150}
                    onChange={(value) => updateSection("bankDetails", "accountHolderName", value)}
                    required
                  />

                  <Field
                    label="Bank name"
                    value={form.bankDetails.bankName}
                    maxLength={150}
                    onChange={(value) => updateSection("bankDetails", "bankName", value)}
                    required
                  />

                  <Field
                    label="Account number"
                    value={form.bankDetails.bankAccountNumber}
                    maxLength={18}
                    onChange={(value) =>
                      updateSection("bankDetails", "bankAccountNumber", value.replace(/\D/g, ""))
                    }
                    required
                  />

                  <Field
                    label="IFSC code"
                    value={form.bankDetails.bankIfsc}
                    maxLength={11}
                    onChange={(value) => updateSection("bankDetails", "bankIfsc", value.toUpperCase())}
                    required
                  />

                  <div className="mt-2 border-t border-slate-100 pt-4 sm:col-span-2">
                    <DocumentUpload
                      documentType="bank_account_proof"
                      label="Bank Account Proof *"
                      {...docProps}
                    />
                  </div>
                </div>
              </Section>
            )}

            {/* ============================ STEP: IDENTITY ============================ */}

            {currentStep.key === "identity" && (
              <Section
                title="Identity Details"
                editable={canEditSection("identity")}
                description="Your identity numbers are encrypted before being stored."
              >
                <div className={gridClass}>
                  <Field
                    label="Aadhaar number"
                    value={form.identityDetails.aadhaarNumber}
                    maxLength={12}
                    onChange={(value) =>
                      updateSection("identityDetails", "aadhaarNumber", value.replace(/\D/g, ""))
                    }
                    required
                  />

                  <DocumentUpload documentType="aadhaar_card" label="Aadhaar Card *" {...docProps} />

                  <Field
                    label="PAN number"
                    value={form.identityDetails.panNumber}
                    maxLength={10}
                    onChange={(value) =>
                      updateSection("identityDetails", "panNumber", value.toUpperCase())
                    }
                    required
                  />

                  <DocumentUpload documentType="pan_card" label="PAN Card *" {...docProps} />

                  <Field
                    label="Passport number (if available)"
                    value={form.identityDetails.passportNumber}
                    maxLength={20}
                    onChange={(value) =>
                      updateSection("identityDetails", "passportNumber", value.toUpperCase())
                    }
                  />

                  <DocumentUpload
                    documentType="passport"
                    label="Passport Document (Optional)"
                    {...docProps}
                  />

                  <Field
                    label="Driving Licence Number (Optional)"
                    value={form.identityDetails.drivingLicenseNumber}
                    maxLength={20}
                    onChange={(value) =>
                      updateSection("identityDetails", "drivingLicenseNumber", value.toUpperCase())
                    }
                  />

                  <DocumentUpload
                    documentType="driving_license"
                    label="Driving Licence Document (Optional)"
                    {...docProps}
                  />
                </div>
              </Section>
            )}

            {/* =========================== STEP: EDUCATION ============================ */}

            {currentStep.key === "education" && (
              <Section
                title="Education Details"
                editable={canEditSection("education")}
                description="Enter your qualifications exactly as shown on your certificates. Each level must be completed after the previous one (12th at least 2 years after 10th, UG at least 3 years after 12th, and so on)."
              >
                <div className="space-y-6">
                  {/* 10TH */}
                  <div className={cardClass}>
                    <h3 className="text-sm font-semibold text-slate-800">
                      1. 10th Standard <span className="text-red-600">*</span>
                    </h3>

                    <div className={gridClass}>
                      <Field
                        label="School Name"
                        value={edu.tenthSchoolName}
                        maxLength={200}
                        onChange={setEdu("tenthSchoolName")}
                        required
                      />

                      <SelectField
                        label="Board"
                        value={edu.tenthBoard}
                        onChange={setEdu("tenthBoard")}
                        options={boards}
                        required
                      />

                      <Field
                        label="Year of Passing"
                        value={edu.tenthYearOfPassing}
                        maxLength={4}
                        onChange={setEduYear("tenthYearOfPassing")}
                        required
                      />

                      {resultFields("tenth", true)}
                    </div>

                    <DocumentUpload
                      documentType="education_10th"
                      label="10th Certificate *"
                      {...docProps}
                    />
                  </div>

                  {/* 12TH OR DIPLOMA SELECTOR */}
                  <div className="max-w-md">
                    <SelectField
                      label="Select Qualification (12th Standard or Diploma)"
                      value={intermediateQualification}
                      onChange={(value) => {
                        const selected = value as Intermediate;

                        // Ignore the empty "Select" option; one of the two is mandatory.
                        if (selected !== "12th" && selected !== "Diploma") return;

                        setIntermediateQualification(selected);

                        setForm((current) => ({
                          ...current,
                          educationDetails:
                            selected === "12th"
                              ? {
                                  ...current.educationDetails,
                                  diplomaInstitution: "",
                                  diplomaAuthority: "",
                                  diplomaCourse: "",
                                  diplomaSpecialization: "",
                                  diplomaYearOfPassing: "",
                                  diplomaResultType: "",
                                  diplomaResult: "",
                                  diplomaResultTotal: "",
                                }
                              : {
                                  ...current.educationDetails,
                                  twelfthInstitution: "",
                                  twelfthBoard: "",
                                  twelfthStream: "",
                                  twelfthYearOfPassing: "",
                                  twelfthResultType: "",
                                  twelfthResult: "",
                                  twelfthResultTotal: "",
                                },
                        }));
                      }}
                      options={["12th", "Diploma"]}
                      required
                    />
                  </div>

                  {/* 12TH */}
                  {intermediateQualification === "12th" && (
                    <div className={cardClass}>
                      <h3 className="text-sm font-semibold text-slate-800">
                        2. 12th Standard <span className="text-red-600">*</span>
                      </h3>

                      <p className="text-xs text-slate-500">
                        Must be completed at least {MIN_GAP_YEARS.twelfthAfterTenth} years after your 10th.
                      </p>

                      <div className={gridClass}>
                        <Field
                          label="School / College Name"
                          value={edu.twelfthInstitution}
                          maxLength={200}
                          onChange={setEdu("twelfthInstitution")}
                          required
                        />

                        <SelectField
                          label="Board"
                          value={edu.twelfthBoard}
                          onChange={setEdu("twelfthBoard")}
                          options={boards}
                          required
                        />

                        <Field
                          label="Stream"
                          value={edu.twelfthStream}
                          maxLength={100}
                          onChange={setEdu("twelfthStream")}
                          required
                        />

                        <Field
                          label="Year of Passing"
                          value={edu.twelfthYearOfPassing}
                          maxLength={4}
                          onChange={setEduYear("twelfthYearOfPassing")}
                          required
                        />

                        {resultFields("twelfth", true)}
                      </div>

                      <DocumentUpload
                        documentType="education_12th"
                        label="12th Certificate *"
                        {...docProps}
                      />
                    </div>
                  )}

                  {/* DIPLOMA */}
                  {intermediateQualification === "Diploma" && (
                    <div className={cardClass}>
                      <h3 className="text-sm font-semibold text-slate-800">
                        2. Diploma <span className="text-red-600">*</span>
                      </h3>

                      <p className="text-xs text-slate-500">
                        Must be completed at least {MIN_GAP_YEARS.diplomaAfterTenth} years after your 10th.
                      </p>

                      <div className={gridClass}>
                        <Field
                          label="Course"
                          value={edu.diplomaCourse}
                          maxLength={150}
                          onChange={setEdu("diplomaCourse")}
                          required
                        />

                        <Field
                          label="Board / Authority"
                          value={edu.diplomaAuthority}
                          maxLength={200}
                          onChange={setEdu("diplomaAuthority")}
                          required
                        />

                        <Field
                          label="Institution Name"
                          value={edu.diplomaInstitution}
                          maxLength={200}
                          onChange={setEdu("diplomaInstitution")}
                          required
                        />

                        <Field
                          label="Specialization"
                          value={edu.diplomaSpecialization}
                          maxLength={150}
                          onChange={setEdu("diplomaSpecialization")}
                          required
                        />

                        <Field
                          label="Year of Passing"
                          value={edu.diplomaYearOfPassing}
                          maxLength={4}
                          onChange={setEduYear("diplomaYearOfPassing")}
                          required
                        />

                        {resultFields("diploma", true)}
                      </div>

                      <DocumentUpload
                        documentType="education_diploma"
                        label="Diploma Certificate *"
                        {...docProps}
                      />
                    </div>
                  )}

                  {/* UG */}
                  <div className={cardClass}>
                    <h3 className="text-sm font-semibold text-slate-800">
                      3. UG (Undergraduate) <span className="text-red-600">*</span>
                    </h3>

                    <p className="text-xs text-slate-500">
                      Enter B.Tech, B.E., B.Sc., B.Com., BBA, BCA, BA or an
                      equivalent bachelor’s qualification here. Must be completed at
                      least {MIN_GAP_YEARS.ugAfterTwelfth} years after your{" "}
                      {intermediateQualification === "12th" ? "12th" : "Diploma"}.
                    </p>

                    <div className={gridClass}>
                      <Field
                        label="College Name"
                        value={edu.graduationInstitution}
                        maxLength={200}
                        onChange={setEdu("graduationInstitution")}
                        required
                      />

                      <Field
                        label="University"
                        value={edu.graduationUniversity}
                        maxLength={200}
                        onChange={setEdu("graduationUniversity")}
                        required
                      />

                      <Field
                        label="Degree / Course"
                        value={edu.graduationCourse}
                        maxLength={150}
                        onChange={setEdu("graduationCourse")}
                        required
                      />

                      <Field
                        label="Specialization"
                        value={edu.graduationSpecialization}
                        maxLength={150}
                        onChange={setEdu("graduationSpecialization")}
                        required
                      />

                      <Field
                        label="Year of Passing"
                        value={edu.graduationYearOfPassing}
                        maxLength={4}
                        onChange={setEduYear("graduationYearOfPassing")}
                        required
                      />

                      {resultFields("graduation", true)}
                    </div>

                    <DocumentUpload
                      documentType="education_graduation"
                      label="UG Certificate *"
                      {...docProps}
                    />
                  </div>

                  {/* PG */}
                  <div className={cardClass}>
                    <h3 className="text-sm font-semibold text-slate-800">
                      4. PG (Postgraduate) (Optional)
                    </h3>

                    <p className="text-xs text-slate-500">
                      Enter M.Tech, M.E., MBA, MCA, PhD or any equivalent
                      postgraduate qualification here. Must be completed at least{" "}
                      {MIN_GAP_YEARS.pgAfterUg} years after your UG.
                    </p>

                    <div className={gridClass}>
                      <Field
                        label="College Name"
                        value={edu.postGraduationInstitution}
                        maxLength={200}
                        onChange={setEdu("postGraduationInstitution")}
                        required={pgStarted}
                      />

                      <Field
                        label="University"
                        value={edu.postGraduationUniversity}
                        maxLength={200}
                        onChange={setEdu("postGraduationUniversity")}
                        required={pgStarted}
                      />

                      <Field
                        label="Degree / Course"
                        value={edu.postGraduationCourse}
                        maxLength={150}
                        onChange={setEdu("postGraduationCourse")}
                        required={pgStarted}
                      />

                      <Field
                        label="Specialization"
                        value={edu.postGraduationSpecialization}
                        maxLength={150}
                        onChange={setEdu("postGraduationSpecialization")}
                        required={pgStarted}
                      />

                      <Field
                        label="Year of Passing"
                        value={edu.postGraduationYearOfPassing}
                        maxLength={4}
                        onChange={setEduYear("postGraduationYearOfPassing")}
                        required={pgStarted}
                      />

                      {resultFields("postGraduation", pgStarted)}
                    </div>

                    <DocumentUpload
                      documentType="education_post_graduation"
                      label="PG Certificate"
                      {...docProps}
                    />
                  </div>

                  {/* ADDITIONAL */}
                  <div className={cardClass}>
                    <h3 className="text-sm font-semibold text-slate-800">
                      5. Additional Qualifications / Certifications (Optional)
                    </h3>

                    <div className={gridClass}>
                      <Field
                        label="Qualification Name"
                        value={edu.otherQualification}
                        maxLength={150}
                        onChange={setEdu("otherQualification")}
                        required={otherStarted}
                      />

                      <Field
                        label="Institution Name"
                        value={edu.otherInstitution}
                        maxLength={200}
                        onChange={setEdu("otherInstitution")}
                        required={otherStarted}
                      />

                      <Field
                        label="Board / University / Issuing Authority"
                        value={edu.otherAuthority}
                        maxLength={200}
                        onChange={setEdu("otherAuthority")}
                        required={otherStarted}
                      />

                      <Field
                        label="Year of Passing"
                        value={edu.otherYearOfPassing}
                        maxLength={4}
                        onChange={setEduYear("otherYearOfPassing")}
                        required={otherStarted}
                      />

                      {resultFields("other", otherStarted)}
                    </div>

                    <DocumentUpload
                      documentType="education_other"
                      label="Other Educational Certificate"
                      {...docProps}
                    />
                  </div>
                </div>
              </Section>
            )}

            {/* =========================== STEP: EMPLOYMENT =========================== */}

            {currentStep.key === "employment" && hasPreviousExperience && (
              <Section
                title="Previous Employment Details & Documents *"
                editable={canEditSection("employment")}
                description="Mandatory for experienced candidates. Complete every previous employer's details, provide a Reference Official Email, and upload the required documents for each employer. Employers must not overlap."
              >
                <div className="mb-6 max-w-md">
                  <Field
                    label="PF-UAN Number (if available)"
                    value={form.previousEmploymentDetails.uanNumber}
                    maxLength={12}
                    onChange={(value) =>
                      setForm((current) => ({
                        ...current,
                        previousEmploymentDetails: {
                          ...current.previousEmploymentDetails,
                          uanNumber: value.replace(/\D/g, ""),
                        },
                      }))
                    }
                  />

                  <p className="mt-1 text-xs text-slate-500">
                    Enter your 12-digit Universal Account Number if available.
                  </p>
                </div>

                <div className="space-y-5">
                  {form.previousEmploymentDetails.employmentHistory.map(
                    (employment, index) => (
                      <div
                        key={employment.id}
                        className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
                      >
                        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                          <div>
                            <h3 className="font-semibold text-slate-900">
                              Previous Employer {index + 1}
                            </h3>

                            <p className="mt-1 text-xs text-slate-500">
                              Enter the details for this employer.
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={
                              form.previousEmploymentDetails.employmentHistory.length <= 1
                            }
                            onClick={() => removeEmployment(employment.id)}
                            className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            Remove Employer
                          </button>
                        </div>

                        <h4 className="mb-3 text-sm font-semibold text-slate-800">
                          Employment Details
                        </h4>

                        <div className={gridClass}>
                          <Field
                            label="Previous Company Name"
                            value={employment.previousCompanyName}
                            maxLength={200}
                            onChange={(value) =>
                              updateEmployment(employment.id, "previousCompanyName", value)
                            }
                            required
                          />

                          <Field
                            label="Designation / Job Title"
                            value={employment.previousDesignation}
                            maxLength={150}
                            onChange={(value) =>
                              updateEmployment(employment.id, "previousDesignation", value)
                            }
                            required
                          />

                          <Field
                            label="Employment Start Date"
                            type="date"
                            max={today}
                            value={employment.employmentStartDate}
                            onChange={(value) =>
                              updateEmployment(employment.id, "employmentStartDate", value)
                            }
                            required
                          />

                          <Field
                            label="Employment End Date"
                            type="date"
                            max={today}
                            value={employment.employmentEndDate}
                            onChange={(value) =>
                              updateEmployment(employment.id, "employmentEndDate", value)
                            }
                            required
                          />
                        </div>

                        <div className={`${gridClass} mt-4`}>
                          <Field
                            label="Reason for Leaving"
                            value={employment.reasonForLeaving}
                            maxLength={200}
                            onChange={(value) =>
                              updateEmployment(employment.id, "reasonForLeaving", value)
                            }
                            required
                          />

                          <Field
                            label="Last Drawn Annual CTC in ₹ (Optional)"
                            value={employment.lastDrawnAnnualCtc}
                            maxLength={10}
                            onChange={(value) =>
                              updateEmployment(
                                employment.id,
                                "lastDrawnAnnualCtc",
                                value.replace(/\D/g, "")
                              )
                            }
                          />
                        </div>

                        <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/70 p-4">
                          <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
                            Total Experience in This Company
                          </p>

                          <p className="mt-2 text-lg font-bold text-blue-700">
                            {calculateEmploymentExperience(
                              employment.employmentStartDate,
                              employment.employmentEndDate
                            )}
                          </p>
                        </div>

                        <div className="mt-6 border-t border-slate-100 pt-5">
                          <h4 className="mb-1 text-sm font-semibold text-slate-800">
                            Previous Employer Reference Details
                          </h4>

                          <p className="mb-4 text-xs text-slate-500">
                            Provide a reference person from this particular company.
                          </p>

                          <div className={gridClass}>
                            <Field
                              label="Reference Person Name"
                              value={employment.referencePersonName}
                              maxLength={120}
                              onChange={(value) =>
                                updateEmployment(employment.id, "referencePersonName", value)
                              }
                              required
                            />

                            <Field
                              label="Reference Person Designation"
                              value={employment.referencePersonDesignation}
                              maxLength={150}
                              onChange={(value) =>
                                updateEmployment(employment.id, "referencePersonDesignation", value)
                              }
                              required
                            />

                            <PhoneField
                              label="Reference Contact Number (Optional)"
                              countryCode={employment.referenceCountryCode}
                              number={employment.referenceContactNumber}
                              onCountryCodeChange={(value) =>
                                updateEmployment(employment.id, "referenceCountryCode", value)
                              }
                              onNumberChange={(value) =>
                                updateEmployment(employment.id, "referenceContactNumber", value)
                              }
                            />

                            <Field
                              label="Reference Official Email"
                              type="email"
                              value={employment.referenceOfficialEmail}
                              maxLength={254}
                              onChange={(value) =>
                                updateEmployment(employment.id, "referenceOfficialEmail", value)
                              }
                              required
                            />
                          </div>
                        </div>

                        <div className="mt-6 border-t border-slate-100 pt-5">
                          <h4 className="mb-1 text-sm font-semibold text-slate-800">
                            Employment Documents
                          </h4>

                          <p className="mb-4 text-xs text-slate-500">
                            Experience Letter, Relieving Letter, Previous Company
                            Joining Letter, Salary Hike / Increment Letter, Bank
                            Statements and Form 16 are mandatory for every previous
                            employer. For your most recent employer, upload at least 3
                            payslips (up to 6). Payslips for earlier employers and
                            Appraisal Letters are optional. HR will verify the payslip
                            months during onboarding review.
                          </p>

                          <div className="grid gap-3 sm:grid-cols-2">
                            {EXPERIENCE_DOCUMENTS.map((item) => (
                              <DocumentUpload
                                key={`${employment.id}-${item.type}`}
                                documentType={item.type}
                                label={`${item.label}${
                                  item.required ||
                                  (index === 0 &&
                                    ["payslip_1", "payslip_2", "payslip_3"].includes(item.type))
                                    ? " *"
                                    : ""
                                }`}
                                employmentRecordId={employment.id}
                                {...docProps}
                              />
                            ))}
                          </div>
                        </div>
                      </div>
                    )
                  )}
                </div>

                <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-5">
                  <p className="text-sm font-semibold text-emerald-800">
                    Total Previous Work Experience
                  </p>

                  <p className="mt-2 text-2xl font-bold text-emerald-700">
                    {calculateTotalPreviousExperience(
                      form.previousEmploymentDetails.employmentHistory
                    )}
                  </p>

                  <p className="mt-1 text-xs text-slate-600">
                    Combined experience calculated from all previous employers.
                  </p>

                  {warnings
                    .filter((w) => w.step === "employment")
                    .map((w, i) => (
                      <p key={i} className="mt-2 text-xs font-medium text-amber-800">
                        Note: {w.text}
                      </p>
                    ))}
                </div>

                <button
                  type="button"
                  disabled={
                    form.previousEmploymentDetails.employmentHistory.length >= MAX_EMPLOYERS
                  }
                  onClick={addEmployment}
                  className="mt-5 rounded-lg border border-blue-300 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  + Add Another Experience
                </button>

                <p className="mt-2 text-xs text-slate-500">
                  You can add up to 20 previous employers. Each employer requires
                  its own experience certificate and relieving letter.
                </p>
              </Section>
            )}

            {/* ============================ STEP: REVIEW ============================== */}

            {currentStep.key === "review" && (
              <>
                <ReviewPanel
                  steps={steps}
                  form={form}
                  inter={intermediateQualification}
                  hasDoc={hasDocument}
                  joiningDate={joiningDate}
                  warnings={warnings}
                  onEdit={jumpTo}
                />

                {!isSubmitted && (
                  <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(event) => setConsent(event.target.checked)}
                      className="mt-1 h-4 w-4"
                    />

                    <span>
                      I confirm that all information and documents I have provided
                      are true, complete and belong to me. <span className="text-red-600">*</span>
                    </span>
                  </label>
                )}
              </>
            )}
          </fieldset>

          {/* ======================= NAVIGATION / SAVE / SUBMIT ======================= */}

          <div className="sticky bottom-0 rounded-xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur">
            {isSubmitted ? (
              <div className="text-center">
                <p className="font-semibold text-green-800">
                  Your onboarding has been submitted to HR.
                </p>

                <p className="mt-1 text-xs text-slate-500">
                  Please contact HR if you need to make any corrections.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={goBack}
                  disabled={safeStepIndex === 0 || saving || submitting}
                  className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Back
                </button>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="submit"
                    disabled={saving || submitting || uploading !== null}
                    className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {saving ? "Saving..." : "Save Draft"}
                  </button>

                  {isLastStep ? (
                    <button
                      type="button"
                      onClick={submitOnboarding}
                      disabled={saving || submitting || uploading !== null}
                      className="rounded-lg bg-blue-700 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {submitting ? "Submitting..." : "Submit Onboarding"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={goNext}
                      disabled={saving || submitting || uploading !== null}
                      className="rounded-lg bg-blue-700 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {saving ? "Saving..." : "Save & Continue"}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </form>

        <footer className="py-8 text-center text-xs text-slate-500">
          TEENS SOFTWARE SOLUTIONS · Candidate Onboarding
        </footer>
      </div>
    </main>
  );
}