"use client";
import technicalSkillsData from "@/data/skills.json";
import {
  Search,
  Plus,
  X,
} from "lucide-react";
import Link from "next/link";
import { toast } from "react-hot-toast";
import { Award } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import ResignationForm from "@/components/portal/ResignationForm";

import {
  useEffect,
  useRef,
  useState,
} from "react";

import type {
  ChangeEvent,
  FormEvent,
} from "react";

import type {
  Department,
  Employee,
  EmployeeDocument,
  ProfileChangeRequest,
} from "@/lib/types";
import jobTitlesData from "@/data/employee_job_titles.json";

const jobTitlesList: string[] = Array.from(
  new Set(
    (
      (jobTitlesData as { departments?: Array<{ titles?: string[] }> })
        ?.departments || []
    ).flatMap((dept) => dept.titles || [])
  )
).sort((a, b) => a.localeCompare(b));

import {
  User,
  MapPin,
  EyeOff,
  Copy,
  CreditCard,
  GraduationCap,
  Briefcase,
  FileText,
  Edit3,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  Phone,
  UserRound,
  MapPinned,
  Upload,
  Download,
  Eye,
  LaptopMinimal,
  Landmark,
  Home,
} from "lucide-react";

import ProfileProgressBar from "./ProfileProgressBar";

interface EmployeeProfileViewProps {
  employee: Employee;
  pendingRequest: ProfileChangeRequest | null;
  departments: Department[];
  educationRecords: Record<string, unknown>[];
}
const skillCategories = technicalSkillsData.categories;
type EmployeeProfileData = Employee & {
  full_name?: string | null;
  name?: string | null;
  role?: string | null;
  department_name?: string | null;
  communication_address?: string | null;
  communication_city?: string | null;
  communication_state?: string | null;
  communication_pincode?: string | null;
  annual_ctc?: number | string | null;
  total_experience?: string | null;
  emergency_contact_2_name?: string | null;
  emergency_contact_2_phone?: string | null;
  emergency_contact_2_relation?: string | null;

  emergency_contact_3_name?: string | null;
  emergency_contact_3_phone?: string | null;
  emergency_contact_3_relation?: string | null;
  pf?: string | null;
  esi?: string | null;
  pt?: string | null;
  tds?: string | null;

 educational_details?: Record<string, string> | null;
professional_certification_name?: string | null;
professional_certification_organization?: string | null;
professional_certification_credential_id?: string | null;
professional_certification_issue_date?: string | null;
professional_certification_expiry_date?: string | null;
technical_skills?: string[] | null;
};

type PeripheralItem = {
  type?: string | null;
  serial?: string | null;
};

type ExtractedDocumentDetails = {
  aadhar_number?: string;
  pan_number?: string;
  passport_number?: string;
  bank_name?: string;
  bank_account_number?: string;
  ifsc_code?: string;
};

type UploadApiResponse = {
  error?: string;
  message?: string;
  document?: EmployeeDocument;
  extractedDetails?: ExtractedDocumentDetails;
};

type ProfileChangeApiResponse = {
  error?: string;
  message?: string;
  notificationWarning?: string;
  request?: ProfileChangeRequest;
  directUpdate?: Record<string, unknown>;
} & Partial<ProfileChangeRequest>;

type GratuityInfo = {
  completedYears: number;
  completedMonths: number;
  serviceYearsText: string;
  gratuityServiceYears: number;
  monthlyBasic: number;
  gratuityAmount: number;
  gratuity5YearTaken: boolean;
  gratuity5YearTakenDate: string | null;
  gratuity5YearTakenAmount: number | null;
  calculationDate: string;
};

type EditFormData = {
  first_name: string;
  last_name: string;
  phone: string;
  date_of_birth: string;
  gender: string;
  blood_group: string;
  marital_status: string;

  address: string;
  city: string;
  state: string;
  pincode: string;

  communication_address: string;
  communication_city: string;
  communication_state: string;
  communication_pincode: string;

  emergency_contact_name: string;
  emergency_contact_phone: string;
  emergency_contact_relation: string;

  emergency_contact_2_name: string;
  emergency_contact_2_phone: string;
  emergency_contact_2_relation: string;

  emergency_contact_3_name: string;
  emergency_contact_3_phone: string;
  emergency_contact_3_relation: string;

  // EDUCATION DETAILS
education_10th_institution: string;
education_10th_board: string;
education_10th_year: string;
education_10th_result_type: string;
education_10th_result: string;

education_12th_institution: string;
education_12th_board: string;
education_12th_year: string;
education_12th_result_type: string;
education_12th_result: string;

education_graduation_institution: string;
education_graduation_board: string;
education_graduation_year: string;
education_graduation_result_type: string;
education_graduation_result: string;

education_post_graduation_institution: string;
education_post_graduation_board: string;
education_post_graduation_year: string;
education_post_graduation_result_type: string;
education_post_graduation_result: string;

education_diploma_institution: string;
education_diploma_board: string;
education_diploma_year: string;
education_diploma_result_type: string;
education_diploma_result: string;

professional_certification_name: string;
professional_certification_organization: string;
professional_certification_credential_id: string;
professional_certification_issue_date: string;
professional_certification_expiry_date: string;

technical_skills: string[];

  department_id: string;
  designation: string;
  probation_end_date: string;
  confirmation_date: string;
  reporting_manager: string;
  work_location: string;

  bank_name: string;
  bank_account_number: string;
  ifsc_code: string;
  pan_number: string;
  aadhar_number: string;
  passport_number: string;

  pf: string;
  esi: string;
  pt: string;
  tds: string;

  accessory_type: string;
  accessory_serial: string;

  peripherals: {
    type: string;
    serial: string;
  }[];
};

const documentTypes = [
  "10th Certificate",
  "12th Certificate",
  "Graduation Certificate",
  "Post-Graduation Certificate",
  "Bank Passbook",
  "Experience Letter",
  "Relieving Letter",
  "Offer Letter",
  "Resume",
  "Aadhar Card",
  "PAN Card",
  "Passport",
  "Other",
];

const MAX_DOCUMENT_SIZE = 5 * 1024 * 1024;

const qualificationSections = [
  {
    sourceKey: "tenth",
    prefix: "education_10th",
    label: "10th Standard",
  },
  {
    sourceKey: "twelfth",
    prefix: "education_12th",
    label: "12th / Intermediate",
  },
  {
    sourceKey: "graduation",
    prefix: "education_graduation",
    label: "Graduation",
  },
  {
    sourceKey: "post_graduation",
    prefix: "education_post_graduation",
    label: "Post-Graduation",
  },
  {
    sourceKey: "diploma",
    prefix: "education_diploma",
    label: "Diploma",
  },
] as const;

function getEducationDetailsForEdit(
  details: Record<string, string> | null | undefined,
  records: Record<string, unknown>[]
): Record<string, string> {
  const mergedDetails = { ...(details ?? {}) };

  for (const section of qualificationSections) {
    const record = records.find(
      (item) =>
        String(item.source_qualification_key ?? "")
          .trim()
          .toLowerCase() === section.sourceKey
    );

    if (!record) continue;

    const recordValues: Record<string, unknown> = {
      institution: record.institution_name,
      board: record.university || record.board,
      year: record.year_of_passing,
      result_type: record.result_type,
      result: record.result_value,
    };

    for (const [field, value] of Object.entries(recordValues)) {
      const key = `${section.prefix}_${field}`;

      if (!String(mergedDetails[key] ?? "").trim()) {
        mergedDetails[key] = String(value ?? "").trim();
      }
    }
  }

  return mergedDetails;
}

function getEducationRecordsForDisplay(
  details: Record<string, string> | null | undefined,
  records: Record<string, unknown>[]
): Record<string, unknown>[] {
  const savedDetails = details ?? {};
  const educationFields = qualificationSections.flatMap((section) =>
    ["institution", "board", "year", "result_type", "result"].map(
      (field) => `${section.prefix}_${field}`
    )
  );
  const hasSavedSnapshot = educationFields.every((field) =>
    Object.prototype.hasOwnProperty.call(savedDetails, field)
  );
  const mappedRecords = qualificationSections.flatMap((section) => {
    const existing = records.find(
      (item) =>
        String(item.source_qualification_key ?? "")
          .trim()
          .toLowerCase() === section.sourceKey
    );
    const savedValue = (field: string, fallback: unknown) => {
      const value = String(
        savedDetails[`${section.prefix}_${field}`] ?? ""
      ).trim();

      return hasSavedSnapshot ? value : value || String(fallback ?? "").trim();
    };

    const row: Record<string, unknown> = {
      ...(existing ?? {}),
      qualification_name:
        existing?.qualification_name ||
        existing?.qualification_type ||
        section.label,
      institution_name: savedValue(
        "institution",
        existing?.institution_name
      ),
      board: savedValue(
        "board",
        existing?.university || existing?.board
      ),
      university: hasSavedSnapshot ? "" : existing?.university ?? "",
      year_of_passing: savedValue(
        "year",
        existing?.year_of_passing
      ),
      result_type: savedValue(
        "result_type",
        existing?.result_type
      ),
      result_value: savedValue(
        "result",
        existing?.result_value
      ),
    };

    const hasDetails = [
      row.institution_name,
      row.board,
      row.university,
      row.course,
      row.specialization,
      row.stream,
      row.year_of_passing,
      row.result_type,
      row.result_value,
      row.result_total,
    ].some((value) => String(value ?? "").trim());

    return hasDetails ? [row] : [];
  });

  const mappedSourceKeys = new Set(
    qualificationSections.map((section) => section.sourceKey)
  );
  const additionalRecords = records.filter(
    (record) =>
      !mappedSourceKeys.has(
        String(record.source_qualification_key ?? "")
          .trim()
          .toLowerCase() as (typeof qualificationSections)[number]["sourceKey"]
      )
  );

  return [...mappedRecords, ...additionalRecords];
}


const emptyEditForm: EditFormData = {
  first_name: "",
  last_name: "",
  phone: "",
  date_of_birth: "",
  gender: "",
  blood_group: "",
  marital_status: "single",

  address: "",
  city: "",
  state: "",
  pincode: "",

  communication_address: "",
  communication_city: "",
  communication_state: "",
  communication_pincode: "",

  emergency_contact_name: "",
  emergency_contact_phone: "",
  emergency_contact_relation: "",

  emergency_contact_2_name: "",
  emergency_contact_2_phone: "",
  emergency_contact_2_relation: "",

  emergency_contact_3_name: "",
  emergency_contact_3_phone: "",
  emergency_contact_3_relation: "",

  department_id: "",
  designation: "",
  probation_end_date: "",
  confirmation_date: "",
  reporting_manager: "",
  work_location: "",

  bank_name: "",
  bank_account_number: "",
  ifsc_code: "",
  pan_number: "",
  aadhar_number: "",
  passport_number: "",

  pf: "",
  esi: "",
  pt: "",
  tds: "",

  accessory_type: "",
  accessory_serial: "",

  // 10th STANDARD
  education_10th_institution: "",
  education_10th_board: "",
  education_10th_year: "",
  education_10th_result_type: "",
  education_10th_result: "",
  
  // 12th / INTERMEDIATE
  education_12th_institution: "",
  education_12th_board: "",
  education_12th_year: "",
  education_12th_result_type: "",
  education_12th_result: "",

  // GRADUATION
  education_graduation_institution: "",
  education_graduation_board: "",
  education_graduation_year: "",
  education_graduation_result_type: "",
  education_graduation_result: "",

  // POST-GRADUATION
  education_post_graduation_institution: "",
  education_post_graduation_board: "",
  education_post_graduation_year: "",
  education_post_graduation_result_type: "",
  education_post_graduation_result: "",

  // DIPLOMA
  education_diploma_institution: "",
  education_diploma_board: "",
  education_diploma_year: "",
  education_diploma_result_type: "",
  education_diploma_result: "",
// PROFESSIONAL CERTIFICATION
professional_certification_name: "",
professional_certification_organization: "",
professional_certification_credential_id: "",
professional_certification_issue_date: "",
professional_certification_expiry_date: "",

technical_skills: [],

  peripherals: [],
};

type EditSection =
  | "all"
  | "personal"
  | "address"
  | "education"
  | "bank"
  | "employment"
  | "document"
  | "statutory"
   | "certification"
   |"photo"

  | "accessory"
  | null;

const inputClass = "w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";

const labelClass = "block mb-2 text-xs font-bold text-slate-700 uppercase tracking-wider";

type ProfileTabId =
  | "personal"
  | "address"
  | "education"
  | "certifications"
  | "bank"
  | "employment"
  | "document"
  | "statutory"
  | "accessory"
  | "gratuity"
  | "resignation";

interface ProfileTab {
  id: ProfileTabId;
  label: string;
  icon: typeof User;
}

export default function EmployeeProfileView({
  employee,
  pendingRequest: initialPendingRequest,
  departments,
  educationRecords,
}: EmployeeProfileViewProps) {
  const router = useRouter();
  const employeeData = employee as EmployeeProfileData;
  const displayedEducationRecords = getEducationRecordsForDisplay(
    employeeData.educational_details,
    educationRecords
  );

  const employeeFullName =
    [employeeData.first_name, employeeData.last_name]
      .filter(Boolean)
      .join(" ") ||
    employeeData.full_name ||
    employeeData.name ||
    "Employee";

  
  const departmentName = () => {
    const department = departments.find(
      (item) =>
        String(item?.id ?? "") ===
        String(employeeData.department_id ?? "")
    );

    return (
      department?.name ||
      employeeData.department_name ||
      "Not specified"
    );
  };
  
const [activeTab, setActiveTab] = useState<ProfileTabId>("personal");
  

  const [isEditModalOpen, setIsEditModalOpen] =
    useState(false);
  

  const [revealedNumbers, setRevealedNumbers] = useState<Record<string, boolean>>({});

  const toggleRevealedNumber = (field: string) => {
    setRevealedNumbers((prev) => ({
      ...prev,
      [field]: !prev[field],
    }));
  };

  const copySensitiveValue = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch (error) {
      console.error("Failed to copy value:", error);
    }
  };
  const [editSection, setEditSection] =
    useState<EditSection>(null);

  const [pendingRequest, setPendingRequest] =
    useState<ProfileChangeRequest | null>(
      initialPendingRequest
    );

  const [loading, setLoading] =
    useState(false);

  const [successMessage, setSuccessMessage] =
    useState<string | null>(null);

  const [notificationWarning, setNotificationWarning] =
    useState<string | null>(null);

  const [errorMessage, setErrorMessage] =
    useState<string | null>(null);

  const [gratuity, setGratuity] = useState<GratuityInfo | null>(null);
  const [gratuityLoading, setGratuityLoading] = useState(false);
  const [gratuityError, setGratuityError] = useState<string | null>(null);

  const [editFormData, setEditFormData] =
    useState<EditFormData>({
      ...emptyEditForm,
    });

  useEffect(() => {
    if (activeTab !== "gratuity") {
      return;
    }

    let cancelled = false;

    const loadGratuity = async () => {
      setGratuityLoading(true);
      setGratuityError(null);

      try {
        const response = await fetch(
          `/api/employees/${encodeURIComponent(String(employeeData.id))}/gratuity`,
          { cache: "no-store" }
        );
        const result = (await response.json()) as GratuityInfo & {
          error?: string;
        };

        if (!response.ok) {
          throw new Error(
            result.error || "Failed to load gratuity details."
          );
        }

        if (!cancelled) {
          setGratuity(result);
        }
      } catch (error: unknown) {
        if (!cancelled) {
          setGratuityError(
            error instanceof Error
              ? error.message
              : "Failed to load gratuity details."
          );
        }
      } finally {
        if (!cancelled) {
          setGratuityLoading(false);
        }
      }
    };

    void loadGratuity();

    return () => {
      cancelled = true;
    };
  }, [activeTab, employeeData.id]);

const [skillSearch, setSkillSearch] = useState("");
const [selectedSkillCategory, setSelectedSkillCategory] =
  useState("All");

  const [profilePhotoUrl, setProfilePhotoUrl] =
    useState<string | null>(
      employeeData.profile_photo_url || null
    );
  const [isProfilePhotoUploading, setIsProfilePhotoUploading] =
    useState(false);
  const profilePhotoInputRef = useRef<HTMLInputElement | null>(null);

  const [documents, setDocuments] = useState<EmployeeDocument[]>([]);


  const [sensitiveDocumentIds, setSensitiveDocumentIds] = useState<Record<string, string>>({});

  const sensitiveDocumentIdsRef = useRef<Record<string, string>>({});


  const [requestDocumentType, setRequestDocumentType] =
    useState("Bank Passbook");

  const [requestDocumentError, setRequestDocumentError] =
    useState<string | null>(null);

  const [requestDocumentUploading, setRequestDocumentUploading] =
    useState(false);

  const requestDocumentInputRef =
    useRef<HTMLInputElement | null>(null);


  const [savedBankDetails, setSavedBankDetails] = useState({
    bank_name: employeeData.bank_name ?? "",
    bank_account_number: employeeData.bank_account_number ?? "",
    ifsc_code: employeeData.ifsc_code ?? "",
  });

  const [isUploading, setIsUploading] =
    useState(false);

  const [documentError, setDocumentError] =
    useState<string | null>(null);

  const [docType, setDocType] =
    useState<string>("Resume");

  const [documentName, setDocumentName] =
    useState("");

  const documentFileInputRef =
    useRef<HTMLInputElement | null>(null);

    const [certificationDocumentId, setCertificationDocumentId] =
  useState<string | null>(null);

const [isCertificationUploading, setIsCertificationUploading] =
  useState(false);
  
    const skillCategories = technicalSkillsData.categories;

const filteredSkills = [
  ...new Set(
    skillCategories
      .filter(
        (category) =>
          selectedSkillCategory === "All" ||
          category.name === selectedSkillCategory
      )
      .flatMap((category) => category.skills)
      .filter(
        (skill) =>
          skill.toLowerCase().includes(skillSearch.trim().toLowerCase()) &&
          !(editFormData.technical_skills ?? []).includes(skill)
      )
  ),
].slice(0, 10);

const addTechnicalSkill = (skill: string) => {
  const newSkill = skill.trim();

  if (!newSkill) return;

  setEditFormData((prev) => {
    const existingSkills = prev.technical_skills ?? [];

    const alreadyExists = existingSkills.some(
      (item) => item.toLowerCase() === newSkill.toLowerCase()
    );

    if (alreadyExists) return prev;

    return {
      ...prev,
      technical_skills: [...existingSkills, newSkill],
    };
  });

  setSkillSearch("");
};

const removeTechnicalSkill = (skill: string) => {
  setEditFormData((prev) => ({
    ...prev,
    technical_skills: prev.technical_skills.filter(
      (item) => item !== skill
    ),
  }));
};

  /* ============================================================
     OPEN PROFILE EDIT
  ============================================================ */

  const openEditSection = (section: EditSection) => {
    const data = employeeData;

    const education = getEducationDetailsForEdit(
      data.educational_details,
      educationRecords
    );
    const dateOfBirth =
      typeof data.date_of_birth === "string"
        ? data.date_of_birth.slice(0, 10)
        : "";

    setEditFormData({
      first_name: data.first_name || "",
      last_name: data.last_name || "",
      phone: data.phone || "",
      date_of_birth:
        /^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)
          ? dateOfBirth
          : "",
      gender: data.gender || "",
      blood_group: data.blood_group || "",
      marital_status: data.marital_status || "single",

      address: data.permanent_address || "",
      city: data.permanent_city || "",
      state: data.permanent_state || "",
      pincode: data.permanent_pincode || "",

      communication_address: data.communication_address || "",
      communication_city: data.communication_city || "",
      communication_state: data.communication_state || "",
      communication_pincode: data.communication_pincode || "",

      emergency_contact_name: data.emergency_contact_name || "",
      emergency_contact_phone: data.emergency_contact_phone || "",
      emergency_contact_relation: data.emergency_contact_relation || "",

      emergency_contact_2_name: data.emergency_contact_2_name || "",
      emergency_contact_2_phone: data.emergency_contact_2_phone || "",
      emergency_contact_2_relation: data.emergency_contact_2_relation || "",

      emergency_contact_3_name: data.emergency_contact_3_name || "",
      emergency_contact_3_phone: data.emergency_contact_3_phone || "",
      emergency_contact_3_relation: data.emergency_contact_3_relation || "",

      department_id: data.department_id || "",
      designation: data.designation || "",
      probation_end_date: data.probation_end_date || "",
      confirmation_date: data.confirmation_date || "",
      reporting_manager: data.reporting_manager || "",
      work_location: data.work_location || "",

      bank_name: data.bank_name || "",
      bank_account_number: data.bank_account_number || "",
      ifsc_code: data.ifsc_code || "",
      pan_number: data.pan_number || "",
      aadhar_number: data.aadhar_number || "",
      passport_number: data.passport_number || "",

      pf: data.uan_number || "",
      esi: data.esi_number || "",
      pt: data.pt_number || "",
      tds: data.tds_eligible ? "Yes" : "",

      // EDUCATION DETAILS

// EDUCATION DETAILS

// EDUCATION DETAILS

// 10th Standard
education_10th_institution: education.education_10th_institution || "",
education_10th_board: education.education_10th_board || "",
education_10th_year: education.education_10th_year || "",
education_10th_result_type: education.education_10th_result_type || "",
education_10th_result: education.education_10th_result || "",

// 12th / Intermediate
education_12th_institution: education.education_12th_institution || "",
education_12th_board: education.education_12th_board || "",
education_12th_year: education.education_12th_year || "",
education_12th_result_type: education.education_12th_result_type || "",
education_12th_result: education.education_12th_result || "",

// Graduation
education_graduation_institution: education.education_graduation_institution || "",
education_graduation_board: education.education_graduation_board || "",
education_graduation_year: education.education_graduation_year || "",
education_graduation_result_type: education.education_graduation_result_type || "",
education_graduation_result: education.education_graduation_result || "",

// Post-Graduation
education_post_graduation_institution: education.education_post_graduation_institution || "",
education_post_graduation_board: education.education_post_graduation_board || "",
education_post_graduation_year: education.education_post_graduation_year || "",
education_post_graduation_result_type: education.education_post_graduation_result_type || "",
education_post_graduation_result: education.education_post_graduation_result || "",

// Diploma
education_diploma_institution: education.education_diploma_institution || "",
education_diploma_board: education.education_diploma_board || "",
education_diploma_year: education.education_diploma_year || "",
education_diploma_result_type: education.education_diploma_result_type || "",
education_diploma_result: education.education_diploma_result || "",
// PROFESSIONAL CERTIFICATION
// PROFESSIONAL CERTIFICATION
professional_certification_name:
  data.professional_certification_name || "",

professional_certification_organization:
  data.professional_certification_organization || "",

professional_certification_credential_id:
  data.professional_certification_credential_id || "",

professional_certification_issue_date:
  data.professional_certification_issue_date || "",

professional_certification_expiry_date:
  data.professional_certification_expiry_date || "",

// TECHNICAL SKILLS
technical_skills: Array.isArray(data.technical_skills)
  ? data.technical_skills
  : [],

      accessory_type: data.accessory_type || "",
      accessory_serial: data.accessory_serial || "",

      peripherals: Array.isArray(data.peripherals)
        ? data.peripherals.map((item) => ({
            type: item.type || "",
            serial: item.serial || "",
          }))
        : [],
    });

    setSuccessMessage(null);
    setNotificationWarning(null);
    setErrorMessage(null);
    setDocumentError(null);
    setEditSection(section);

    sensitiveDocumentIdsRef.current = {};
    setSensitiveDocumentIds({});
    setIsEditModalOpen(true);
  };

// certification file upload handler
const handleCertificationFileChange = async (
  e: React.ChangeEvent<HTMLInputElement>
) => {
  const file = e.target.files?.[0];

  if (!file) return;

  // File size validation (5 MB)
  if (file.size > 5 * 1024 * 1024) {
    toast.error("Certificate file must be smaller than 5 MB.");
    e.target.value = "";
    return;
  }

  try {
    setIsCertificationUploading(true);

    const formData = new FormData();
    formData.append("file", file);
    formData.append("employee_id", employeeData.id);
    formData.append("document_type", "Professional Certification");
    formData.append("document_name", file.name);

    const response = await fetch("/api/upload", {
      method: "POST",
      body: formData,
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data?.error ||
          data?.message ||
          "Certificate upload failed."
      );
    }

    const documentId = data?.document?.id;

    if (!documentId) {
      throw new Error(
        "Certificate uploaded, but document ID was not returned."
      );
    }

    setCertificationDocumentId(documentId);

    toast.success("Certificate uploaded successfully.");
  } catch (error) {
    console.error("Certificate upload error:", error);

    toast.error(
      error instanceof Error
        ? error.message
        : "Certificate upload failed."
    );
  } finally {
    setIsCertificationUploading(false);
  }
};
  /* ============================================================
     CLOSE PROFILE EDIT
  ============================================================ */

  const closeEditModal = () => {
    setIsEditModalOpen(false);
    setEditSection(null);
    setLoading(false);
    setErrorMessage(null);
    sensitiveDocumentIdsRef.current = {};
    setSensitiveDocumentIds({});
  };


  /* ============================================================
     PROFILE PHOTO SYNC
  ============================================================ */

 useEffect(() => {
  const syncProfilePhoto = () => {
    try {
      const savedPhoto =
        window.localStorage.getItem("profile-avatar-url");

      // Prefer the latest uploaded photo.
      // Fall back to the database photo only if no saved photo exists.
      setProfilePhotoUrl(
        savedPhoto || employeeData.profile_photo_url || null
      );
    } catch (error) {
      console.error(
        "Unable to restore profile photo:",
        error
      );

      setProfilePhotoUrl(
        employeeData.profile_photo_url || null
      );
    }
  };

  const handlePhotoUpdate = (event: Event) => {
    const customEvent = event as CustomEvent<{
      avatarUrl?: string | null;
    }>;

    const newAvatarUrl = customEvent.detail?.avatarUrl;

    if (!newAvatarUrl) return;

    setProfilePhotoUrl(newAvatarUrl);

    try {
      window.localStorage.setItem(
        "profile-avatar-url",
        newAvatarUrl
      );
    } catch (error) {
      console.error(
        "Unable to save profile photo:",
        error
      );
    }
  };

  syncProfilePhoto();

  window.addEventListener(
    "profile-photo-updated",
    handlePhotoUpdate
  );

  window.addEventListener(
    "employee-profile-photo-updated",
    handlePhotoUpdate
  );

  return () => {
    window.removeEventListener(
      "profile-photo-updated",
      handlePhotoUpdate
    );

    window.removeEventListener(
      "employee-profile-photo-updated",
      handlePhotoUpdate
    );
  };
}, [employeeData.profile_photo_url]);

 const handleProfilePhotoUpload = async (
   event: ChangeEvent<HTMLInputElement>
 ) => {
   const input = event.currentTarget;
   const file = input.files?.[0];
   if (!file) return;

   input.value = "";

   if (
     !["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(
       file.type
     )
   ) {
     toast.error("Upload a JPG, PNG, or WEBP image.");
     return;
   }

   if (file.size === 0 || file.size > 5 * 1024 * 1024) {
     toast.error("Image size must be greater than 0 and less than 5 MB.");
     return;
   }

   setIsProfilePhotoUploading(true);

   try {
     const formData = new FormData();
     formData.append("file", file);

     const response = await fetch("/api/profile/photo", {
       method: "POST",
       body: formData,
       credentials: "include",
       cache: "no-store",
     });
     const result = await response.json();

     if (!response.ok || !result.avatarUrl) {
       throw new Error(
         result.error || "Failed to upload profile photo."
       );
     }

     setProfilePhotoUrl(result.avatarUrl);

     try {
       window.localStorage.setItem(
         "profile-avatar-url",
         result.avatarUrl
       );
     } catch (error) {
       console.error("Unable to save profile photo locally:", error);
     }

     const photoUpdatedEvent = new CustomEvent("profile-photo-updated", {
       detail: { avatarUrl: result.avatarUrl },
     });
     window.dispatchEvent(photoUpdatedEvent);
     window.dispatchEvent(
       new CustomEvent("employee-profile-photo-updated", {
         detail: { avatarUrl: result.avatarUrl },
       })
     );
     toast.success("Profile photo updated successfully.");
   } catch (error) {
     console.error("Profile photo upload failed:", error);
     toast.error(
       error instanceof Error
         ? error.message
         : "Failed to upload profile photo."
     );
   } finally {
     setIsProfilePhotoUploading(false);
   }
 };

 /* ============================================================
    LOAD DOCUMENTS
 ============================================================ */

  useEffect(() => {
    let cancelled = false;

    const loadDocuments = async () => {
      if (!employeeData.id) return;

      try {
        const response = await fetch(
          `/api/documents?employee_id=${encodeURIComponent(
            String(employeeData.id)
          )}`,
          {
            method: "GET",
            cache: "no-store",
          }
        );

        if (!response.ok) {
          const message = await response.text();
          throw new Error(message || "Failed to load documents");
        }

        const data = (await response.json()) as
          | EmployeeDocument[]
          | { documents?: EmployeeDocument[] };

        if (cancelled) return;

        const loadedDocuments: EmployeeDocument[] = Array.isArray(data)
          ? data
          : Array.isArray(data.documents)
            ? data.documents
            : [];

        
        const latestByType = new Map<string, EmployeeDocument>();

        for (const doc of loadedDocuments) {
          const status = String(doc.verification_status ?? "")
            .trim()
            .toLowerCase();

          // Never display documents that have been superseded.
          if (["rejected", "superseded"].includes(status)) continue;

          const type = String(doc.document_type ?? "")
            .trim()
            .toLowerCase();

          if (!type) continue;

          // These categories can legitimately contain multiple documents.
          const allowsMultiple = [
            "experience letter",
            "other",
          ].includes(type);

          if (allowsMultiple) {
            latestByType.set(`${type}-${doc.id}`, doc);
            continue;
          }

          const existing = latestByType.get(type);

          if (
            !existing ||
            new Date(doc.uploaded_at ?? 0).getTime() >
              new Date(existing.uploaded_at ?? 0).getTime()
          ) {
            latestByType.set(type, doc);
          }
        }

        setDocuments(Array.from(latestByType.values()).sort((a, b) => new Date(b.uploaded_at ?? 0).getTime() - new Date(a.uploaded_at ?? 0).getTime()));


        

      const approvedPassbook = loadedDocuments
        .filter(
          (doc) =>
            String(doc.document_type ?? "").trim().toLowerCase() ===
              "bank passbook" &&
            String(doc.verification_status ?? "").trim().toLowerCase() ===
              "approved"
        )
        .sort(
          (a, b) =>
            new Date(b.uploaded_at ?? 0).getTime() -
            new Date(a.uploaded_at ?? 0).getTime()
        )[0];

      setSavedBankDetails({
        bank_name:
          approvedPassbook?.bank_name ??
          employeeData.bank_name ??
          "",
        bank_account_number:
          approvedPassbook?.bank_account_number ??
          employeeData.bank_account_number ??
          "",
        ifsc_code:
          approvedPassbook?.ifsc_code ??
          employeeData.ifsc_code ??
          "",
      });

      } catch (error) {
        console.error("Failed to load employee documents:", error);
      }
    };

    loadDocuments();

    return () => {
      cancelled = true;
    };
  }, [
    employeeData.id,
    employeeData.bank_name,
    employeeData.bank_account_number,
    employeeData.ifsc_code,
  ]);

  /* ============================================================
     INPUT CHANGE
  ============================================================ */

  const handleInputChange = (
    e: ChangeEvent<
      HTMLInputElement |
      HTMLTextAreaElement |
      HTMLSelectElement
    >
  ) => {
    const {
      name,
      value,
    } = e.target;

    setEditFormData(
      (previous) => ({
        ...previous,
        [name]: value,
      })
    );
  };

  /* ============================================================
     DOCUMENT UPLOAD
  ============================================================ */

  const handleFileChange = async (
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file =
      e.target.files?.[0];

    if (!file) {
      return;
    }

    if (
      file.size >
      MAX_DOCUMENT_SIZE
    ) {
      setDocumentError(
        "File size exceeds 5MB limit"
      );

      e.target.value = "";
      return;
    }

    if (!employeeData.id) {
      setDocumentError(
        "Employee ID is required to upload documents"
      );

      e.target.value = "";
      return;
    }

    setIsUploading(true);
    setDocumentError(null);

    try {
      const trimmedDocumentName =
        documentName.trim() ||
        file.name;

      const formData =
        new FormData();

      formData.append(
        "file",
        file
      );

      formData.append(
        "document_type",
        docType
      );

      formData.append(
        "document_name",
        trimmedDocumentName
      );

      formData.append(
        "employee_id",
        String(employeeData.id)
      );

      const response =
        await fetch(
          "/api/upload",
          {
            method: "POST",
            body: formData,
          }
        );

      const contentType =
        response.headers.get(
          "content-type"
        ) || "";

      let data: UploadApiResponse;

      if (
        contentType.includes(
          "application/json"
        )
      ) {
        data = (await response.json()) as UploadApiResponse;      
      } else {
        const text =
          await response.text();

        throw new Error(
          text ||
            "Upload failed"
        );
      }

      if (!response.ok) {
        throw new Error(
          data?.error ||
            "Upload failed"
        );
      }

      if (!data?.document) {
        throw new Error(
          "Document was uploaded but not saved"
        );
      }
      closeEditModal();

      const newDocument = data.document;
      const extracted = data?.extractedDetails;

      const sensitiveTypes = [
        "Aadhar Card",
        "Aadhaar Card",
        "PAN Card",
        "Passport",
        "Bank Passbook",
      ];

      if (
        sensitiveTypes.some(
          (type) =>
            type.toLowerCase() ===
            String(newDocument.document_type ?? "").trim().toLowerCase()
        ) &&
        newDocument.id
      ) {
      const documentTypeKey = String(newDocument.document_type)
        .trim()
        .toLowerCase();

      const updatedDocumentIds = {
        ...sensitiveDocumentIdsRef.current,
        [documentTypeKey]: String(newDocument.id),
      };

      sensitiveDocumentIdsRef.current = updatedDocumentIds;
      setSensitiveDocumentIds(updatedDocumentIds);
      }


      if (extracted && typeof extracted === "object") {
        setEditFormData((previous) => ({
          ...previous,
          ...(extracted.aadhar_number ? { aadhar_number: extracted.aadhar_number } : {}),
          ...(extracted.pan_number ? { pan_number: extracted.pan_number } : {}),
          ...(extracted.passport_number ? { passport_number: extracted.passport_number } : {}),
          ...(extracted.bank_name ? { bank_name: extracted.bank_name } : {}),
          ...(extracted.bank_account_number ? { bank_account_number: extracted.bank_account_number } : {}),
          ...(extracted.ifsc_code ? { ifsc_code: extracted.ifsc_code } : {}),
        }));
      }

      setDocuments((previous) => {
        const allowsMultiple = [
          "Experience Letter",
          "Other",
        ].includes(newDocument.document_type);

        if (allowsMultiple) {
          return [...previous, newDocument];
        }

        return [
          ...previous.filter(
            (doc) =>
              doc.document_type !== newDocument.document_type
          ),
          newDocument,
        ];
      });

      if (
        String(newDocument.document_type ?? "")
          .trim()
          .toLowerCase() === "bank passbook"
      ) {
        const refreshResponse = await fetch(
          `/api/documents?employee_id=${encodeURIComponent(
            String(employeeData.id)
          )}`,
          {
            method: "GET",
            cache: "no-store",
          }
        );

        if (refreshResponse.ok) {
          const refreshData = await refreshResponse.json();

          const refreshedDocuments: EmployeeDocument[] =
            Array.isArray(refreshData?.documents)
              ? refreshData.documents
              : Array.isArray(refreshData)
                ? refreshData
                : [];

          setDocuments(() => {
            const latestByType = new Map<string, EmployeeDocument>();

            for (const doc of refreshedDocuments) {
              if (
                String(doc.verification_status ?? "").toLowerCase() === "superseded"
              ) {
                continue;
              }

              const type = String(doc.document_type ?? "").trim().toLowerCase();

              // Experience Letters and Other documents may have multiple uploads.
              const allowsMultiple = ["experience letter", "other"].includes(type);

              if (allowsMultiple) {
                latestByType.set(`${type}-${doc.id}`, doc);
                continue;
              }

              const existing = latestByType.get(type);

              if (
                !existing ||
                new Date(doc.uploaded_at ?? 0).getTime() >
                  new Date(existing.uploaded_at ?? 0).getTime()
              ) {
                latestByType.set(type, doc);
              }
            }

            return Array.from(latestByType.values());
          });

          
          const approvedPassbook = refreshedDocuments
            .filter(
              (doc) =>
                String(doc.document_type ?? "").trim().toLowerCase() === "bank passbook" &&
                String(doc.verification_status ?? "").trim().toLowerCase() === "approved"
              )
            .sort(
              (a, b) =>
                new Date(b.uploaded_at ?? 0).getTime() -
                new Date(a.uploaded_at ?? 0).getTime()
            )[0] ;

            setSavedBankDetails({
              bank_name: approvedPassbook?.bank_name ?? employeeData.bank_name ?? "",
              bank_account_number:
                approvedPassbook?.bank_account_number ??
                employeeData.bank_account_number ??
                "",
              ifsc_code: approvedPassbook?.ifsc_code ?? employeeData.ifsc_code ?? "",
            });
            

          setSavedBankDetails({
            bank_name:
              approvedPassbook?.bank_name ??
              employeeData.bank_name ??
              "",
            bank_account_number:
              approvedPassbook?.bank_account_number ??
              employeeData.bank_account_number ??
              "",
            ifsc_code:
              approvedPassbook?.ifsc_code ??
              employeeData.ifsc_code ??
              "",
          });

        }

        
        
      }

      setDocumentName("");
      setDocumentError(null);
      // setIsEditModalOpen(false);
    } catch (error: unknown) {
      console.error(
        "Document upload error:",
        error
      );

      setDocumentError(
        error instanceof Error
          ? error.message
          : "Failed to upload file"
      );
    }finally {
      setIsUploading(false);
      e.target.value = "";
    }
  };



  const handleRequestDocumentUpload = async (
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    // Reset immediately so the same file can be selected again after an error.
    input.value = "";

    if (file.size > MAX_DOCUMENT_SIZE) {
      setRequestDocumentError("File size exceeds the 5MB limit.");
      return;
    }

    if (!employeeData.id) {
      setRequestDocumentError("Employee ID is missing. Please refresh and try again.");
      return;
    }

    const selectedType = requestDocumentType.trim();
    const normalizedSelectedType = selectedType.toLowerCase();

    const supportedSensitiveTypes = new Set([
      "bank passbook",
      "aadhar card",
      "aadhaar card",
      "pan card",
      "passport",
    ]);

    if (!supportedSensitiveTypes.has(normalizedSelectedType)) {
      setRequestDocumentError(
        "Choose Bank Passbook, Aadhaar/Aadhar Card, PAN Card, or Passport."
      );
      return;
    }

    setRequestDocumentUploading(true);
    setRequestDocumentError(null);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("document_type", selectedType);
      formData.append("document_name", file.name);
      formData.append("employee_id", String(employeeData.id));

      const response = await fetch("/api/upload", {
        method: "POST",
        body: formData,
        cache: "no-store",
      });

      const contentType = response.headers.get("content-type") || "";
      let data: UploadApiResponse | null = null;

      if (contentType.includes("application/json")) {
        data = (await response.json()) as UploadApiResponse;
      } else {
        const responseText = await response.text();
        throw new Error(
          responseText ||
            `Upload endpoint returned an unexpected response (HTTP ${response.status}).`
        );
      }

      if (!response.ok) {
        throw new Error(
          data?.error ||
            data?.message ||
            `Document upload failed (HTTP ${response.status}).`
        );
      }

      // /api/upload is expected to return { document, extractedDetails? }.
      const uploadedDocument = data?.document;

      if (!uploadedDocument?.id) {
        console.error("[SUPPORTING DOCUMENT] Unexpected upload response:", data);
        throw new Error(
          "The upload endpoint did not return a saved document ID. Check the /api/upload response."
        );
      }

      const returnedType = String(uploadedDocument.document_type || selectedType)
        .trim()
        .toLowerCase();

      // Normalize the spelling variants used by the app and database.
      const canonicalType =
        returnedType === "aadhaar card" || returnedType === "aadhar card"
          ? "aadhar card"
          : returnedType;

      const selectedCanonicalType =
        normalizedSelectedType === "aadhaar card" ||
        normalizedSelectedType === "aadhar card"
          ? "aadhar card"
          : normalizedSelectedType;

      if (canonicalType !== selectedCanonicalType) {
        console.error("[SUPPORTING DOCUMENT] Type mismatch:", {
          selectedType,
          returnedType,
          response: data,
        });
        throw new Error(
          `Selected "${selectedType}", but the server saved "${uploadedDocument.document_type}". Please check the document type in /api/upload.`
        );
      }

      const updatedIds = {
        ...sensitiveDocumentIdsRef.current,
        [canonicalType]: String(uploadedDocument.id),
      };

      // Update the ref immediately: form submission can happen before React rerenders.
      sensitiveDocumentIdsRef.current = updatedIds;
      setSensitiveDocumentIds(updatedIds);

      setDocuments((previous) => [
        ...previous.filter(
          (item) =>
            String(item.document_type || "").trim().toLowerCase() !==
            returnedType
        ),
        uploadedDocument as EmployeeDocument,
      ]);

      const extracted = data?.extractedDetails;
      if (extracted && typeof extracted === "object") {
        setEditFormData((previous) => ({
          ...previous,
          ...(extracted.aadhar_number
            ? { aadhar_number: extracted.aadhar_number }
            : {}),
          ...(extracted.pan_number
            ? { pan_number: extracted.pan_number }
            : {}),
          ...(extracted.passport_number
            ? { passport_number: extracted.passport_number }
            : {}),
          ...(extracted.bank_name
            ? { bank_name: extracted.bank_name }
            : {}),
          ...(extracted.bank_account_number
            ? { bank_account_number: extracted.bank_account_number }
            : {}),
          ...(extracted.ifsc_code
            ? { ifsc_code: extracted.ifsc_code }
            : {}),
        }));
      }

      console.info("[SUPPORTING DOCUMENT] Uploaded and linked locally:", {
        documentType: canonicalType,
        documentId: uploadedDocument.id,
        capturedDocumentTypes: Object.keys(updatedIds),
      });

      toast.success(`${selectedType} uploaded successfully.`);
    } catch (error: unknown) {
      console.error("[SUPPORTING DOCUMENT] Upload failed:", error);
      setRequestDocumentError(
        error instanceof Error
          ? error.message
          : "Document upload failed. Check the browser console and /api/upload response."
      );
    } finally {
      setRequestDocumentUploading(false);
    }
  };


  /* ============================================================
     PROFILE CHANGE REQUEST
  ============================================================ */

  const handleFormSubmit = async (
    e: FormEvent<HTMLFormElement>
  ) => {
    e.preventDefault();

if (
  loading ||
  requestDocumentUploading ||
  isProfilePhotoUploading ||
  isCertificationUploading
) {
  return;
}

    setLoading(true);
    setSuccessMessage(null);
    setNotificationWarning(null);
    setErrorMessage(null);

    try {
      const changedFields: Record<
        string,
        unknown
      > = {};

      const previousValues: Record<
        string,
        unknown
      > = {};

      const comparisons: Record<
        string,
        unknown
      > = {
        first_name: editFormData.first_name,
        last_name: editFormData.last_name,
        phone: editFormData.phone,
        date_of_birth: editFormData.date_of_birth,
        gender: editFormData.gender,
        blood_group: editFormData.blood_group,
        marital_status: editFormData.marital_status,
        permanent_address: editFormData.address,
        permanent_city: editFormData.city,
        permanent_state: editFormData.state,
        permanent_pincode: editFormData.pincode,
        communication_address: editFormData.communication_address,
        communication_city: editFormData.communication_city,
        communication_state: editFormData.communication_state,
        communication_pincode: editFormData.communication_pincode,
        emergency_contact_name: editFormData.emergency_contact_name,
        emergency_contact_phone: editFormData.emergency_contact_phone,
        emergency_contact_relation: editFormData.emergency_contact_relation,
        emergency_contact_2_name: editFormData.emergency_contact_2_name,
        emergency_contact_2_phone: editFormData.emergency_contact_2_phone,
        emergency_contact_2_relation: editFormData.emergency_contact_2_relation,
        emergency_contact_3_name: editFormData.emergency_contact_3_name,
        emergency_contact_3_phone: editFormData.emergency_contact_3_phone,
        emergency_contact_3_relation: editFormData.emergency_contact_3_relation,
        department_id: editFormData.department_id,
        designation: editFormData.designation,
        probation_end_date: editFormData.probation_end_date,
        confirmation_date: editFormData.confirmation_date,
        reporting_manager: editFormData.reporting_manager,
        work_location: editFormData.work_location,
        bank_name: editFormData.bank_name,
        bank_account_number: editFormData.bank_account_number,
        ifsc_code: editFormData.ifsc_code,
        pan_number: editFormData.pan_number,
        aadhar_number: editFormData.aadhar_number,
        passport_number: editFormData.passport_number,
        pf: editFormData.pf,
        esi: editFormData.esi,
        pt: editFormData.pt,
        tds: editFormData.tds,
accessory_type: editFormData.accessory_type,
accessory_serial: editFormData.accessory_serial,
peripherals: editFormData.peripherals,

// EDUCATION DETAILS
education_10th_institution: editFormData.education_10th_institution,
education_10th_board: editFormData.education_10th_board,
education_10th_year: editFormData.education_10th_year,
education_10th_result_type: editFormData.education_10th_result_type,
education_10th_result: editFormData.education_10th_result,

education_12th_institution: editFormData.education_12th_institution,
education_12th_board: editFormData.education_12th_board,
education_12th_year: editFormData.education_12th_year,
education_12th_result_type: editFormData.education_12th_result_type,
education_12th_result: editFormData.education_12th_result,

education_graduation_institution: editFormData.education_graduation_institution,
education_graduation_board: editFormData.education_graduation_board,
education_graduation_year: editFormData.education_graduation_year,
education_graduation_result_type: editFormData.education_graduation_result_type,
education_graduation_result: editFormData.education_graduation_result,

education_post_graduation_institution: editFormData.education_post_graduation_institution,
education_post_graduation_board: editFormData.education_post_graduation_board,
education_post_graduation_year: editFormData.education_post_graduation_year,
education_post_graduation_result_type: editFormData.education_post_graduation_result_type,
education_post_graduation_result: editFormData.education_post_graduation_result,

education_diploma_institution: editFormData.education_diploma_institution,
education_diploma_board: editFormData.education_diploma_board,
education_diploma_year: editFormData.education_diploma_year,
education_diploma_result_type: editFormData.education_diploma_result_type,
education_diploma_result: editFormData.education_diploma_result,

// PROFESSIONAL CERTIFICATION
// PROFESSIONAL CERTIFICATION
professional_certification_name:
  editFormData.professional_certification_name,

professional_certification_organization:
  editFormData.professional_certification_organization,

professional_certification_credential_id:
  editFormData.professional_certification_credential_id,

professional_certification_issue_date:
  editFormData.professional_certification_issue_date,

professional_certification_expiry_date:
  editFormData.professional_certification_expiry_date,

// TECHNICAL SKILLS
technical_skills:
  editFormData.technical_skills,

      };

      const fieldMap: Record<
        string,
        keyof EmployeeProfileData
     > = {
        first_name: "first_name",
        last_name: "last_name",
        phone: "phone",
        date_of_birth: "date_of_birth",
        gender: "gender",
        blood_group: "blood_group",
        marital_status: "marital_status",
        permanent_address: "permanent_address",
        permanent_city: "permanent_city",
        permanent_state: "permanent_state",
        permanent_pincode: "permanent_pincode",
        communication_address: "communication_address",
        communication_city: "communication_city",
        communication_state: "communication_state",
        communication_pincode: "communication_pincode",
        emergency_contact_name: "emergency_contact_name",
        emergency_contact_phone: "emergency_contact_phone",
        emergency_contact_relation: "emergency_contact_relation",
        emergency_contact_2_name: "emergency_contact_2_name",
        emergency_contact_2_phone: "emergency_contact_2_phone",
        emergency_contact_2_relation: "emergency_contact_2_relation",
        emergency_contact_3_name: "emergency_contact_3_name",
        emergency_contact_3_phone: "emergency_contact_3_phone",
        emergency_contact_3_relation: "emergency_contact_3_relation",
        department_id: "department_id",
        designation: "designation",
        probation_end_date: "probation_end_date",
        confirmation_date: "confirmation_date",
        reporting_manager: "reporting_manager",
        work_location: "work_location",
        bank_name: "bank_name",
        bank_account_number: "bank_account_number",
        ifsc_code: "ifsc_code",
        pan_number: "pan_number",
        aadhar_number: "aadhar_number",
        passport_number: "passport_number",
        pf: "uan_number",
        esi: "esi_number",
        pt: "pt_number",
        tds: "tds",
       // PROFESSIONAL CERTIFICATION
professional_certification_name:
  "professional_certification_name",

professional_certification_organization:
  "professional_certification_organization",

professional_certification_credential_id:
  "professional_certification_credential_id",

professional_certification_issue_date:
  "professional_certification_issue_date",

professional_certification_expiry_date:
  "professional_certification_expiry_date",

// TECHNICAL SKILLS
technical_skills:
  "technical_skills",
        accessory_type: "accessory_type",
        accessory_serial: "accessory_serial",
        peripherals: "peripherals",
      };

     const sectionFields: Record<
      Exclude<
        EditSection,
        null | "all" | "document" | "education"|"photo"
      >,
      string[]
      > = {
        personal: [
          "first_name",
          "last_name",
          "phone",
          "date_of_birth",
          "gender",
          "blood_group",
          "marital_status",
        ],

        address: [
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
        ],

        bank: [
          "bank_name",
          "bank_account_number",
          "ifsc_code",
          "pan_number",
          "aadhar_number",
          "passport_number",
        ],

        employment: [
          "department_id",
          "designation",
          "probation_end_date",
          "confirmation_date",
          "reporting_manager",
          "work_location",
        ],

        statutory: [
          "pf",
          "esi",
          "pt",
          "tds",
        ],

        accessory: [
          "accessory_type",
          "accessory_serial",
          "peripherals",
        ],
        certification: [
  "professional_certification_name",
  "professional_certification_organization",
  "professional_certification_credential_id",
  "professional_certification_issue_date",
  "professional_certification_expiry_date",
  "technical_skills",
],




      };

      Object.entries(
        comparisons
      ).forEach(
        ([field, newValue]) => {
if (
  editSection === null ||
  editSection === "document" ||
  editSection === "education" ||
  editSection === "photo"
) {
  return;
}

const allowedFields =
  editSection === "all"
    ? Object.values(sectionFields).flat()
    : sectionFields[editSection];

if (!allowedFields.includes(field)) {
  return;
}
          const employeeField =
            fieldMap[field];

          if (!employeeField) {
            return;
          }

          const oldValue =
            employeeData[
              employeeField
            ] ?? "";

          let isChanged = false;

          if (
            field === "peripherals"
            
          ) {
            const oldPeripherals =
              Array.isArray(oldValue)
                ? oldValue.map(
                    (item: PeripheralItem) => ({
                      type:
                        item?.type ||
                        "",
                      serial:
                        item?.serial ||
                        "",
                    })
                  )
                : [];

            const newPeripherals =
              Array.isArray(newValue)
                ? newValue.map(
                    (item: PeripheralItem) => ({
                      type:
                        item?.type ||
                        "",
                      serial:
                        item?.serial ||
                        "",
                    })
                  )
                : [];

            isChanged =
              JSON.stringify(
                oldPeripherals
              ) !==
              JSON.stringify(
                newPeripherals
              );
          } else if (field === "technical_skills") {
  const oldSkills = Array.isArray(oldValue)
    ? oldValue
    : [];

  const newSkills = Array.isArray(newValue)
    ? newValue
    : [];

  isChanged =
    JSON.stringify(oldSkills) !== JSON.stringify(newSkills);
} else {
            const oldNormalized =
              field === "date_of_birth" &&
              typeof oldValue === "string"
                ? oldValue.slice(0, 10)
                : String(oldValue ?? "").trim();
            const newNormalized =
              field === "date_of_birth" &&
              typeof newValue === "string"
                ? newValue.slice(0, 10)
                : String(newValue ?? "").trim();

  isChanged = oldNormalized !== newNormalized;
}
          if (isChanged) {
            changedFields[field] =
              newValue;

            previousValues[field] =
              oldValue;
          }
        }
      );
      // SAVE QUALIFICATION DETAILS DIRECTLY

if (editSection === "education" || editSection === "all") {
  const educationFields = [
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
  ] as const;

  const oldEducation =
    employeeData.educational_details || {};

  const newEducation: Record<string, string> = {};

  educationFields.forEach((field) => {
    newEducation[field] = String(
      editFormData[field] ?? ""
    ).trim();
  });

  const hasEducationChanges = educationFields.some(
    (field) =>
      String(oldEducation[field] ?? "").trim() !==
      newEducation[field]
  );

  if (hasEducationChanges) {
    changedFields.educational_details = newEducation;
    previousValues.educational_details = oldEducation;
  }
}
      if (Object.keys(changedFields).length === 0) {
        setErrorMessage("No changes found.");
        return;
      }

      if (editSection === "bank") {
        const uploadedDocumentTypes = new Set(
          Object.keys(sensitiveDocumentIdsRef.current).map((type) =>
            type.trim().toLowerCase(),
          ),
        );

        const requiredDocuments: Array<{ fields: string[]; type: string; label: string }> = [
          {
            fields: ["bank_name", "bank_account_number", "ifsc_code"],
            type: "bank passbook",
            label: "Bank Passbook",
          },
          {
            fields: ["pan_number"],
            type: "pan card",
            label: "PAN Card",
          },
          {
            fields: ["aadhar_number"],
            type: "aadhar card",
            label: "Aadhaar/Aadhar Card",
          },
          {
            fields: ["passport_number"],
            type: "passport",
            label: "Passport",
          },
        ];

        const missingDocument = requiredDocuments.find(
          ({ fields, type }) =>
            fields.some((field) =>
              Object.prototype.hasOwnProperty.call(changedFields, field),
            ) && !uploadedDocumentTypes.has(type),
        );

        if (missingDocument) {
          setErrorMessage(
            `Upload the ${missingDocument.label} supporting document before submitting these changes.`,
          );
          return;
        }
      }

const response = await fetch(
  "/api/profile-change-requests",
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      employeeId: employeeData.id,
      requestedChanges: changedFields,
      previousValues,
      sensitiveDocumentIds: sensitiveDocumentIdsRef.current,
      certificationDocumentId,
    }),
  }
);

      const contentType =
        response.headers.get(
          "content-type"
        ) || "";

      let data: ProfileChangeApiResponse | null = null;

      if (
        contentType.includes(
          "application/json"
        )
      ) {
        data = (await response.json()) as ProfileChangeApiResponse;
      } else {
        const text =
          await response.text();

        throw new Error(
          text ||
            "Server returned an invalid response."
        );
      }

      if (!response.ok) {
        throw new Error(
          data?.error ||
            `Profile update failed with status ${response.status}.`
        );
      }

      if (!data) {
        throw new Error("Invalid profile change response.");
      }
      if (data.request) {
        setPendingRequest(data.request);
      }

      sensitiveDocumentIdsRef.current = {};
      setSensitiveDocumentIds({});
      setSuccessMessage(
        data.message || "Profile details saved successfully."
      );
      setNotificationWarning(data.notificationWarning ?? null);

      closeEditModal();
      router.refresh();
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Failed to save profile changes."
      );
    } finally {
      setLoading(false);
    }
  };

  /* ============================================================
     DATE
  ============================================================ */

  const formatDate = (
    value?: string | null
  ) => {
    if (!value) {
      return "Not specified";
    }

    const date =
      new Date(value);

    if (
      Number.isNaN(
        date.getTime()
      )
    ) {
      return value;
    }

    return date.toLocaleDateString(
      "en-IN",
      {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }
    );
  };

  /* ============================================================
     MODAL TITLE
  ============================================================ */

  const getEditTitle = () => {
    switch (editSection) {
      case "personal":
        return "Edit Personal Information";

      case "address":
        return "Edit Address & Emergency";

      case "education":
        return "Edit Qualification Details";

      case "certification":
        return "Edit Certifications & Skills";

      case "bank":
        return "Request Bank & Identity Change";

      case "employment":
        return "Request Employment Edit";

      case "statutory":
        return "Request Statutory Edit";

      case "accessory":
        return "Request Accessory Management Edit";

      case "document":
        return "Documentation";

      default:
        return "Request Profile Edit";
    }
  };

  /* ============================================================
     TABS
  ============================================================ */

const tabs: ProfileTab[] = [
  {
    id: "personal",
    label: "Personal Information",
    icon: User,
  },
  {
    id: "address",
    label: "Address & Emergency Contacts",
    icon: MapPin,
  },
  {
    id: "education",
    label: "Qualification Details",
    icon: GraduationCap,
  },
  {
    id: "certifications",
    label: "Certifications & Skills",
    icon: Award,
  },
  {
    id: "bank",
    label: "Bank & Identity",
    icon: CreditCard,
  },
  {
    id: "statutory",
    label: "Statutory",
    icon: CreditCard,
  },
  {
    id: "employment",
    label: "Current Employment Details",
    icon: Briefcase,
  },
  {
    id: "document",
    label: "Documentation",
    icon: FileText,
  },
  {
    id: "accessory",
    label: "Accessory Management",
    icon: LaptopMinimal,
  },
  { id: "gratuity", label: "Gratuity", icon: Landmark },
  { id: "resignation", label: "My Resignation", icon: FileText },
];;

  return (
    <div className="w-full space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            My Profile
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            View and manage your personal and professional information.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-500">
            <Link href="/portal" className="inline-flex items-center gap-1 hover:text-blue-600">
              <Home className="h-3.5 w-3.5" />
              Home
            </Link>
            <span aria-hidden="true">&gt;</span>
            <span className="font-semibold text-slate-700" aria-current="page">
              My Profile
            </span>
          </nav>
          <button
            type="button"
            onClick={() => openEditSection("all")}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-700"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit Profile
          </button>
        </div>
      </header>

      <ProfileProgressBar employee={employee} />

      {/* ============================================================
          SUCCESS
      ============================================================ */}

      {successMessage && (
        <div className="flex items-center gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700">

          <CheckCircle2 className="w-5 h-5" />

          <span className="text-sm font-medium">
            {successMessage}
          </span>

        </div>
      )}

      {notificationWarning && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {notificationWarning}
        </div>
      )}

      {/* ============================================================
          ERROR
      ============================================================ */}

      {errorMessage && (
        <div className="flex items-center gap-3 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700">

          <XCircle className="w-5 h-5" />

          <span className="text-sm font-medium">
            {errorMessage}
          </span>

        </div>
      )}

      {/* ============================================================
          PENDING REQUEST
      ============================================================ */}

      {pendingRequest && (
        <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200">

          <Clock className="w-5 h-5 text-amber-600 mt-0.5" />

          <div>

            <p className="font-semibold text-amber-800">
              Profile change request pending
            </p>

            <p className="text-sm text-amber-700 mt-1">
              Your requested changes are waiting for HR approval.
            </p>

          </div>

        </div>
      )}

      {/* ============================================================
          MAIN TABS
      ============================================================ */}

      <div className="grid items-start gap-4 lg:grid-cols-[270px_minmax(0,1fr)]">
        <aside className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col items-center border-b border-slate-100 px-5 py-6 text-center">
            <div className="relative h-28 w-28">
              <div className="h-full w-full overflow-hidden rounded-full border-4 border-slate-100 bg-slate-100">
                {profilePhotoUrl ? (
                  <Image
                    src={profilePhotoUrl}
                    alt={employeeFullName}
                    width={112}
                    height={112}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <UserRound className="h-12 w-12 text-slate-400" />
                  </div>
                )}
              </div>
              <input
                ref={profilePhotoInputRef}
                type="file"
                accept="image/jpeg,image/jpg,image/png,image/webp"
                onChange={handleProfilePhotoUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => profilePhotoInputRef.current?.click()}
                disabled={isProfilePhotoUploading}
                className="absolute -bottom-1 -right-1 inline-flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-blue-600 text-white shadow hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                aria-label={
                  isProfilePhotoUploading
                    ? "Uploading profile photo"
                    : "Upload profile photo"
                }
                title="Upload profile photo"
              >
                {isProfilePhotoUploading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
              </button>
            </div>
            {isProfilePhotoUploading && (
             <p
                className={`mt-2 text-xs font-medium ${
                  profilePhotoUrl
                    ? "text-emerald-600"
                    : "text-rose-600"
                }`}
              >
                {profilePhotoUrl
                  ? "Passport-size photo uploaded · Max 5 MB"
                  : "Required: Upload passport-size photo · Max 5 MB"}
              </p>
            )}
            <h2 className="mt-3 text-lg font-bold text-slate-900">
              {employeeFullName}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">
              {employeeData.designation || "Employee"}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {employeeData.employee_id || employeeData.id || "Not specified"}
            </p>
            <span
              className={`mt-3 rounded-full px-3 py-1 text-xs font-semibold capitalize ${
                employeeData.status === "active"
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {employeeData.status || "Status unavailable"}
            </span>
          </div>

         <nav aria-label="Profile sections" className="space-y-1 p-3">
  {tabs.map((tab) => {
    const Icon = tab.icon;
    const active = activeTab === tab.id;

    return (
<button
  key={tab.id}
  type="button"
  onClick={() => setActiveTab(tab.id)}
  aria-current={active ? "page" : undefined}
  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
    active
      ? "bg-indigo-50 text-indigo-700"
      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
  }`}
>
        <Icon className="h-4 w-4 shrink-0" />
        <span>{tab.label}</span>
      </button>
    );
  })}
</nav>
        </aside>

        <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="p-5 sm:p-6">

          {/* ========================================================
              PERSONAL
          ======================================================== */}

          {activeTab === "personal" && (
            <div className="space-y-8">

              <div className="flex items-start justify-between gap-4">

                <div>

                  <h3 className="text-lg font-bold text-slate-900">
                    Personal Information
                  </h3>

                  <p className="text-sm text-slate-500 mt-1">
                    Update your personal information anytime. Changes are saved without HR approval or notification.
                  </p>

                </div>

                <button
                  type="button"
                  onClick={() =>
                    openEditSection(
                      "personal"
                    )
                  }
                  className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                >

                  <Edit3 className="h-4 w-4" />

                  Edit

                </button>

              </div>

              <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">

                {[
                  [
                    "First Name",
                    employeeData.first_name || "Not specified",
                  ],

                  [
                    "Last Name",
                    employeeData.last_name || "Not specified",
                  ],

                  [
                    "Employee ID",
                    employeeData.employee_id || employeeData.id || "Not specified",
                  ],

                  [
                    "Email",
                    employeeData.email || "Not specified",
                  ],

                  [
                    "Date of Birth",
                    formatDate(employeeData.date_of_birth),
                  ],

                  [
                    "Gender",
                    employeeData.gender || "Not specified",
                  ],

                  [
                    "Phone",
                    employeeData.phone || "Not specified",
                  ],

                  // [
                  //   "Address",
                  //   [
                  //     employeeData.permanent_address,
                  //     employeeData.permanent_city,
                  //     employeeData.permanent_state,
                  //   ]
                  //     .filter(Boolean)
                  //     .join(", ") || "Not specified",
                  // ],

                  [
                    "Blood Group",
                    employeeData.blood_group || "Not specified",
                  ],

                  [
                    "Marital Status",
                    employeeData.marital_status || "Not specified",
                  ],
                ].map(
                  ([label, value]) => (
                    <div
                      key={label}
                      className={`min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2.5 ${
                        label === "Address" ? "sm:col-span-2" : ""
                      }`}
                    >

                      <span className="mb-1 block text-xs font-medium text-slate-500">
                        {label}
                      </span>

                      <span className="block break-words font-medium capitalize text-slate-800">
                        {value}
                      </span>

                    </div>
                  )
                )}

              </div>

            </div>
          )}


          {/* EDUCATION DETAILS */}
          {activeTab === "education" && (
            <div className="space-y-6">
              <div className="rounded-xl border border-gray-200 bg-white p-6">
                <h2 className="text-lg font-bold text-gray-900">
                  Education Details
                </h2>

                <p className="mt-1 text-sm text-gray-500">
                  Update your qualifications anytime. Changes are saved without HR approval or notification.
                </p>

                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() => openEditSection("education")}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-600 transition-colors hover:bg-indigo-100"
                  >
                    <Edit3 className="h-4 w-4" />
                    Edit Qualification Details
                  </button>
                </div>

                {displayedEducationRecords.length === 0 ? (
                  <div className="mt-6 rounded-lg border border-dashed border-gray-300 bg-gray-50 p-8 text-center">
                    <GraduationCap className="mx-auto mb-3 h-9 w-9 text-gray-400" />
                    <p className="text-sm font-semibold text-gray-700">
                      No education records found
                    </p>
                    <p className="mt-1 text-xs text-gray-500">
                      Your education details will appear here once available.
                    </p>
                  </div>
                ) : (
                  <div className="mt-6 space-y-4">
                    {displayedEducationRecords.map((record, index) => {
                      const qualification =
                        String(
                          record.qualification_name ||
                          record.qualification_type ||
                          "Qualification"
                        ).trim();

                      const institution = String(
                        record.institution_name || ""
                      ).trim();

                      const board = String(record.board || "").trim();
                      const university = String(record.university || "").trim();
                      const course = String(record.course || "").trim();
                      const specialization = String(
                        record.specialization || ""
                      ).trim();
                      const stream = String(record.stream || "").trim();
                      const year = String(
                        record.year_of_passing || ""
                      ).trim();

                      const resultValue = String(
                        record.result_value || ""
                      ).trim();

                      const resultTotal = String(
                        record.result_total || ""
                      ).trim();

                      const resultType = String(
                        record.result_type || ""
                      ).trim();

                      const result = [
                        resultValue
                          ? resultTotal
                            ? `${resultValue} / ${resultTotal}`
                            : resultValue
                          : "",
                        resultType,
                      ]
                        .filter(Boolean)
                        .join(" ");

                      const details = [
                        {
                          label: "Institution",
                          value: institution,
                        },
                        {
                          label: "Board",
                          value: board,
                        },
                        {
                          label: "University",
                          value: university,
                        },
                        {
                          label: "Course / Degree",
                          value: course,
                        },
                        {
                          label: "Specialization",
                          value: specialization,
                        },
                        {
                          label: "Stream",
                          value: stream,
                        },
                        {
                          label: "Year of Passing",
                          value: year,
                        },
                        {
                          label: "Result",
                          value: result,
                        },
                      ].filter((item) => item.value);

                      return (
                        <div
                          key={
                            String(record.id || "") ||
                            `${qualification}-${index}`
                          }
                          className="rounded-xl border border-gray-200 p-5"
                        >
                          <div className="mb-4 flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50">
                              <GraduationCap className="h-5 w-5 text-indigo-600" />
                            </div>

                            <div>
                              <h3 className="text-sm font-bold text-gray-900">
                                {qualification}
                              </h3>
                              <p className="text-xs text-gray-500">
                                {year
                                  ? `Year of Passing: ${year}`
                                  : "Academic Qualification"}
                              </p>
                            </div>
                          </div>

                          {details.length > 0 ? (
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              {details.map((item) => (
                                <div
                                  key={item.label}
                                  className="rounded-lg bg-gray-50 p-3"
                                >
                                  <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                                    {item.label}
                                  </p>
                                  <p className="mt-1 text-sm font-medium text-gray-900">
                                    {item.value}
                                  </p>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-sm text-gray-500">
                              No additional details available.
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* PASSPORT SIZE PHOTO */}
              <div className="rounded-xl border border-gray-200 bg-white p-6">

                <h2 className="text-lg font-bold text-gray-900">
                  Passport Size Photo
                </h2>

                <p className="mt-1 text-sm text-gray-500">
                  Upload your passport-size photograph.
                </p>

                <div className="mt-5">
                  <input
                    type="file"
                    accept="image/jpeg,image/png"
                    className="w-full rounded-lg border border-gray-300 p-3 text-sm"
                  />
                </div>

              </div>

            </div>
          )}

          {/*certifications and skills*/}
          {/* PROFESSIONAL CERTIFICATIONS */}

          {/* ========================================================
              ADDRESS
          ======================================================== */}

          {activeTab === "address" && (
            <div className="space-y-8">

              <div className="flex items-start justify-between gap-4">

                <div>

                  <h3 className="text-lg font-bold text-slate-900">
                    Address & Emergency 
                  </h3>

                </div>

                <button
                  type="button"
                  onClick={() =>
                    openEditSection(
                      "address"
                    )
                  }
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-100 text-xs font-bold transition-colors shrink-0"
                >

                  <Edit3 className="w-4 h-4" />

                  Edit

                </button>

              </div>

              <div>

                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-4 flex items-center gap-2">

                  <MapPinned className="w-4 h-4 text-indigo-600" />

                  Communication Address

                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5 text-sm">

                  <div className="sm:col-span-2 md:col-span-3 p-4 bg-slate-50/70 rounded-xl border border-slate-100">

                    <span className="text-[11px] text-slate-400 font-bold block uppercase tracking-wider mb-1">
                      Street Address
                    </span>

                    <span className="font-semibold text-slate-800">
                      {employeeData.communication_address ||
                        employeeData.temporary_address ||
                        "Not specified"}
                    </span>

                  </div>

                  {[
                    [
                      "City",
                      employeeData.communication_city ||
                      employeeData.temporary_city ||
                      "Not specified"
                    ],

                    [
                      "State",
                      employeeData.communication_state ||
                      employeeData.temporary_state ||
                      "Not specified"
                    ],

                    [
                      "Pincode",
                      employeeData.communication_pincode ||
                      employeeData.temporary_pincode ||
                      "Not specified"
                    ],
                  ].map(
                    ([label, value]) => (
                      <div
                        key={label}
                        className="p-4 bg-slate-50/70 rounded-xl border border-slate-100"
                      >

                        <span className="text-[11px] text-slate-400 font-bold block uppercase tracking-wider mb-1">
                          {label}
                        </span>

                        <span className="font-semibold text-slate-800">
                          {value ||
                            "Not specified"}
                        </span>

                      </div>
                    )
                  )}

                </div>

              </div>

              <div>

                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-4 flex items-center gap-2">

                  <MapPin className="w-4 h-4 text-indigo-600" />

                  Permanent Address

                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5 text-sm">

                  <div className="sm:col-span-2 md:col-span-3 p-4 bg-slate-50/70 rounded-xl border border-slate-100">

                    <span className="text-[11px] text-slate-400 font-bold block uppercase tracking-wider mb-1">
                      Street Address
                    </span>

                    <span className="font-semibold text-slate-800">
                      {employeeData.permanent_address ||
                        "Not specified"}
                    </span>

                  </div>

                  {[
                    [
                      "City",
                      employeeData.permanent_city,
                    ],

                    [
                      "State",
                      employeeData.permanent_state,
                    ],

                    [
                      "Pincode",
                      employeeData.permanent_pincode,
                    ],
                  ].map(
                    ([label, value]) => (
                      <div
                        key={label}
                        className="p-4 bg-slate-50/70 rounded-xl border border-slate-100"
                      >

                        <span className="text-[11px] text-slate-400 font-bold block uppercase tracking-wider mb-1">
                          {label}
                        </span>

                        <span className="font-semibold text-slate-800">
                          {value ||
                            "Not specified"}
                        </span>

                      </div>
                    )
                  )}

                </div>

              </div>

              

              <div>

                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-4 flex items-center gap-2">

                  <Phone className="w-4 h-4 text-indigo-600" />

                  Emergency Contacts

                </h4>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-sm">

                  {[
                    {
                      title:
                        "Emergency Contact 1",

                      name:
                        employeeData.emergency_contact_name,

                      phone:
                        employeeData.emergency_contact_phone,

                      relation:
                        employeeData.emergency_contact_relation,
                    },

                    {
                      title:
                        "Emergency Contact 2",

                      name:
                        employeeData.emergency_contact_2_name ||
                          employeeData.emergency_contact_name_2 ||
                          "Not specified",
                      phone:
                        employeeData.emergency_contact_2_phone ||
                          employeeData.emergency_contact_phone_2 ||
                          "Not specified",
                      relation:
                        employeeData.emergency_contact_2_relation ||
                          employeeData.emergency_contact_relation_2 ||
                          "Not specified",                   
                         },

                    {
                      title:
                        "Emergency Contact 3",

                      name:
                        employeeData.emergency_contact_3_name ||
                          employeeData.emergency_contact_name_3 ||
                          "Not specified",
                      phone:
                        employeeData.emergency_contact_3_phone ||
                          employeeData.emergency_contact_phone_3 ||
                          "Not specified",
                      relation:
                       employeeData.emergency_contact_3_relation ||
                        employeeData.emergency_contact_relation_3 ||
                        "Not specified",
                    },
                  ].map(
                    (contact) => (
                      <div
                        key={
                          contact.title
                        }
                        className="p-5 bg-slate-50/70 rounded-xl border border-slate-100"
                      >

                        <div className="flex items-center justify-between mb-4">

                          <span className="text-xs font-bold text-indigo-600 uppercase tracking-wider">
                            {
                              contact.title
                            }
                          </span>

                          <Phone className="w-4 h-4 text-slate-400" />

                        </div>

                        <div className="space-y-4">

                          <div>

                            <span className="text-[11px] text-slate-400 font-bold block uppercase tracking-wider mb-1">
                              Name
                            </span>

                            <span className="font-semibold text-slate-800">
                              {contact.name ||
                                "Not specified"}
                            </span>

                          </div>

                          <div>

                            <span className="text-[11px] text-slate-400 font-bold block uppercase tracking-wider mb-1">
                              Phone
                            </span>

                            <span className="font-semibold text-slate-800">
                              {contact.phone ||
                                "Not specified"}
                            </span>

                          </div>

                          <div>

                            <span className="text-[11px] text-slate-400 font-bold block uppercase tracking-wider mb-1">
                              Relationship
                            </span>

                            <span className="font-semibold text-slate-800">
                              {contact.relation ||
                                "Not specified"}
                            </span>

                          </div>

                        </div>

                      </div>
                    )
                  )}

                </div>

              </div>

            </div>
          )}

          {/* ========================================================
              BANK
          ======================================================== */}


          {activeTab === "bank" && (
            <div className="space-y-8">
              {/* Header */}
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    Bank & Identity Details
                  </h3>
                  <p className="text-sm text-slate-500 mt-1">
                    Changes are applied only after HR approval. HR is notified when you submit a request.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => openEditSection("bank")}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-100 text-xs font-bold transition-colors shrink-0"
                >
                  <Edit3 className="w-4 h-4" />
                  Request Change
                </button>
              </div>

              {/* Bank & Identity Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5 text-sm">
                {[
                  {
                    label: "Bank Name",
                    value: savedBankDetails.bank_name,
                    sensitive: false,
                  },
                  {
                    label: "Account Number",
                     value: savedBankDetails.bank_account_number,
                    sensitive: true,
                  },
                  {
                    label: "IFSC Code",
                     value: savedBankDetails.ifsc_code,
                    sensitive: true,
                  },
                  {
                    label: "PAN Number",
                    value: employeeData.pan_number,
                    sensitive: true,
                  },
                  {
                    label: "Aadhaar Number",
                    value: employeeData.aadhar_number,
                    sensitive: true,
                  },
                  {
                    label: "Passport Number",
                    value: employeeData.passport_number,
                    sensitive: true,
                  },
                ].map(({ label, value, sensitive }) => {
                  const fieldKey = label;
                  const textValue = String(value ?? "");
                  const hasValue = textValue.trim().length > 0;
                  const isRevealed = !!revealedNumbers[fieldKey];

                  const displayValue = !hasValue
                    ? "Not specified"
                    : sensitive && !isRevealed
                      ? textValue.length <= 4
                        ? "•".repeat(textValue.length)
                        : "•".repeat(textValue.length - 4) +
                          textValue.slice(-4)
                      : textValue;

                  return (
                    <div
                      key={label}
                      className="min-w-0 p-4 bg-slate-50/70 rounded-xl border border-slate-100 hover:border-indigo-100 transition-colors"
                    >
                      <span className="text-[11px] text-slate-400 font-bold block uppercase tracking-wider mb-2">
                        {label}
                      </span>

                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-slate-800 font-mono break-all flex-1 min-w-0">
                          {displayValue}
                        </span>

                        {sensitive && hasValue && (
                          <div className="flex items-center gap-1 shrink-0">
                            {/* Show / Hide */}
                            <button
                              type="button"
                              onClick={() =>
                                toggleRevealedNumber(fieldKey)
                              }
                              title={
                                isRevealed
                                  ? "Hide number"
                                  : "Show number"
                              }
                              aria-label={
                                isRevealed
                                  ? `Hide ${label}`
                                  : `Show ${label}`
                              }
                              className="p-1.5 rounded-md text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
                            >
                              {isRevealed ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>

                            {/* Copy */}
                            <button
                              type="button"
                              onClick={() =>
                                copySensitiveValue(textValue)
                              }
                              title={`Copy ${label}`}
                              aria-label={`Copy ${label}`}
                              className="p-1.5 rounded-md text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
                            >
                              <Copy className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          
{/*Certifications and Skills*/}
         {activeTab === "certifications" && (
            <div className="space-y-6">
              <section className="rounded-xl border border-gray-200 bg-white p-5 sm:p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-gray-900">
                      Certifications & Skills
                    </h2>
                    <p className="mt-1 text-sm text-gray-500">
                      You can update these details anytime. Changes are saved without HR approval.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEditSection("certification")}
                    className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-600 transition-colors hover:bg-indigo-100"
                  >
                    <Edit3 className="h-4 w-4" />
                    Edit
                  </button>
                </div>

                <div className="mt-6">
                  <h3 className="mb-3 text-sm font-semibold text-gray-800">
                    Technical Skills
                  </h3>
                  {employeeData.technical_skills?.length ? (
                    <div className="flex flex-wrap gap-2">
                      {employeeData.technical_skills.map((skill) => (
                        <span
                          key={skill}
                          className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-sm font-medium text-indigo-700"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500">
                      No skills have been added yet.
                    </p>
                  )}
                </div>
              </section>

              <section className="rounded-xl border border-gray-200 bg-white p-5 sm:p-6">
                <h2 className="text-lg font-bold text-gray-900">
                  Professional Certifications
                </h2>
                <p className="mt-1 text-sm text-gray-500">
                  Certification details can be edited without HR approval.
                </p>
                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {[
                    ["Certification Name", employeeData.professional_certification_name],
                    ["Issuing Organization", employeeData.professional_certification_organization],
                    ["Credential ID", employeeData.professional_certification_credential_id],
                    ["Issue Date", formatDate(employeeData.professional_certification_issue_date)],
                    ["Expiry Date", formatDate(employeeData.professional_certification_expiry_date)],
                  ].map(([label, value]) => (
                    <div key={label} className="min-w-0 rounded-lg border border-gray-200 bg-gray-50 p-3">
                      <p className="text-xs font-medium text-gray-500">{label}</p>
                      <p className="mt-1 break-words text-sm font-medium text-gray-900">
                        {value || "Not specified"}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
          {/* ========================================================
              EMPLOYMENT
          ======================================================== */}

          {activeTab === "employment" && (
            <div className="space-y-8">

              <div className="flex items-start justify-between gap-4">

                <div>

                  <h3 className="text-lg font-bold text-slate-900">
                      Current Employment Information
                  </h3>

                  <p className="text-sm text-slate-500 mt-1">
                    Current employment and reporting information.
                  </p>

                </div>

                

                {/* <button
                  type="button"
                  onClick={() =>
                    openEditSection(
                      "employment"
                    )
                  }
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-100 text-xs font-bold transition-colors shrink-0"
                >

                  <Edit3 className="w-4 h-4" />

                  Edit

                </button> */}

              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5 text-sm">

                {[
  [
    "Employee ID",
    employeeData.employee_id,
  ],
  [
    "Department",
    departmentName(),
  ],
  [
    "Designation",
    employeeData.designation,
  ],
  [
    "Annual CTC",
    employeeData.annual_ctc
      ? `₹${Number(employeeData.annual_ctc).toLocaleString("en-IN")} per annum`
      : "Not specified",
  ],
  [
    "Work Location",
    employeeData.work_location,
  ],

  [
    "Reporting Manager",
    employeeData.reporting_manager,
  ],
  [
    "Probation End Date",
    formatDate(employeeData.probation_end_date),
  ],
  // [
  //   "Confirmation Date",
  //   formatDate(employeeData.confirmation_date),
  // ],
  [
    "Joining Date",
    formatDate(employeeData.joining_date),
  ],
  [
    "Employment Type",
    employeeData.employment_type,
  ],
  [
    "Experience Level",
    employeeData.experience_level,
  ],
  [
    "Total Experience",
    employeeData.total_experience,
  ],
  [
    "Employment Status",
    employeeData.status,
  ],
[
  "Shift Type",
  employeeData.shift_type,
],
[
  "Shift Start Time",
  employeeData.project?.shift_start_time,
],
[
  "Shift End Time",
  employeeData.project?.shift_end_time,
],
[
  "Project",
  employeeData.project?.name,
],

].map(([label, value]) => (
  <div
    key={label}
    className="p-4 bg-slate-50/70 rounded-xl border border-slate-100"
  >
    <span className="text-[11px] text-slate-400 font-bold block uppercase tracking-wider mb-1">
      {label}
    </span>

    <span className="font-semibold text-slate-800 capitalize">
      {value || "Not specified"}
    </span>
  </div>
))}

              </div>

            </div>
          )}

          {/* ========================================================
              DOCUMENTS
          ======================================================== */}


          {activeTab === "document" && (
            <div className="space-y-6">
              {/* Header */}
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    Documents
                  </h3>
                  <p className="mt-1 text-sm text-slate-500">
                    View and download documents uploaded by HR or yourself.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => openEditSection("document")}
                  className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-600 transition-colors hover:bg-indigo-100"
                >
                  <Edit3 className="h-4 w-4" />
                  Edit
                </button>
              </div>

              {/* Document List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Verified Documents ({documents.length})
                  </h4>
                </div>

                {documents.length === 0 ? (
                  <div className="rounded-2xl border border-slate-100 bg-slate-50/50 py-10 text-center">
                    <FileText className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                    <p className="text-xs font-medium text-slate-400">
                      No documents uploaded yet for this employee record.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3">
                    {documents.map((doc, index) => (
                      <div
                        key={`${doc.id}-${index}`}
                        className="flex min-w-0 items-start justify-between gap-3 rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm transition-all hover:shadow-md"
                      >
                        {/* Document Information */}
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                            <FileText className="h-5 w-5" />
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="break-words text-xs font-bold text-slate-900">
                              {doc.document_name || "Untitled document"}
                            </p>

                            {/* Document Type and Identity Numbers */}
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-600">
                                {doc.document_type || "Not specified"}
                              </span>

                              {[
                                {
                                  label: "Aadhaar",
                                  value: doc.aadhaar_number,
                                  key: `${doc.id}-aadhaar`,
                                },
                                {
                                  label: "PAN",
                                  value: doc.pan_number,
                                  key: `${doc.id}-pan`,
                                },
                                {
                                  label: "Passport",
                                  value: doc.passport_number,
                                  key: `${doc.id}-passport`,
                                },
                              ]
                                .filter((field) => Boolean(field.value))
                                .map((field) => {
                                  const value = String(field.value);
                                  const isRevealed = Boolean(
                                    revealedNumbers[field.key]
                                  );

                                  const maskedValue =
                                    value.length > 4
                                      ? `${"*".repeat(value.length - 4)}${value.slice(-4)}`
                                      : "*".repeat(value.length);

                                  return (
                                    <span
                                      key={field.key}
                                      className="inline-flex max-w-full items-center gap-1 rounded-md border border-green-100 bg-green-50 px-2 py-1 text-[10px] font-bold text-green-700"
                                    >
                                      <span>{field.label}:</span>

                                      <span className="break-all">
                                        {isRevealed ? value : maskedValue}
                                      </span>

                                      <button
                                        type="button"
                                        onClick={() =>
                                          setRevealedNumbers((previous) => ({
                                            ...previous,
                                            [field.key]: !previous[field.key],
                                          }))
                                        }
                                        className="shrink-0 rounded p-1 hover:bg-green-100"
                                        title={
                                          isRevealed ? "Hide number" : "Reveal number"
                                        }
                                        aria-label={`${isRevealed ? "Hide" : "Reveal"} ${field.label}`}
                                      >
                                        {isRevealed ? (
                                          <EyeOff className="h-3 w-3" />
                                        ) : (
                                          <Eye className="h-3 w-3" />
                                        )}
                                      </button>

                                      <button
                                        type="button"
                                        onClick={async () => {
                                          try {
                                            await navigator.clipboard.writeText(value);
                                            toast.success(
                                              `${field.label} number copied`
                                            );
                                          } catch {
                                            toast.error(
                                              "Could not copy number. Check browser permissions."
                                            );
                                          }
                                        }}
                                        className="shrink-0 rounded p-1 hover:bg-green-100"
                                        title={`Copy ${field.label}`}
                                        aria-label={`Copy ${field.label}`}
                                      >
                                        <Copy className="h-3 w-3" />
                                      </button>
                                    </span>
                                  );
                                })}
                            </div>

                            {/* Bank Passbook Details */}
{doc.document_type?.trim().toLowerCase() === "bank passbook" && (
  <div className="mt-4 w-full overflow-hidden rounded-xl border border-slate-200 bg-white">
    <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2.5">
      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-100 text-indigo-600">
        <Landmark className="h-4 w-4" />
      </div>

      <div>
        <p className="text-xs font-bold text-slate-800">Bank Details</p>
        <p className="text-[10px] text-slate-500">
          Employee bank information
        </p>
      </div>
    </div>

    <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      {/* Bank Name */}
      <div className="min-w-0 px-3 py-3">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Bank Name
        </p>
        <p className="break-words text-xs font-bold text-slate-800">
          {doc.bank_name || "Not available"}
        </p>
      </div>

      {/* Account Number */}
      <div className="min-w-0 px-3 py-3">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Account Number
        </p>

        <div className="flex min-w-0 items-center gap-1">
          <p className="min-w-0 flex-1 break-all font-mono text-xs font-bold text-slate-800">
            {doc.bank_account_number
              ? revealedNumbers[`${doc.id}-bank-account`]
                ? doc.bank_account_number
                : `•••• •••• ${doc.bank_account_number.slice(-4)}`
              : "Not available"}
          </p>

          {doc.bank_account_number && (
            <>
              <button
                type="button"
                onClick={() =>
                  toggleRevealedNumber(`${doc.id}-bank-account`)
                }
                className="shrink-0 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
                title="Show or hide account number"
                aria-label="Toggle account number visibility"
              >
                {revealedNumbers[`${doc.id}-bank-account`] ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={async () => {
                  await copySensitiveValue(doc.bank_account_number!);
                  toast.success("Account number copied");
                }}
                className="shrink-0 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
                title="Copy account number"
                aria-label="Copy account number"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* IFSC Code */}
      <div className="min-w-0 px-3 py-3">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          IFSC Code
        </p>

        <div className="flex min-w-0 items-center gap-1">
          <p className="min-w-0 flex-1 break-all font-mono text-xs font-bold text-slate-800">
            {!doc.ifsc_code
              ? "Not available"
              : revealedNumbers[`${doc.id}-ifsc`] === true
                ? doc.ifsc_code
                : "*".repeat(Math.max(0, doc.ifsc_code.length - 4)) +
                  doc.ifsc_code.slice(-4)}
          </p>

          {doc.ifsc_code && (
            <>
              <button
                type="button"
                onClick={() => toggleRevealedNumber(`${doc.id}-ifsc`)}
                className="shrink-0 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
                title={
                  revealedNumbers[`${doc.id}-ifsc`]
                    ? "Hide IFSC code"
                    : "Show IFSC code"
                }
                aria-label="Toggle IFSC visibility"
              >
                {revealedNumbers[`${doc.id}-ifsc`] ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => copySensitiveValue(doc.ifsc_code!)}
                className="shrink-0 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
                title="Copy IFSC code"
                aria-label="Copy IFSC code"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  </div>
)}
                            {/* Upload Date */}
                            <div className="mt-3">
                              <span className="inline-flex rounded-md bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-500">
                                Uploaded:{" "}
                                {doc.uploaded_at
                                  ? new Date(doc.uploaded_at).toLocaleDateString(
                                      "en-IN"
                                    )
                                  : "Not available"}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* View and Download */}
                        <div className="flex shrink-0 items-center gap-1">
                          <a
                            href={`/api/documents/${doc.id}/view`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-indigo-50 hover:text-indigo-600"
                            title="View document"
                            aria-label="View document"
                          >
                            <Eye className="h-4 w-4" />
                          </a>

                          <a
                            href={doc.document_url}
                            download={doc.document_name || "document"}
                            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-indigo-50 hover:text-indigo-600"
                            title="Download document"
                            aria-label="Download document"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}



          

          {/* ========================================================
              STATUTORY
          ======================================================== */}

          {activeTab === "statutory" && (
            <div className="space-y-8">

              <div className="flex items-start justify-between gap-4">

                <div>

                  <h3 className="text-lg font-bold text-slate-900">
                    Statutory Details
                  </h3>

                  <p className="text-sm text-slate-500 mt-1">
                    PF, ESI, Professional Tax and TDS information.
                  </p>

                </div>

                {/* <button
                  type="button"
                  onClick={() =>
                    openEditSection(
                      "statutory"
                    )
                  }
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-100 text-xs font-bold transition-colors shrink-0"
                >

                  <Edit3 className="w-4 h-4" />

                  Edit

                </button> */}

              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-5 text-sm">

                {[
                  [
                    "PF",
                    employeeData.pf,
                  ],

                  [
                    "ESI",
                    employeeData.esi,
                  ],

                  [
                    "PT",
                    employeeData.pt,
                  ],

                  [
                    "TDS",
                    employeeData.tds,
                  ],
                ].map(
                  ([label, value]) => (
                    <div
                      key={label}
                      className="p-4 bg-slate-50/70 rounded-xl border border-slate-100"
                    >

                      <span className="text-[11px] text-slate-400 font-bold block uppercase tracking-wider mb-1">
                        {label}
                      </span>

                      <span className="font-semibold text-slate-800 break-all">
                        {value ||
                          "Not specified"}
                      </span>

                    </div>
                  )
                )}

              </div>

            </div>
          )}

          {/* ========================================================
              ACCESSORY MANAGEMENT
          ======================================================== */}

          {activeTab === "accessory" && (
            <div className="space-y-8">

              <div className="flex items-start justify-between gap-4">

                <div>

                  <h3 className="text-lg font-bold text-slate-900">
                    Accessory Management
                  </h3>

                  <p className="text-sm text-slate-500 mt-1">
                    Employee assigned main accessory and peripheral details.
                  </p>

                </div>
                

                {/* <button
                  type="button"
                  onClick={() =>
                    openEditSection(
                      "accessory"
                    )
                  }
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-100 text-xs font-bold transition-colors shrink-0"
                >

                  <Edit3 className="w-4 h-4" />

                  Edit

                </button> */}

              </div>

              <div>

                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-4 flex items-center gap-2">

                  <LaptopMinimal className="w-4 h-4 text-indigo-600" />

                  Main Accessory

                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                  <div className="p-4 bg-slate-50/70 rounded-xl border border-slate-100">

                    <span className="text-[11px] text-slate-400 font-bold block uppercase tracking-wider mb-1">
                      Accessory Type
                    </span>

                    <span className="font-semibold text-slate-800">
                      {employeeData.accessory_type ||
                        "No Main Accessory"}
                    </span>

                </div>

                  <div className="p-4 bg-slate-50/70 rounded-xl border border-slate-100">

                    <span className="text-[11px] text-slate-400 font-bold block uppercase tracking-wider mb-1">
                      Serial Number
                    </span>

                    <span className="font-semibold text-slate-800 font-mono">
                      {employeeData.accessory_serial ||
                        "Not specified"}
                    </span>

                  </div>

                </div>

              </div>

              <div>

                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-4">
                  Peripherals
                </h4>

                {Array.isArray(
                  employeeData.peripherals
                ) &&
                employeeData.peripherals.length >
                  0 ? (

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                    {employeeData.peripherals.map(
                      (
                        item,
                        index: number
                      ) => (

                        <div
                          key={`${item?.type || "peripheral"}-${index}`}
                          className="p-4 bg-slate-50/70 rounded-xl border border-slate-100"
                        >

                          <div className="flex items-center justify-between gap-3">

                            <span className="text-sm font-bold text-slate-900">
                              {item?.type ||
                                "Other"}
                            </span>

                            <span className="text-[10px] font-bold px-2 py-1 bg-indigo-50 text-indigo-600 rounded-md">
                              Peripheral
                            </span>

                          </div>

                          <div className="mt-3">

                            <span className="text-[11px] text-slate-400 font-bold block uppercase tracking-wider mb-1">
                              Serial Number
                            </span>

                            <span className="font-semibold text-slate-800 font-mono">
                              {item?.serial ||
                                "Not specified"}
                            </span>

                          </div>

                        </div>

                      )
                    )}

                  </div>

                ) : (

                  <div className="p-6 bg-slate-50/70 rounded-xl border border-slate-100 text-center">

                    <p className="text-sm font-semibold text-slate-500">
                      No peripherals assigned
                    </p>

                  </div>

                )}

              </div>
            </div>
          )}

          {activeTab === "gratuity" && (
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Gratuity
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  View-only estimate calculated using your service period and
                  current basic salary.
                </p>
              </div>

              {gratuityLoading ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  Loading gratuity details...
                </div>
              ) : gratuityError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700"
                >
                  {gratuityError}
                </div>
              ) : gratuity ? (
                <>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                    {[
                      ["Joining Date", formatDate(employeeData.joining_date)],
                      ["Service Period", gratuity.serviceYearsText],
                      [
                        "Gratuity Service Years",
                        `${gratuity.gratuityServiceYears} ${
                          gratuity.gratuityServiceYears === 1 ? "Year" : "Years"
                        }`,
                      ],
                      [
                        "Monthly Basic",
                        `₹${Number(gratuity.monthlyBasic).toLocaleString("en-IN", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}`,
                      ],
                    ].map(([label, value]) => (
                      <div
                        key={label}
                        className="rounded-xl border border-slate-100 bg-slate-50/70 p-4"
                      >
                        <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                          {label}
                        </p>
                        <p className="break-words text-sm font-semibold text-slate-900">
                          {value}
                        </p>
                      </div>
                    ))}
                  </div>

                  <section className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">
                          {gratuity.serviceYearsText} Gratuity
                        </h4>
                        <p className="mt-1 text-xs text-slate-500">
                          Current gratuity based on your actual service period.
                        </p>
                      </div>
                      <span
                        className={`rounded-full border px-3 py-1 text-[10px] font-bold uppercase ${
                          gratuity.gratuity5YearTaken
                            ? "border-blue-200 bg-blue-50 text-blue-700"
                            : gratuity.gratuityServiceYears >= 5
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-slate-200 bg-slate-50 text-slate-500"
                        }`}
                      >
                        {gratuity.gratuity5YearTaken
                          ? "Taken"
                          : gratuity.gratuityServiceYears >= 5
                            ? "Available"
                            : "Not Eligible"}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      {[
                        [
                          "Current Gratuity Amount",
                          gratuity.gratuityServiceYears >= 5
                            ? `₹${Number(gratuity.gratuityAmount).toLocaleString(
                                "en-IN",
                                {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                }
                              )}`
                            : "₹0.00",
                        ],
                        [
                          "Calculation Service",
                          gratuity.gratuityServiceYears >= 5
                            ? `${gratuity.gratuityServiceYears} ${
                                gratuity.gratuityServiceYears === 1
                                  ? "Year"
                                  : "Years"
                              }`
                            : "Not Eligible",
                        ],
                        [
                          "Status",
                          gratuity.gratuity5YearTaken
                            ? "Taken"
                            : gratuity.gratuityServiceYears >= 5
                              ? "Available"
                              : "Not Eligible",
                        ],
                      ].map(([label, value]) => (
                        <div
                          key={label}
                          className="rounded-xl border border-slate-100 bg-slate-50/70 p-4"
                        >
                          <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                            {label}
                          </p>
                          <p className="break-words text-sm font-semibold text-slate-900">
                            {value}
                          </p>
                        </div>
                      ))}
                    </div>

                    {gratuity.gratuity5YearTaken && (
                      <p className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs text-blue-700">
                        Gratuity already taken on{" "}
                        {gratuity.gratuity5YearTakenDate
                          ? formatDate(gratuity.gratuity5YearTakenDate)
                          : "N/A"}
                        .
                        {gratuity.gratuity5YearTakenAmount
                          ? ` Amount: ₹${Number(
                              gratuity.gratuity5YearTakenAmount
                            ).toLocaleString("en-IN", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}.`
                          : ""}
                      </p>
                    )}
                  </section>

                  <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <h4 className="text-xs font-semibold text-slate-700">
                      Gratuity Calculation
                    </h4>
                    <p className="mt-2 text-xs text-slate-500">
                      Monthly Basic × 15 × Gratuity Service Years ÷ 26
                    </p>
                    <p className="mt-2 text-xs text-slate-500">
                      Six months or more after a completed year is rounded up
                      to the next year for gratuity calculation.
                    </p>
                  </section>
                </>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  Gratuity information is unavailable.
                </div>
              )}
            </div>
          )}

          {activeTab === "resignation" && (
            <div className="space-y-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  My Resignation
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Submit your resignation and track its approval status.
                </p>
              </div>
              <ResignationForm employeeId={employeeData.id} />
            </div>
          )}

        </div>

        </section>
      </div>

      {/* ============================================================
          EDIT PROFILE MODAL
          
          IMPORTANT:
          fixed + inset-0 + flex + items-center + justify-center
          makes the modal exactly center of the viewport.
      ============================================================ */}

      {isEditModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                closeEditModal();
              }
            }}
          >
            <div
              className="relative translate-y-6 w-full max-w-2xl max-h-[85vh] overflow-hidden rounded-2xl bg-white shadow-2xl flex flex-col"
              onMouseDown={(event) => event.stopPropagation()}
            >


            {/* ======================================================
                MODAL HEADER
            ====================================================== */}

            <div className="flex items-start justify-between border-b border-slate-200 px-6 py-5">
              <div>

                <h2 className="text-lg font-bold text-slate-900">
                  {getEditTitle()}
                </h2>

                <p className="text-xs text-slate-500 mt-1">
                  Changes are saved according to the approval requirements for each section.
                </p>

              </div>

              <button
                type="button"
                onClick={
                  closeEditModal
                }
                className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 transition"
                aria-label="Close modal"
              >

                <XCircle className="w-5 h-5" />

              </button>

            </div>

            {/* ======================================================
                DOCUMENT MODAL
            ====================================================== */}

            {editSection ===
            "document" ? (
              <div className="overflow-y-auto p-6 space-y-6">

                <div className="bg-slate-50/70 border-2 border-dashed border-slate-200 rounded-2xl p-6">

                  <div className="max-w-xl mx-auto space-y-4">

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

                      <div>

                        <label
                          className={labelClass}
                        >
                          Document Type
                        </label>

                        <select
                          value={
                            docType
                          }
                          onChange={(e) => {
                            setDocType(
                              e.target.value
                            );

                            setDocumentError(
                              null
                            );
                          }}
                          className={inputClass}
                          disabled={
                            isUploading
                          }
                        >

                          {documentTypes.map(
                            (type) => (
                              <option
                                key={type}
                                value={type}
                              >
                                {type}
                              </option>
                            )
                          )}

                        </select>

                      </div>

                      <div>

                        <label
                          htmlFor="document-name-modal"
                          className={labelClass}
                        >
                          Custom Label
                          <span className="font-normal text-slate-400 normal-case">
                            {" "}
                            (optional)
                          </span>
                        </label>

                        <input
                          id="document-name-modal"
                          type="text"
                          value={
                            documentName
                          }
                          onChange={(e) =>
                            setDocumentName(
                              e.target.value
                            )
                          }
                          placeholder="Defaults to filename"
                          className={inputClass}
                          disabled={
                            isUploading
                          }
                        />

                      </div>

                    </div>

                    <label className="flex flex-col items-center justify-center w-full py-8 px-4 bg-white border border-slate-200 rounded-2xl shadow-sm hover:border-indigo-400 hover:shadow-md transition-all cursor-pointer">

                      <div className="h-12 w-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-3">

                        {isUploading ? (
                          <Loader2 className="w-6 h-6 animate-spin" />
                        ) : (
                          <Upload className="w-6 h-6" />
                        )}

                      </div>

                      <span className="text-sm font-bold text-slate-800">

                        {isUploading
                          ? "Uploading Document..."
                          : "Choose Document to Upload"}

                      </span>

                      <span className="text-xs text-slate-400 mt-1 font-medium">
                        Supports PDF, PNG, JPG files up to 5MB
                      </span>

                      <input
                        ref={
                          documentFileInputRef
                        }
                        type="file"
                        name="file_upload_modal"
                        className="hidden"
                        accept=".pdf,image/*"
                        onChange={
                          handleFileChange
                        }
                        disabled={
                          isUploading
                        }
                      />

                    </label>

                  </div>

                  {documentError && (
                    <p className="mt-3 text-xs font-bold text-rose-600 text-center">
                      {documentError}
                    </p>
                  )}

                </div>

                <div className="flex justify-end">

                  <button
                    type="button"
                    onClick={
                      closeEditModal
                    }
                    className="px-5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Close
                  </button>

                </div>

              </div>
            ) : (

              /* ======================================================
                 PROFILE EDIT FORM
              ====================================================== */

              <form
                onSubmit={
                  handleFormSubmit
                }
                className="flex-1 overflow-y-auto p-6 space-y-8"
              >

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                >
                  {errorMessage}
                </div>
              )}

              {editSection === "bank" && (
              <section className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Supporting Documents
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">
                    Upload the pending identity or bank document required for your sensitive profile changes.
                    The document will be linked when you submit the request.
                  </p>
                </div>

                <select
                  value={requestDocumentType}
                  onChange={(e) => {
                    setRequestDocumentType(e.target.value);
                    setRequestDocumentError(null);
                  }}
                  disabled={requestDocumentUploading || loading}
                  className={inputClass}
                >
                  <option value="Bank Passbook">Bank Passbook</option>
                  <option value="Aadhaar Card">Aadhaar Card</option>
                  <option value="Aadhar Card">Aadhar Card</option>
                  <option value="PAN Card">PAN Card</option>
                  <option value="Passport">Passport</option>
                </select>

                <input
                  ref={requestDocumentInputRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  className="block w-full text-sm"
                  disabled={requestDocumentUploading || loading}
                  onChange={handleRequestDocumentUpload}
                />

                {requestDocumentUploading && (
                  <p className="text-xs text-indigo-700">
                    Uploading and verifying document format...
                  </p>
                )}

                {requestDocumentError && (
                  <p className="text-xs text-rose-600">
                    {requestDocumentError}
                  </p>
                )}

                <div className="space-y-1">
                  {Object.entries(sensitiveDocumentIds).map(([type, id]) => (
                    <p key={type} className="text-xs text-emerald-700">
                      Uploaded: {type} — {id.slice(0, 8)}…
                    </p>
                  ))}
                </div>
              </section>
              )}


                {/* ==================================================
                    PERSONAL INFORMATION
                ================================================== */}

                {(editSection ===
                  "all" ||
                  editSection ===
                    "personal") && (
                  <section>

                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-5">
                      Personal Information
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                      <div>
                        <label htmlFor="first_name" className={labelClass}>
                          First Name
                        </label>
                        <input
                          id="first_name"
                          name="first_name"
                          value={editFormData.first_name}
                          onChange={handleInputChange}
                          required
                          className={inputClass}
                        />
                      </div>

                      <div>
                        <label htmlFor="last_name" className={labelClass}>
                          Last Name
                        </label>
                        <input
                          id="last_name"
                          name="last_name"
                          value={editFormData.last_name}
                          onChange={handleInputChange}
                          required
                          className={inputClass}
                        />
                      </div>

                      {/* Mobile No */}

                      <div>

                        <label
                          htmlFor="phone"
                          className={labelClass}
                        >
                          Mobile No
                        </label>

                        <input
                          id="phone"
                          name="phone"
                          type="tel"
                          value={
                            editFormData.phone
                          }
                          onChange={
                            handleInputChange
                          }
                          placeholder="Enter mobile number"
                          className={inputClass}
                        />

                      </div>

                      {/* Date of Birth */}

                      <div>

                        <label
                          htmlFor="date_of_birth"
                          className={labelClass}
                        >
                          Date of Birth
                        </label>

                        <input
                          id="date_of_birth"
                          type="date"
                          name="date_of_birth"
                          value={
                            editFormData.date_of_birth
                          }
                          onChange={
                            handleInputChange
                          }
                          className={inputClass}
                        />

                      </div>

                      {/* Gender */}

                      <div>

                        <label
                          htmlFor="gender"
                          className={labelClass}
                        >
                          Gender
                        </label>

                        <select
                          id="gender"
                          name="gender"
                          value={
                            editFormData.gender
                          }
                          onChange={
                            handleInputChange
                          }
                          className={inputClass}
                        >

                          <option value="">
                            Select Gender
                          </option>

                          <option value="male">
                            Male
                          </option>

                          <option value="female">
                            Female
                          </option>

                          <option value="other">
                            Other
                          </option>

                        </select>

                      </div>

                      {/* Blood Group */}

                      <div>

                        <label
                          htmlFor="blood_group"
                          className={labelClass}
                        >
                          Blood Group
                        </label>

                        <input
                          id="blood_group"
                          name="blood_group"
                          value={
                            editFormData.blood_group
                          }
                          onChange={
                            handleInputChange
                          }
                          placeholder="Enter blood group"
                          className={inputClass}
                        />

                      </div>

                      {/* Marital Status */}

                      <div>

                        <label
                          htmlFor="marital_status"
                          className={labelClass}
                        >
                          Marital Status
                        </label>

                        <select
                          id="marital_status"
                          name="marital_status"
                          value={
                            editFormData.marital_status
                          }
                          onChange={
                            handleInputChange
                          }
                          className={inputClass}
                        >

                          <option value="single">
                            Single
                          </option>

                          <option value="married">
                            Married
                          </option>

                          <option value="divorced">
                            Divorced
                          </option>

                          <option value="widowed">
                            Widowed
                          </option>

                        </select>

                      </div>

                    </div>

                  </section>
                )}

                
{/* ==================================================
    EDUCATION & CERTIFICATIONS
================================================== */}

{/* ===================================================== */}
{/* 1. QUALIFICATION DETAILS */}
{/* ===================================================== */}

{(editSection === "all" || editSection === "education") && (
  <section className="space-y-6">

    <div className="rounded-xl border border-slate-200 bg-white p-5">

      <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-2">
        Qualification Details
      </h3>

      <p className="text-xs text-slate-500 mb-5">
        Enter your education details and upload the corresponding certificates.
      </p>

      {[
        {
          title: "10th Standard",
          prefix: "education_10th",
          nameLabel: "School Name",
        },
        {
          title: "12th / Intermediate",
          prefix: "education_12th",
          nameLabel: "School / College Name",
        },
        {
          title: "Graduation",
          prefix: "education_graduation",
          nameLabel: "College Name",
        },
        {
          title: "Post-Graduation",
          prefix: "education_post_graduation",
          nameLabel: "College Name",
        },
        {
          title: "Diploma",
          prefix: "education_diploma",
          nameLabel: "College / Institute Name",
        },
      ].map((item, index) => (
        <div
          key={item.prefix}
          className="rounded-xl border border-slate-200 p-4 mb-5 last:mb-0"
        >

          <h4 className="text-sm font-semibold text-slate-800 mb-4">
            {index + 1}. {item.title}
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

            <div>
              <label className={labelClass}>
                {item.nameLabel}
              </label>

              <input
                type="text"
                name={`${item.prefix}_institution`}
               value={
  String(
    (editFormData as typeof editFormData & Record<string, unknown>)[
      `${item.prefix}_institution`
    ] ?? ""
  )
}
                onChange={handleInputChange}
                placeholder={`Enter ${item.nameLabel.toLowerCase()}`}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Board / University
              </label>

              <input
                type="text"
                name={`${item.prefix}_board`}
                value={
                  String(
                    (editFormData as typeof editFormData & Record<string, unknown>)[
                      `${item.prefix}_board`
                    ] ?? ""
                  )
                }
                onChange={handleInputChange}
                placeholder="Enter board or university"
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Year of Passing
              </label>

              <input
                type="number"
                name={`${item.prefix}_year`}
               value={
                String(
                  (editFormData as typeof editFormData & Record<string, unknown>)[
                    `${item.prefix}_year`
                  ] ?? ""
                )
              }
                onChange={handleInputChange}
                placeholder="Enter passing year"
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Percentage / CGPA / Grade
              </label>

              <input
                type="text"
                name={`${item.prefix}_result`}
                value={
                  String(
                    (editFormData as typeof editFormData & Record<string, unknown>)[
                      `${item.prefix}_result`
                    ] ?? ""
                  )
                }
                onChange={handleInputChange}
                placeholder="Enter result"
                className={inputClass}
              />
            </div>

            <div className="md:col-span-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">

              <label className={labelClass}>
                {item.title} Certificate
              </label>

              <input
                type="file"
                name={`${item.prefix}_certificate`}
                accept=".pdf,.jpg,.jpeg,.png"
                className="mt-2 block w-full text-sm"
              />

              <p className="mt-1 text-xs text-slate-500">
                Upload PDF, JPG or PNG certificate.
              </p>

            </div>

          </div>
        </div>
      ))}

    </div>

  </section>
)}


{/* ===================================================== */}
{/* 2. PROFESSIONAL CERTIFICATION */}
{/* ===================================================== */}

{(editSection === "all" || editSection === "certification") && (
  <section className="rounded-xl border border-slate-200 bg-white p-5">

    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-2">
      Professional Certification
    </h3>

    <p className="text-xs text-slate-500 mb-5">
      Enter your professional certification details and upload your certificate.
    </p>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

      <div>
        <label className={labelClass}>
          Certification Name
        </label>

        <input
          type="text"
          name="professional_certification_name"
          value={String(editFormData.professional_certification_name ?? "")}
          onChange={handleInputChange}
          placeholder="Example: AWS Certified Developer"
          className={inputClass}
        />
      </div>

      <div>
        <label className={labelClass}>
          Issuing Organization
        </label>

        <input
          type="text"
          name="professional_certification_organization"
          value={String(editFormData.professional_certification_organization ?? "")}
          onChange={handleInputChange}
          placeholder="Example: Amazon Web Services"
          className={inputClass}
        />
      </div>

      <div>
        <label className={labelClass}>
          Credential ID
        </label>

        <input
          type="text"
          name="professional_certification_credential_id"
          value={editFormData.professional_certification_credential_id ?? ""}
          onChange={handleInputChange}
          placeholder="Enter credential ID"
          className={inputClass}
        />
      </div>

      <div>
        <label className={labelClass}>
          Issue Date
        </label>

        <input
          type="date"
          name="professional_certification_issue_date"
          value={editFormData.professional_certification_issue_date ?? ""}
          onChange={handleInputChange}
          className={inputClass}
        />
      </div>

      <div>
        <label className={labelClass}>
          Expiry Date
        </label>

        <input
          type="date"
          name="professional_certification_expiry_date"
          value={editFormData.professional_certification_expiry_date ?? ""}
          onChange={handleInputChange}
          className={inputClass}
        />
      </div>

      <div className="md:col-span-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">

        <label className={labelClass}>
          Upload Professional Certification
        </label>
<input
  type="file"
  name="professional_certification_file"
  accept=".pdf,.jpg,.jpeg,.png"
  onChange={handleCertificationFileChange}
  disabled={isCertificationUploading}
  className="mt-2 block w-full text-sm"
/>

        <p className="mt-1 text-xs text-slate-500">
          Upload PDF, JPG or PNG certificate.
        </p>

      </div>

    </div>

  </section>
)}


{/* ===================================================== */}
{/* 3. TECHNICAL SKILLS */}
{/* ===================================================== */}

{(editSection === "all" || editSection === "certification") && (
  <section className="rounded-xl border border-slate-200 bg-white p-5">

    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-2">
      Technical Skills
    </h3>

    <p className="text-xs text-slate-500 mb-5">
      Search and add your technical skills. Press Enter to add a skill.
    </p>

    {/* CATEGORY */}

    <div className="mb-4">
      <label className={labelClass}>
        Skill Category
      </label>

      <select
        value={selectedSkillCategory}
        onChange={(e) => setSelectedSkillCategory(e.target.value)}
        className={inputClass}
      >
        <option value="All">All Categories</option>

        {skillCategories.map((category) => (
          <option key={category.name} value={category.name}>
            {category.name}
          </option>
        ))}
      </select>
    </div>

    {/* SEARCH */}

    <div>
      <label className={labelClass}>
        Search Skills
      </label>

      <input
        type="text"
        value={skillSearch}
        onChange={(e) => setSkillSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();

            const skill = skillSearch.trim();

            if (skill) {
              addTechnicalSkill(skill);
            }
          }
        }}
        placeholder="Search Java, React, Python..."
        className={inputClass}
      />

      {skillSearch.trim() !== "" && (
        <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-slate-200">

          {filteredSkills.length > 0 ? (
            filteredSkills.map((skill) => (
              <button
                key={skill}
                type="button"
                onClick={() => addTechnicalSkill(skill)}
                className="flex w-full justify-between border-b border-slate-100 px-4 py-3 text-left text-sm hover:bg-indigo-50"
              >
                {skill}

                <Plus className="h-4 w-4 text-indigo-600" />
              </button>
            ))
          ) : (
            <p className="p-3 text-sm text-slate-500">
              Press Enter to add this skill.
            </p>
          )}

        </div>
      )}
    </div>

    {/* SELECTED SKILLS */}

    <div className="mt-6">

      <div className="mb-3 flex items-center justify-between">

        <h4 className="text-sm font-semibold text-slate-800">
          Selected Skills
        </h4>

        <span className="text-xs text-slate-500">
          {(editFormData.technical_skills ?? []).length} skills added
        </span>

      </div>

      <div className="flex flex-wrap gap-2">

        {(editFormData.technical_skills ?? []).map((skill) => (
          <span
            key={skill}
            className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-700"
          >
            {skill}

            <button
              type="button"
              onClick={() => removeTechnicalSkill(skill)}
              className="text-indigo-500 hover:text-red-600"
              aria-label={`Remove ${skill}`}
            >
              <X className="h-4 w-4" />
            </button>
          </span>
        ))}

      </div>

      {(editFormData.technical_skills ?? []).length === 0 && (
        <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">
          No technical skills added yet.
        </p>
      )}

    </div>

  </section>
)}


{/* ===================================================== */}
{/* 4. PASSPORT SIZE PHOTO */}
{/* ===================================================== */}





                {/* ==================================================
                    ADDRESS
                ================================================== */}

                {(editSection ===
                  "all" ||
                  editSection ===
                    "address") && (
                  <>
                   
                    {/* COMMUNICATION ADDRESS */}

                    <section>

                      <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-5 flex items-center gap-2">

                        <MapPinned className="w-4 h-4 text-indigo-600" />

                        Communication Address

                      </h3>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                        <div className="md:col-span-2">

                          <label
                            htmlFor="communication_address"
                            className={labelClass}
                          >
                            Communication Address
                          </label>

                          <textarea
                            id="communication_address"
                            name="communication_address"
                            value={
                              editFormData.communication_address
                            }
                            onChange={
                              handleInputChange
                            }
                            placeholder="Enter communication address"
                            rows={3}
                            className={`${inputClass} resize-none`}
                          />

                        </div>

                        <div>

                          <label
                            htmlFor="communication_city"
                            className={labelClass}
                          >
                            City
                          </label>

                          <input
                            id="communication_city"
                            name="communication_city"
                            value={
                              editFormData.communication_city
                            }
                            onChange={
                              handleInputChange
                            }
                            placeholder="Enter city"
                            className={inputClass}
                          />

                        </div>

                        <div>

                          <label
                            htmlFor="communication_state"
                            className={labelClass}
                          >
                            State
                          </label>

                          <input
                            id="communication_state"
                            name="communication_state"
                            value={
                              editFormData.communication_state
                            }
                            onChange={
                              handleInputChange
                            }
                            placeholder="Enter state"
                            className={inputClass}
                          />

                        </div>

                        <div>

                          <label
                            htmlFor="communication_pincode"
                            className={labelClass}
                          >
                            Pincode
                          </label>

                          <input
                            id="communication_pincode"
                            name="communication_pincode"
                            value={
                              editFormData.communication_pincode
                            }
                            onChange={
                              handleInputChange
                            }
                            placeholder="Enter pincode"
                            className={inputClass}
                          />

                        </div>

                      </div>

                    </section>
                     <section>

                      <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-5 flex items-center gap-2">

                        <MapPin className="w-4 h-4 text-indigo-600" />

                        Permanent Address

                      </h3>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                        <div className="md:col-span-2">

                          <label
                            htmlFor="address"
                            className={labelClass}
                          >
                            Permanent Address
                          </label>

                          <textarea
                            id="address"
                            name="address"
                            value={
                              editFormData.address
                            }
                            onChange={
                              handleInputChange
                            }
                            placeholder="Enter permanent address"
                            rows={3}
                            className={`${inputClass} resize-none`}
                          />

                        </div>

                        <div>

                          <label
                            htmlFor="city"
                            className={labelClass}
                          >
                            City
                          </label>

                          <input
                            id="city"
                            name="city"
                            value={
                              editFormData.city
                            }
                            onChange={
                              handleInputChange
                            }
                            placeholder="Enter city"
                            className={inputClass}
                          />

                        </div>

                        <div>

                          <label
                            htmlFor="state"
                            className={labelClass}
                          >
                            State
                          </label>

                          <input
                            id="state"
                            name="state"
                            value={
                              editFormData.state
                            }
                            onChange={
                              handleInputChange
                            }
                            placeholder="Enter state"
                            className={inputClass}
                          />

                        </div>

                        <div>

                          <label
                            htmlFor="pincode"
                            className={labelClass}
                          >
                            Pincode
                          </label>

                          <input
                            id="pincode"
                            name="pincode"
                            type="text"
                            value={
                              editFormData.pincode
                            }
                            onChange={
                              handleInputChange
                            }
                            placeholder="Enter pincode"
                            className={inputClass}
                          />

                        </div>

                      </div>

                    </section>

                    {/* EMERGENCY CONTACTS */}

                    {[
                      {
                        title:
                          "Emergency Contact 1",

                        name:
                          "emergency_contact_name",

                        phone:
                          "emergency_contact_phone",

                        relation:
                          "emergency_contact_relation",
                      },

                      {
                        title:
                          "Emergency Contact 2",

                        name:
                          "emergency_contact_2_name",

                        phone:
                          "emergency_contact_2_phone",

                        relation:
                          "emergency_contact_2_relation",
                      },

                      {
                        title:
                          "Emergency Contact 3",

                        name:
                          "emergency_contact_3_name",

                        phone:
                          "emergency_contact_3_phone",

                        relation:
                          "emergency_contact_3_relation",
                      },
                    ].map(
                      (contact) => (
                        <section
                          key={
                            contact.title
                          }
                        >

                          <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-5 flex items-center gap-2">

                            <Phone className="w-4 h-4 text-indigo-600" />

                            {
                              contact.title
                            }

                          </h3>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">

                            <div>

                              <label
                                htmlFor={
                                  contact.name
                                }
                                className={labelClass}
                              >
                                Contact Name
                              </label>

                              <input
                                id={
                                  contact.name
                                }
                                name={
                                  contact.name
                                }
                                value={
                                  editFormData[
                                    contact.name as keyof EditFormData
                                  ] as string
                                }
                                onChange={
                                  handleInputChange
                                }
                                placeholder="Enter contact name"
                                className={inputClass}
                              />

                            </div>

                            <div>

                              <label
                                htmlFor={
                                  contact.phone
                                }
                                className={labelClass}
                              >
                                Mobile No
                              </label>

                              <input
                                id={
                                  contact.phone
                                }
                                name={
                                  contact.phone
                                }
                                type="tel"
                                value={
                                  editFormData[
                                    contact.phone as keyof EditFormData
                                  ] as string
                                }
                                onChange={
                                  handleInputChange
                                }
                                placeholder="Enter mobile number"
                                className={inputClass}
                              />

                            </div>

                            <div>

                              <label
                                htmlFor={
                                  contact.relation
                                }
                                className={labelClass}
                              >
                                Relationship
                              </label>

                              <input
                                id={
                                  contact.relation
                                }
                                name={
                                  contact.relation
                                }
                                value={
                                  editFormData[
                                    contact.relation as keyof EditFormData
                                  ] as string
                                }
                                onChange={
                                  handleInputChange
                                }
                                placeholder="Enter relationship"
                                className={inputClass}
                              />

                            </div>

                          </div>

                        </section>
                      )
                    )}

                  </>
                )}

                {/* ==================================================
                    BANK & IDENTITY
                ================================================== */}

                {(editSection ===
                  "all" ||
                  editSection ===
                    "bank") && (
                  <section>

                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-5">
                      Bank & Identity
                    </h3>
                    <p className="mb-5 text-sm text-slate-600">
                      Bank and identity updates remain pending until HR approves them. HR will be notified when you submit your request.
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                      <div>

                        <label
                          htmlFor="bank_name"
                          className={labelClass}
                        >
                          Bank Name
                        </label>

                        <input
                          id="bank_name"
                          name="bank_name"
                          value={
                            editFormData.bank_name
                          }
                          onChange={
                            handleInputChange
                          }
                          placeholder="Enter bank name"
                          className={inputClass}
                        />

                      </div>

                      <div>

                        <label
                          htmlFor="bank_account_number"
                          className={labelClass}
                        >
                          Bank Account Number
                        </label>

                        <input
                          id="bank_account_number"
                          name="bank_account_number"
                          value={
                            editFormData.bank_account_number
                          }
                          onChange={
                            handleInputChange
                          }
                          placeholder="Enter account number"
                          className={inputClass}
                        />

                      </div>

                      <div>

                        <label
                          htmlFor="ifsc_code"
                          className={labelClass}
                        >
                          IFSC Code
                        </label>

                        <input
                          id="ifsc_code"
                          name="ifsc_code"
                          value={
                            editFormData.ifsc_code
                          }
                          onChange={
                            handleInputChange
                          }
                          placeholder="Enter IFSC code"
                          className={inputClass}
                        />

                      </div>

                      <div>

                        <label
                          htmlFor="pan_number"
                          className={labelClass}
                        >
                          PAN Number
                        </label>

                        <input
                          id="pan_number"
                          name="pan_number"
                          value={
                            editFormData.pan_number
                          }
                          onChange={
                            handleInputChange
                          }
                          placeholder="Enter PAN number"
                          className={inputClass}
                        />

                      </div>

                      <div>

                        <label
                          htmlFor="aadhar_number"
                          className={labelClass}
                        >
                          Aadhaar Number
                        </label>

                        <input
                          id="aadhar_number"
                          name="aadhar_number"
                          value={
                            editFormData.aadhar_number
                          }
                          onChange={
                            handleInputChange
                          }
                          placeholder="Enter Aadhaar number"
                          className={inputClass}
                        />

                      </div>

                      <div>

                        <label
                          htmlFor="passport_number"
                          className={labelClass}
                        >
                          Passport Number
                        </label>

                        <input
                          id="passport_number"
                          name="passport_number"
                          value={
                            editFormData.passport_number
                          }
                          onChange={
                            handleInputChange
                          }
                          placeholder="Enter passport number"
                          className={inputClass}
                        />

                      </div>

                    </div>

                  </section>
                )}

                {/* ==================================================
                    STATUTORY
                ================================================== */}
                {(editSection === "all" ||
                  editSection === "statutory") && (
                  <section>
                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-5">
                      Statutory Details
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      {/* PF — Employee and HR can edit */}
                      <div>
                        <label htmlFor="pf" className={labelClass}>
                          PF
                        </label>

                        <input
                          id="pf"
                          name="pf"
                          value={editFormData.pf}
                          onChange={handleInputChange}
                          placeholder="Enter PF details"
                          className={inputClass}
                        />
                      </div>

                      {/* ESI — HR only */}
                      <div>
                        <label htmlFor="esi" className={labelClass}>
                          ESI
                        </label>

                        <input
                          id="esi"
                          name="esi"
                          value={editFormData.esi}
                          onChange={handleInputChange}
                          placeholder="Enter ESI details"
                          className={inputClass}
                          readOnly={employeeData.role !== "hr" &&
                                    employeeData.role !== "ceo"}
                        />
                      </div>

                      {/* PT — HR only */}
                      <div>
                        <label htmlFor="pt" className={labelClass}>
                          Professional Tax (PT)
                        </label>

                        <input
                          id="pt"
                          name="pt"
                          value={editFormData.pt}
                          onChange={handleInputChange}
                          placeholder="Enter PT details"
                          className={inputClass}
                          readOnly={employeeData.role !== "hr" &&
                                    employeeData.role !== "ceo"}
                        />
                      </div>

                      {/* TDS — HR only */}
                      <div>
                        <label htmlFor="tds" className={labelClass}>
                          TDS
                        </label>

                        <input
                          id="tds"
                          name="tds"
                          value={editFormData.tds}
                          onChange={handleInputChange}
                          placeholder="Enter TDS details"
                          className={inputClass}
                          readOnly={employeeData.role !== "hr" &&
                                    employeeData.role !== "ceo"}
                        />
                      </div>
                    </div>
                  </section>
                )}

                {/* ==================================================
                    ACCESSORY MANAGEMENT
                ================================================== */}

                {/* {(editSection ===
                  "all" ||
                  editSection ===
                    "accessory") && (
                  <section>

                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-5 flex items-center gap-2">

                      <LaptopMinimal className="w-4 h-4 text-indigo-600" />

                      Accessory Management

                    </h3>

                   

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                      <div>

                        <label
                          htmlFor="accessory_type"
                          className={labelClass}
                        >
                          Accessory Type
                        </label>

                        <input
                          id="accessory_type"
                          name="accessory_type"
                          value={
                            editFormData.accessory_type
                          }
                          onChange={
                            handleInputChange
                          }
                          placeholder="Example: Laptop"
                          className={inputClass}
                        />

                      </div>

                      <div>

                        <label
                          htmlFor="accessory_serial"
                          className={labelClass}
                        >
                          Accessory Serial Number
                        </label>

                        <input
                          id="accessory_serial"
                          name="accessory_serial"
                          value={
                            editFormData.accessory_serial
                          }
                          onChange={
                            handleInputChange
                          }
                          placeholder="Enter serial number"
                          className={inputClass}
                        />

                      </div>

                    </div>

                    

                    <div className="mt-7">

                      <div className="flex items-center justify-between mb-4">

                        <div>

                          <h4 className="text-sm font-bold text-slate-900">
                            Peripherals
                          </h4>

                          <p className="text-xs text-slate-500 mt-1">
                            Add keyboards, mouse, monitors and other assigned items.
                          </p>

                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setEditFormData(
                              (previous) => ({
                                ...previous,

                                peripherals: [
                                  ...previous.peripherals,
                                  {
                                    type: "",
                                    serial: "",
                                  },
                                ],
                              })
                            )
                          }
                          className="px-3.5 py-2 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-100 text-xs font-bold"
                        >
                          + Add Peripheral
                        </button>

                      </div>

                      {editFormData.peripherals.length ===
                      0 ? (
                        <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-center">

                          <p className="text-sm text-slate-500 font-medium">
                            No peripherals added.
                          </p>

                        </div>
                      ) : (

                        <div className="space-y-4">

                          {editFormData.peripherals.map(
                            (
                              peripheral,
                              index
                            ) => (

                              <div
                                key={index}
                                className="p-4 rounded-xl border border-slate-200 bg-slate-50/60"
                              >

                                <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-4 items-end">

                                  <div>

                                    <label
                                      className={labelClass}
                                    >
                                      Peripheral Type
                                    </label>

                                    <input
                                      value={
                                        peripheral.type
                                      }
                                      onChange={(
                                        event
                                      ) => {
                                        const value =
                                          event.target.value;

                                        setEditFormData(
                                          (
                                            previous
                                          ) => {
                                            const updated =
                                              [
                                                ...previous.peripherals,
                                              ];

                                            updated[
                                              index
                                            ] = {
                                              ...updated[
                                                index
                                              ],
                                              type: value,
                                            };

                                            return {
                                              ...previous,
                                              peripherals:
                                                updated,
                                            };
                                          }
                                        );
                                      }}
                                      placeholder="Example: Mouse"
                                      className={inputClass}
                                    />

                                  </div>

                                  <div>

                                    <label
                                      className={labelClass}
                                    >
                                      Serial Number
                                    </label>

                                    <input
                                      value={
                                        peripheral.serial
                                      }
                                      onChange={(
                                        event
                                      ) => {
                                        const value =
                                          event.target.value;

                                        setEditFormData(
                                          (
                                            previous
                                          ) => {
                                            const updated =
                                              [
                                                ...previous.peripherals,
                                              ];

                                            updated[
                                              index
                                            ] = {
                                              ...updated[
                                                index
                                              ],
                                              serial:
                                                value,
                                            };

                                            return {
                                              ...previous,
                                              peripherals:
                                                updated,
                                            };
                                          }
                                        );
                                      }}
                                      placeholder="Enter serial number"
                                      className={inputClass}
                                    />

                                  </div>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditFormData(
                                        (
                                          previous
                                        ) => ({
                                          ...previous,

                                          peripherals:
                                            previous.peripherals.filter(
                                              (
                                                _,
                                                itemIndex
                                              ) =>
                                                itemIndex !==
                                                index
                                            ),
                                        })
                                      )
                                    }
                                    className="h-[46px] px-4 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 text-sm font-bold"
                                  >
                                    Remove
                                  </button>

                                </div>

                              </div>

                            )
                          )}

                        </div>
                      )}

                    </div>

                  </section>
                )} */}

                {/* ==================================================
                    EMPLOYMENT
                ================================================== */}

                {/* {(editSection ===
                  "all" ||
                  editSection ===
                    "employment") && (
                  <section>

                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-5">
                      Employment Information
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                      <div>

                        <label
                          htmlFor="department_id"
                          className={labelClass}
                        >
                          Department
                        </label>

                        <select
                          id="department_id"
                          name="department_id"
                          value={
                            editFormData.department_id
                          }
                          onChange={
                            handleInputChange
                          }
                          className={inputClass}
                        >

                          <option value="">
                            Select Department
                          </option>

                          {departments.map(
                            (
                              department
                            ) => (
                              <option
                                key={
                                  department.id
                                }
                                value={
                                  department.id
                                }
                              >
                                {
                                  department.name
                                }
                              </option>
                            )
                          )}

                        </select>

                      </div>

                      <div>

                        <label
                          htmlFor="designation"
                          className={labelClass}
                        >
                          Designation
                        </label>

                        <input
                          id="designation"
                          name="designation"
                          list="profile-designation-options"
                          value={
                            editFormData.designation
                          }
                          onChange={
                            handleInputChange
                          }
                          placeholder="Enter designation"
                          className={inputClass}
                        />

                        <datalist id="profile-designation-options">
                          {jobTitlesList.map((title) => (
                            <option key={title} value={title} />
                          ))}
                        </datalist>

                      </div>

                      <div>

                        <label
                          htmlFor="probation_end_date"
                          className={labelClass}
                        >
                          Probation End Date
                        </label>

                        <input
                          id="probation_end_date"
                          name="probation_end_date"
                          type="date"
                          value={
                            editFormData.probation_end_date
                          }
                          onChange={
                            handleInputChange
                          }
                          className={inputClass}
                        />

                      </div>

                      <div>

                        <label
                          htmlFor="confirmation_date"
                          className={labelClass}
                        >
                          Confirmation Date
                        </label>

                        <input
                          id="confirmation_date"
                          name="confirmation_date"
                          type="date"
                          value={
                            editFormData.confirmation_date
                          }
                          onChange={
                            handleInputChange
                          }
                          className={inputClass}
                        />

                      </div>

                      <div>

                        <label
                          htmlFor="reporting_manager"
                          className={labelClass}
                        >
                          Reporting Manager
                        </label>

                        <input
                          id="reporting_manager"
                          name="reporting_manager"
                          value={
                            editFormData.reporting_manager
                          }
                          onChange={
                            handleInputChange
                          }
                          placeholder="Enter reporting manager"
                          className={inputClass}
                        />

                      </div>

                      <div>

                        <label
                          htmlFor="work_location"
                          className={labelClass}
                        >
                          Work Location
                        </label>

                        <input
                          id="work_location"
                          name="work_location"
                          value={
                            editFormData.work_location
                          }
                          onChange={
                            handleInputChange
                          }
                          placeholder="Enter work location"
                          className={inputClass}
                        />

                      </div>

                    </div>

                  </section>
                )} */}

                {/* ==================================================
                    ACTIONS
                ================================================== */}

                <div className="sticky bottom-0 z-10 -mx-6 px-6 py-5 bg-white/95 backdrop-blur border-t border-slate-200 flex justify-end gap-3">

                  <button
                    type="button"
                    onClick={
                      closeEditModal
                    }
                    disabled={
                      loading
                    }
                    className="px-5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={
                      loading
                    }
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 transition"
                  >

                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Submitting...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        {editSection === "bank"
                          ? "Submit for HR Approval"
                          : "Save Changes"}
                      </>
                    )}

                  </button>

                </div>

              </form>
            )}

            </div>
          </div>,
          document.body,
        )}

    </div>
  );
}