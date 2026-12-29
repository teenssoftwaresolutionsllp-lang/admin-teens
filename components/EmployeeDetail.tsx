"use client";

import { Employee, EmployeeDocument, UserRole } from "@/lib/types";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase-browser";
import Image from "next/image";
import { toast } from "react-hot-toast";
import { User, MapPin, Briefcase, CreditCard, FileText, Gift, KeyRound, Edit, UserX, LaptopMinimal, Phone, Eye, EyeOff, Copy, File } from "lucide-react";
import Link from "next/link";
import { useEffect,useState } from "react";
import { showAppConfirm } from "@/lib/app-dialog";
import DocumentUpload from "./DocumentUpload";
import countryPhoneCodesData from "@/data/phone-code.json";

interface EmployeeDetailProps {
  employee: Employee;
  documents: EmployeeDocument[];
  educationRecords: Record<string, unknown>[];
  previousEmploymentRecords: Record<string, unknown>[];
  resignationRequests: Record<string, unknown>[];
  resignationRevertRequests: Record<string, unknown>[];
  role: UserRole;
}

interface GratuityInfo {
  serviceYearsText?: string;
  gratuityServiceYears?: number;
  monthlyBasic?: number;
  gratuity5YearTaken?: boolean;
  gratuity5YearTakenDate?: string | null;
  gratuity5YearTakenAmount?: number | null;
  gratuityAmount?: number;
  isEligible?: boolean;
  gratuityAmountFormatted?: string;
  [key: string]: unknown;
}

function DetailTile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-100/90">
      <dt className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">{label}</dt>
      <dd className="text-sm font-semibold text-slate-900 break-words">{value || "N/A"}</dd>
    </div>
  );
}

function formatEmploymentDuration(
  startDate: string | null,
  endDate: string | null
): string {
  if (!startDate) return "N/A";

  const startParts = startDate.slice(0, 10).split("-").map(Number);

  const endParts = (endDate || new Date().toISOString().slice(0, 10))
    .slice(0, 10)
    .split("-")
    .map(Number);

  if (
    startParts.length !== 3 ||
    endParts.length !== 3 ||
    [...startParts, ...endParts].some(Number.isNaN)
  ) {
    return "N/A";
  }

  const [startYear, startMonth, startDay] = startParts;
  const [endYear, endMonth, endDay] = endParts;

  const start = Date.UTC(startYear, startMonth - 1, startDay);
  const end = Date.UTC(endYear, endMonth - 1, endDay);

  if (end < start) return "N/A";

  let years = endYear - startYear;
  let months = endMonth - startMonth;
  let days = endDay - startDay;

  if (days < 0) {
    months -= 1;
    days += new Date(Date.UTC(endYear, endMonth - 1, 0)).getUTCDate();
  }

  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const result: string[] = [];

  if (years > 0) {
    result.push(`${years} ${years === 1 ? "year" : "years"}`);
  }

  if (months > 0) {
    result.push(`${months} ${months === 1 ? "month" : "months"}`);
  }

  if (days > 0) {
    result.push(`${days} ${days === 1 ? "day" : "days"}`);
  }

  return result.length > 0 ? result.join(", ") : "Less than a day";
}

export default function EmployeeDetail({ employee, documents, educationRecords,previousEmploymentRecords,resignationRequests,resignationRevertRequests,role }: EmployeeDetailProps) {
  const router = useRouter();
  const employeePhoneCountryCode =
    (employee as Employee & { phone_country_code?: string | null })
      .phone_country_code || "+91";
  const matchingPhoneCountries = countryPhoneCodesData.countries.filter(
    (country) => country.callingCode === employeePhoneCountryCode
  );
  // A calling code can belong to multiple territories (for example, +1).
  // Show a flag only when the saved calling code identifies one country unambiguously.
  const employeePhoneCountryFlag =
    matchingPhoneCountries.length === 1 ? matchingPhoneCountries[0].flag : "🌐";

  const [isLoading, setIsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  const [revealedFields, setRevealedFields] = useState<Record<string, boolean>>({});
  const [gratuity, setGratuity] = useState<GratuityInfo | null>(null);
  const [gratuityLoading, setGratuityLoading] = useState(false);
  const [gratuityProcessing, setGratuityProcessing] = useState(false);
  const [gratuityConfirm, setGratuityConfirm] = useState(false);
  const [resignationDate, setResignationDate] = useState("");
  const [noticePeriodDays, setNoticePeriodDays] = useState("30");

  const [customNoticeDays, setCustomNoticeDays] = useState("120");
  const effectiveNoticeDays = noticePeriodDays === "custom" ? Number(customNoticeDays) : Number(noticePeriodDays);

  const [earlyReleaseDate, setEarlyReleaseDate] = useState("");
  const [earlyReleaseReason, setEarlyReleaseReason] = useState("");
  const [earlyReleaseRequestId, setEarlyReleaseRequestId] = useState<string | null>(null);
  const [showResignationHistory, setShowResignationHistory] = useState(false);
  const [showEarlyReleaseForm, setShowEarlyReleaseForm] = useState(false);
  const [showCompleteNoticeConfirm, setShowCompleteNoticeConfirm] = useState(false);
  const [gratuityMessage, setGratuityMessage] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [showExitMenu, setShowExitMenu] = useState(false);
  const [exitAction, setExitAction] = useState<  "resignation" |"resigned" | "laid_off" | "terminated" | null > (null);
  const [exitReason, setExitReason] = useState("");
  const [exitDate, setExitDate] = useState("");
  const [exitLoginDays, setExitLoginDays] = useState("45");
  const [exitDocument, setExitDocument] = useState<File | null>(null);

  const certificationDocuments = (documents || []).filter((doc) => {
  return (
    String(doc.document_type || "").toLowerCase() ===
    "professional certification"
  );
});

  const maskString = (str?: string | null, visibleCount = 4) => {
    if (!str) return "N/A";
    if (str.length <= visibleCount) return str;
    return "*".repeat(str.length - visibleCount) + str.slice(-visibleCount);
  };

  const renderSensitiveField = (label: string,value: string | null | undefined,fieldKey: string) => {
      const canReveal = role === "hr" || role === "ceo";
      const isRevealed = Boolean(revealedFields[fieldKey]);
      const hasValue = Boolean(value?.trim());

      return (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            {label}
          </p>

          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 break-all text-sm font-medium text-slate-900">
              {hasValue ? canReveal && isRevealed ? value : fieldKey === "ifsc_code" ? `${"*".repeat(Math.max(0, value!.length - 4))}${value!.slice(-4)}` : maskString(value, 4)  : "N/A"}
            </span>

            {canReveal && hasValue && (
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setRevealedFields((previous) =>
                    ({
                      ...previous,
                      [fieldKey]: !previous[fieldKey],
                    }))
                  }
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  title={isRevealed ? "Hide value" : "Reveal value"}
                  aria-label={isRevealed ? `Hide ${label}` : `Reveal ${label}`}
                >
                  {isRevealed ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(value!);
                      toast.success(`${label} copied`);
                    } catch {
                      toast.error("Could not copy. Check browser clipboard permissions.");
                    }
                  }}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  title={`Copy ${label}`}
                  aria-label={`Copy ${label}`}
                >
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      );
    };

  const formatDate = (dateStr?: string | null) => {
    if (!dateStr) return "N/A";
    return new Date(dateStr).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  };

  const calculateAge = (dateStr?: string | null): string => {
    if (!dateStr) return "N/A";

    const dob = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(dob.getTime())) return "N/A";

    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();

    if (
      today.getMonth() < dob.getMonth() ||
      (today.getMonth() === dob.getMonth() &&
        today.getDate() < dob.getDate())
    ) {
      age--;
    }

    return age >= 0 ? `${age} Years` : "N/A";
  };

  const calculatePlannedLastWorkingDate = (date: string,days: number) => 
  {
    if (!date || !Number.isInteger(days) || days < 1) return "";

    const result = new Date(`${date}T00:00:00`);
    if (Number.isNaN(result.getTime())) return "";

    result.setDate(result.getDate() + days);
    return [
      result.getFullYear(),
      String(result.getMonth() + 1).padStart(2, "0"),
      String(result.getDate()).padStart(2, "0"),
    ].join("-");
  };



  const noticeEmployee = employee as Employee & {
    resignation_date?: string | null;
    notice_period_days?: number | null;
    planned_last_working_date?: string | null;
    notice_status?: string | null;
    early_release_date?: string | null;
    early_release_reason?: string | null;
  };

  const educationDetails =
  (employee as Employee & {
    educational_details?: Record<string, string> | null;
  }).educational_details || {};

  const educationSections = [
    { title: "10th / SSC", prefix: "education_10th" },
    { title: "12th / Intermediate", prefix: "education_12th" },
    { title: "Graduation", prefix: "education_graduation" },
    { title: "Post Graduation", prefix: "education_post_graduation" },
    { title: "Diploma", prefix: "education_diploma" },
  ];
  const getEducationValue = (value: unknown): string => {
    if (value === null || value === undefined) {
      return "";
    }

    return String(value).trim();
  };


//   const educationDetails =
//   (employee as Employee & {
//     educational_details?: Record<string, string> | null;
//   }).educational_details || {};

// const educationSections = [
//   { title: "10th", prefix: "education_10th" },
//   { title: "12th", prefix: "education_12th" },
//   { title: "Graduation", prefix: "education_graduation" },
//   { title: "Post Graduation", prefix: "education_post_graduation" },
//   { title: "Diploma", prefix: "education_diploma" },
// ];

  const isOnNotice = noticeEmployee.notice_status === "notice_period" || employee.status?.toLowerCase() === "on_notice";

  const plannedLastWorkingDate = noticeEmployee.planned_last_working_date || calculatePlannedLastWorkingDate(
      noticeEmployee.resignation_date || resignationDate,
      noticeEmployee.notice_period_days ?? effectiveNoticeDays,
    );

  const loadGratuity = async () => {
    try {
      setGratuityLoading(true);
      const response = await fetch(
        `/api/employees/${employee.id}/gratuity`
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Failed to load gratuity");
      }
      setGratuity(result as GratuityInfo);
    } catch (error: unknown) {
      console.error("Gratuity load error:", error);
      const msg = error instanceof Error ? error.message : "Failed to load gratuity";
      toast.error(msg);
    } finally {
      setGratuityLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 10) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void loadGratuity();
    }
  }, [activeTab]);

  {/* Tab : Skills & Certification */}
<div className={activeTab === 5 ? "block" : "hidden"}>
  <div className="space-y-6">

    {/* Professional Certification */}
    <section className="rounded-xl border border-slate-200 p-5">
      <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-900">
        Professional Certification
      </h3>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">

        <div>
          <label className="mb-1.5 block text-xs font-bold text-slate-700">
            Certification Name
          </label>
        <div>
  <label className="mb-1.5 block text-xs font-bold text-slate-700">
    Certification Name
  </label>
  <p className="text-sm text-slate-900">
    {employee.professional_certification_name || "Not provided"}
  </p>
</div>
        </div>

        <div>
  <label className="mb-1.5 block text-xs font-bold text-slate-700">
    Organization
  </label>
  <p className="text-sm text-slate-900">
    {employee.professional_certification_organization || "Not provided"}
  </p>
</div>

     <div>
  <label className="mb-1.5 block text-xs font-bold text-slate-700">
    Credential ID
  </label>
  <p className="text-sm text-slate-900">
    {employee.professional_certification_credential_id || "Not provided"}
  </p>
</div>

        <div>
  <label className="mb-1.5 block text-xs font-bold text-slate-700">
    Issue Date
  </label>
  <p className="text-sm text-slate-900">
    {employee.professional_certification_issue_date || "Not provided"}
  </p>
</div>

<div>
  <label className="mb-1.5 block text-xs font-bold text-slate-700">
    Expiry Date
  </label>
  <p className="text-sm text-slate-900">
    {employee.professional_certification_expiry_date || "Not provided"}
  </p>
</div>
      </div>
    </section>

    {/* Technical Skills */}
    <section className="rounded-xl border border-slate-200 p-5">
      <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-900">
        Technical Skills
      </h3>

      <div className="flex flex-wrap gap-2">
  {(employee.technical_skills ?? []).map((skill, index) => (
    <span
      key={`${skill}-${index}`}
      className="rounded-full bg-indigo-50 px-3 py-2 text-sm text-indigo-700"
    >
      {skill}
    </span>
  ))}
</div>
    </section>

  </div>
</div>

const getEmployeeStatusLabel = () => {
  const status = String(employee.status || "").toLowerCase();
  const noticeStatus = String(noticeEmployee.notice_status || "").toLowerCase();

  if (status === "on_notice" || noticeStatus === "notice_period") {
    return "On Notice";
  }

  if (noticeStatus === "notice_completed") {
    return "Notice Completed";
  }

  if (noticeStatus === "early_release") {
    return "Early Released";
  }

  return status.replace(/_/g, " ");
};

  const getStatusBadge = () => {
    const status = String(employee.status || "").toLowerCase();
    const noticeStatus = String(noticeEmployee.notice_status || "").toLowerCase();

    if (status === "on_notice" || noticeStatus === "notice_period") {
      return "bg-amber-50 text-amber-700 border-amber-200";
    }

    if (noticeStatus === "notice_completed") {
      return "bg-blue-50 text-blue-700 border-blue-200";
    }

    if (noticeStatus === "early_release") {
      return "bg-purple-50 text-purple-700 border-purple-200";
    }

    switch (status) {
      case "active":
        return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "terminated":
        return "bg-rose-50 text-rose-700 border-rose-200";
      default:
        return "bg-slate-50 text-slate-700 border-slate-200";
    }
  };


  const getLastWorkingDate = (emp: Employee): string | null => {
    const details = emp as Employee & {
      notice_status?: string | null;
      planned_last_working_date?: string | null;
      exit_date?: string | null;
    };

    const status = String(emp.status || "")
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_");

    const noticeStatus = String(details.notice_status || "").toLowerCase();

    if (
      status === "on_notice" ||
      (status === "resigned" && noticeStatus === "notice_period")
    ) {
      return details.planned_last_working_date || null;
    }

    const exitStatuses = [
      "resigned",
      "resignation",
      "terminated",
      "laid_off",
    ];

    if (exitStatuses.includes(status)) {
      return details.exit_date || details.planned_last_working_date || null;
    }

    return null;
  };


  const handleConfirmExit = async () => {
    if (!exitAction) return;

    if (!exitReason.trim()) {
      toast.error("Please enter the reason");
      return;
    }

    if (!exitDocument) {
      toast.error("Please upload a supporting document");
      return;
    }

    const isResignation = exitAction === "resigned";

    if (isResignation) {
      if (!resignationDate) {
        toast.error("Please select the resignation date");
        return;
      }

      const days = effectiveNoticeDays;

      if (!Number.isInteger(days) || days < 1 || days > 365) {
        toast.error("Notice period must be between 1 and 365 days");
        return;
      }
    } else if (!exitDate) {
      toast.error("Please select the exit date");
      return;
    }

    if (!employee?.id) {
      toast.error("Employee ID not found");
      return;
    }

    try {
      setIsLoading(true);

      const supabase = createClient();

      const fileExtension = exitDocument.name.split(".").pop() || "file";
      const fileName = `${crypto.randomUUID()}.${fileExtension}`;
      const filePath = `${employee.id}/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from("employee-exit-documents")
        .upload(filePath, exitDocument);

      if (uploadError) {
        throw new Error(uploadError.message);
      }

      let response: Response;

      if (isResignation) {
        // Submit a request only. Do not change the employee's status yet.
        response = await fetch("/api/resignations", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            employee_id: employee.id,
            resignation_date: resignationDate,
            notice_period_days: effectiveNoticeDays,
            planned_last_working_date: calculatePlannedLastWorkingDate(
              resignationDate,
              effectiveNoticeDays
            ),
            reason: exitReason.trim(),
            document_url: filePath,
            document_name: exitDocument.name,
          }),
        });
      } else {
        // Keep the existing termination / layoff behavior unchanged.
        response = await fetch(`/api/employees/${employee.id}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status: exitAction,
            exit_reason: exitReason.trim(),
            exit_document_url: filePath,
            exit_document_name: exitDocument.name,
            exit_date: exitDate,
            temporary_login_days: Number(exitLoginDays),
          }),
        });
      }

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ||
            (isResignation
              ? "Failed to submit resignation request"
              : "Failed to update employee")
        );
      }

      toast.success(
        isResignation
          ? "Resignation submitted for HR approval"
          : "Employee exit updated successfully"
      );

      setExitAction(null);
      setShowExitMenu(false);
      setExitReason("");
      setExitDate("");
      setResignationDate("");
      setNoticePeriodDays("30");
      setCustomNoticeDays("120");
      setExitDocument(null);

      router.refresh();
    } catch (error: unknown) {
      console.error("Exit employee error:", error);
      const msg = error instanceof Error ? error.message : "Failed to process employee exit";
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };



  const handleEarlyRelease = async () => {
    if (!earlyReleaseDate) {
      toast.error("Please select the actual release date");
      return;
    }

    if (!earlyReleaseReason.trim()) {
      toast.error("Early-release reason is required");
      return;
    }

    if (!exitLoginDays.trim()) {
      toast.error("Please enter temporary login access days");
      return;
    }

    const loginDays = Number(exitLoginDays);

    if (!Number.isInteger(loginDays) || loginDays < 0 || loginDays > 45) {
      toast.error("Login access must be between 0 and 45 days");
      return;
    }

    // The release date must be earlier than the approved planned LWD.
    if (
      plannedLastWorkingDate &&
      earlyReleaseDate >= plannedLastWorkingDate
    ) {
      toast.error(
        "Early-release date must be earlier than the planned last working date"
      );
      return;
    }

    if (
      !(await showAppConfirm(
        "Are you sure you want to approve early release for this employee?",
        {
          title: "Approve early release",
          confirmLabel: "Approve",
        }
      ))
    ) {
      return;
    }

    try {
      setIsLoading(true);

      const response = await fetch(`/api/employees/${employee.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "resigned",
          notice_status: "early_release",
          early_release_date: earlyReleaseDate,
          early_release_reason: earlyReleaseReason.trim(),
          temporary_login_days: loginDays,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Failed to record early release");
      }

      toast.success("Early release recorded successfully");

      setShowEarlyReleaseForm(false);
      setEarlyReleaseDate("");
      setEarlyReleaseReason("");

      router.refresh();
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : "Failed to record early release";

      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };


  const handleCompleteNotice = async () => {
    if (!plannedLastWorkingDate) {
      toast.error("Planned last working date is missing");
      return;
    }

    const loginDays = Number(exitLoginDays);

    if ( !exitLoginDays.trim() || !Number.isInteger(loginDays) || loginDays < 0 || loginDays > 45)
    {
      toast.error("Login access must be between 0 and 45 days");
      return;
    }

    try {
      setIsLoading(true);
      const response = await fetch(`/api/employees/${employee.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "resigned",
          notice_status: "notice_completed",
          planned_last_working_date: plannedLastWorkingDate,
          exit_date: plannedLastWorkingDate,
          temporary_login_days: loginDays,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Failed to complete notice period");
      }

      toast.success("Notice period completed successfully");
      setShowCompleteNoticeConfirm(false);
      router.refresh();
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : "Failed to complete notice period";
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const currentStatus = String(employee.status || "").toLowerCase();
  const currentNoticeStatus = String(noticeEmployee.notice_status || "").toLowerCase();

  const isExitStatus =
    ["laid_off", "terminated", "inactive"].includes(currentStatus) ||
    (currentStatus === "resigned" && currentNoticeStatus !== "notice_period");

  const tabs = [
    { name: "Personal", icon: User },                         
    { name: "Current Employment", icon: Briefcase },          
    { name: "Previous Employment", icon: Briefcase },          
    { name: "Education", icon: FileText },  
    { name: "Skills & Certification", icon: KeyRound },                  
    { name: "Statutory", icon: File },                         
            
    { name: "Bank & Identity", icon: CreditCard },             
    { name: "Address", icon: MapPin },                         
    { name: "Documentation", icon: FileText },                 
    { name: "Accessory Management", icon: LaptopMinimal },     
    { name: "Gratuity", icon: Gift },                        
    { name: "Employee Exit", icon: UserX },                    
  ];

  const handleTakeGratuity = () => {
    setGratuityConfirm(true);
  };

  const processGratuity = async () => {
    if (!gratuityConfirm) return;

    setGratuityConfirm(false);

    try {
      setGratuityProcessing(true);

      const response = await fetch(
        `/api/employees/${employee.id}/gratuity`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({}),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || "Failed to process gratuity"
        );
      }

      await loadGratuity();

      setGratuityMessage({
        type: "success",
        message: `Gratuity of ₹${Number(
          result.amount
        ).toLocaleString("en-IN", {
          minimumFractionDigits: 2,
        })} processed successfully.`,
      });
    } catch (error: unknown) {
      console.error(
        "Gratuity processing error:",
        error
      );

      const msg = error instanceof Error ? error.message : "Failed to process gratuity";
      setGratuityMessage({
        type: "error",
        message: msg,
      });
    } finally {
      setGratuityProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/90 p-6 sm:p-7 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
        <div className="flex items-center gap-5">
          {/* Employee Profile Photo */}
          <div className="w-18 h-18 sm:w-20 sm:h-20 overflow-hidden rounded-2xl bg-indigo-100 shadow-md shadow-indigo-100">
            {employee.profile_photo_url ? (
              <Image
                src={employee.profile_photo_url}
                width={40}
                height={40}
                alt={`${employee.first_name} ${employee.last_name}`}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-tr from-indigo-500 to-indigo-600 text-2xl font-bold text-white">
                {employee.first_name?.[0]}
                {employee.last_name?.[0]}
              </div>
            )}
          </div>

          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              {employee.first_name} {employee.last_name}
            </h1>

            <div className="text-slate-500 mt-1 flex flex-wrap items-center gap-2.5 text-xs sm:text-sm font-medium">
              <span className="text-indigo-600 font-semibold">
                {employee.designation || "No Designation"}
              </span>
              <span>&bull;</span>
              <span>{employee.department?.name || "General"}</span>
              <span>&bull;</span>
              <span className="font-mono text-slate-400">{employee.email}</span>
            </div>

            <div className="mt-3 flex items-center gap-2.5">
              <span
                className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] uppercase tracking-wider border ${getStatusBadge()}`}
              >
                {getEmployeeStatusLabel()}
              </span>

              <span className="font-mono text-xs font-semibold px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                {employee.employee_id}
              </span>
            </div>
          </div>
        </div>

        {(role === "ceo" || role === "hr") &&
          !["resigned", "laid_off", "terminated", "inactive"].includes(
            employee.status?.toLowerCase() || ""
          ) && (
            <Link
              href={`/dashboard/employees/${employee.id}/edit`}
              className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm hover:shadow transition-all"
            >
              <Edit className="w-4 h-4" />
              <span>Edit Profile</span>
            </Link>
          )}
      </div>

      {/* Tabs Layout */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/90 overflow-hidden">
        <div className="flex border-b border-slate-100 bg-slate-50/50 px-3 pt-2 overflow-x-auto gap-2">
          {tabs.map((tab, idx) => {
            const Icon = tab.icon;
            const isActive = activeTab === idx;

            return (
              <button
                key={tab.name}
                onClick={() => setActiveTab(idx)}
                className={`flex items-center gap-2 px-4 py-3 text-xs font-bold rounded-t-xl transition-all whitespace-nowrap ${
                  isActive
                    ? "bg-white text-indigo-600 border-t-2 border-indigo-600 shadow-sm"
                    : "text-slate-500 hover:text-slate-800 hover:bg-slate-100/60"
                }`}
              >
                <Icon
                  className={`w-4 h-4 ${
                    isActive ? "text-indigo-600" : "text-slate-400"
                  }`}
                />
                <span>{tab.name}</span>
              </button>
            );
          })}
        </div>

        <div className="p-6 sm:p-7">
          {/* Personal */}
          {activeTab === 0 && (
            <div className="space-y-8">
              {/* PERSONAL INFORMATION */}
              <section>
                <div className="mb-5 flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50">
                    <User className="h-5 w-5 text-indigo-600" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Personal Information
                    </h3>
                    <p className="text-xs text-slate-500">
                      Employee&apos;s personal and family details
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <DetailTile label="First Name" value={employee.first_name} />
                  <DetailTile label="Last Name" value={employee.last_name} />
                  <DetailTile label="Email Address" value={employee.email} />
                  <DetailTile
                    label="Phone Number"
                    value={
                      employee.phone ? (
                        <span className="inline-flex items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700">
                            <span aria-hidden="true">{employeePhoneCountryFlag}</span>
                            <span>{employeePhoneCountryCode}</span>
                          </span>
                          <span>{employee.phone}</span>
                        </span>
                      ) : (
                        "N/A"
                      )
                    }
                  />
                  <DetailTile
                    label="Date of Birth"
                    value={formatDate(employee.date_of_birth)}
                  />
                  <DetailTile
                    label="Age"
                    value={calculateAge(employee.date_of_birth)}
                  />
                  <DetailTile
                    label="Gender"
                    value={
                      <span className="capitalize">
                        {employee.gender || "N/A"}
                      </span>
                    }
                  />
                  <DetailTile label="Blood Group" value={employee.blood_group} />
                  <DetailTile
                    label="Marital Status"
                    value={
                      <span className="capitalize">
                        {employee.marital_status || "N/A"}
                      </span>
                    }
                  />

                  {employee.mother_name?.trim() && (
                    <DetailTile
                      label="Mother's Name"
                      value={employee.mother_name}
                    />
                  )}

                  {employee.father_name?.trim() && (
                    <DetailTile
                      label="Father's Name"
                      value={employee.father_name}
                    />
                  )}

                  {employee.nominee_name?.trim() && (
                    <DetailTile
                      label="Nominee Name"
                      value={employee.nominee_name}
                    />
                  )}
                </div>
              </section>

              {/* EMERGENCY CONTACTS */}
              <section className="border-t border-slate-200 pt-7">
                <div className="mb-5 flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50">
                    <Phone className="h-5 w-5 text-rose-600" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Emergency Contacts
                    </h3>
                    <p className="text-xs text-slate-500">
                      People to contact in case of an emergency
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {[
                    {
                      name: employee.emergency_contact_name,
                      relation: employee.emergency_contact_relation,
                      phone: employee.emergency_contact_phone,
                    },
                    {
                      name: employee.emergency_contact_name_2,
                      relation: employee.emergency_contact_relation_2,
                      phone: employee.emergency_contact_phone_2,
                    },
                    {
                      name: employee.emergency_contact_name_3,
                      relation: employee.emergency_contact_relation_3,
                      phone: employee.emergency_contact_phone_3,
                    },
                  ]
                    .filter(
                      (contact) =>
                        contact.name || contact.relation || contact.phone
                    )
                    .map((contact, index) => (
                      <div
                        key={index}
                        className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm"
                      >
                        <div className="mb-4 flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Contact {index + 1}
                          </span>
                          <span className="rounded-lg bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-600">
                            Emergency
                          </span>
                        </div>

                        <div className="space-y-4">
                          <div>
                            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">
                              Contact Name
                            </p>
                            <p className="text-sm font-semibold text-slate-900">
                              {contact.name || "N/A"}
                            </p>
                          </div>

                          <div>
                            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">
                              Relationship
                            </p>
                            <p className="text-sm font-medium capitalize text-slate-700">
                              {contact.relation || "N/A"}
                            </p>
                          </div>

                          <div className="border-t border-slate-100 pt-3">
                            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">
                              Contact Phone
                            </p>
                            <div className="flex items-center gap-2">
                              <Phone className="h-4 w-4 text-slate-400" />
                              <p className="text-sm font-semibold text-slate-800">
                                {contact.phone || "N/A"}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}

                  {![
                    employee.emergency_contact_name,
                    employee.emergency_contact_relation,
                    employee.emergency_contact_phone,
                    employee.emergency_contact_name_2,
                    employee.emergency_contact_relation_2,
                    employee.emergency_contact_phone_2,
                    employee.emergency_contact_name_3,
                    employee.emergency_contact_relation_3,
                    employee.emergency_contact_phone_3,
                  ].some(Boolean) && (
                    <div className="col-span-full rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center">
                      <Phone className="mx-auto mb-3 h-7 w-7 text-slate-300" />
                      <p className="text-sm font-semibold text-slate-600">
                        No Emergency Contacts
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        No emergency contact information has been provided.
                      </p>
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}

          {/* Current Employment */}
          {activeTab === 1 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <DetailTile label="Employee ID" value={employee.employee_id} />
              <DetailTile label="Department" value={employee.department?.name} />
              <DetailTile label="Designation" value={employee.designation} />
              <DetailTile
                label="Annual CTC"
                value={
                  employee.salary
                    ? `₹${employee.salary.toLocaleString("en-IN")} LPA`
                    : "N/A"
                }
              />
              <DetailTile
                label="Employment Type"
                value={
                  <span className="capitalize">
                    {employee.employment_type?.replace("-", " ") || "N/A"}
                  </span>
                }
              />
              <DetailTile
                label="Joining Date"
                value={formatDate(employee.joining_date)}
              />
              <DetailTile
                label="Probation End Date"
                value={formatDate(employee.probation_end_date)}
              />
              <DetailTile
                label="Shift"
                value={
                  employee.shift_type === "night"
                    ? "Night (06:30 PM – 03:30 AM)"
                    : "General (09:00 AM – 06:00 PM)"
                }
              />
              <DetailTile
                label="Experience Level"
                value={
                  employee.experience_level === "fresher"
                    ? "Fresher"
                    : employee.experience_level === "experienced"
                      ? "Experienced"
                      : "Not provided"
                }
              />
              <DetailTile
                label="Total Experience"
                value={
                  employee.experience_level === "fresher"
                    ? "0 Years, 0 Months"
                    : employee.experience_level === "experienced"
                      ? employee.total_experience_years == null &&
                        employee.total_experience_months == null
                        ? "Not provided"
                        : `${employee.total_experience_years ?? 0} Years, ${
                            employee.total_experience_months ?? 0
                          } Months`
                      : "Not provided"
                }
              />
              <DetailTile
                label="Reporting Manager"
                value={employee.assigned_reporting_manager_name || "Not Assigned"}
              />
              <DetailTile label="Work Location" value={employee.work_location} />
            </div>
          )}

          {/* Previous Employment - Read Only */}

{/* Previous Employment - Read Only */}
{activeTab === 2 && (
  <div className="space-y-6">
    <div>
      <h2 className="text-lg font-bold text-slate-800">
        Previous Employment
      </h2>
      <p className="text-sm text-slate-500 mt-1">
        Previous company details and employment history.
      </p>
    </div>

    {employee.experience_level?.toLowerCase() === "fresher" ? (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center">
        <h3 className="text-base font-semibold text-slate-700">
          Not Applicable
        </h3>
        <p className="mt-1 text-sm text-slate-500">
          Previous employment is not applicable for Fresher employees.
        </p>
      </div>
    ) : previousEmploymentRecords &&
      previousEmploymentRecords.length > 0 ? (
      <div className="space-y-4">
        {previousEmploymentRecords.map((employment, index) => {
          const companyName =
            typeof employment.company_name === "string"
              ? employment.company_name
              : "";

          const designation =
            typeof employment.designation === "string"
              ? employment.designation
              : "";

          const joiningDate =
            typeof employment.employment_start_date === "string"
              ? employment.employment_start_date
              : null;

          const lastWorkingDate =
            typeof employment.employment_end_date === "string"
              ? employment.employment_end_date
              : null;

          const totalExperience = formatEmploymentDuration(
            joiningDate,
            lastWorkingDate
          );

          const experienceLetter =
            typeof employment.experience_letter_url === "string"
              ? employment.experience_letter_url
              : "";

          const relievingLetter =
            typeof employment.relieving_letter_url === "string"
              ? employment.relieving_letter_url
              : typeof employment.reliving_letter_url === "string"
                ? employment.reliving_letter_url
                : "";

          return (
            <div
              key={String(employment.id || index)}
              className="rounded-xl border border-slate-200 bg-white p-5"
            >
              <div className="flex items-center justify-between gap-3 mb-5">
                <h3 className="font-semibold text-slate-800">
                  Previous Employment {index + 1}
                </h3>

                <span className="text-xs font-medium px-3 py-1 rounded-full bg-slate-100 text-slate-600">
                  Previous Company
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                <DetailTile
                  label="Company Name"
                  value={companyName || "N/A"}
                />

                <DetailTile
                  label="Designation"
                  value={designation || "N/A"}
                />

                <DetailTile
                  label="Date of Joining"
                  value={joiningDate ? formatDate(joiningDate) : "N/A"}
                />

                <DetailTile
                  label="Last Working Date"
                  value={
                    lastWorkingDate
                      ? formatDate(lastWorkingDate)
                      : "N/A"
                  }
                />

                <DetailTile
                  label="Total Experience"
                  value={totalExperience}
                />
              </div>

              {(experienceLetter || relievingLetter) && (
                <div className="mt-5 pt-4 border-t border-slate-100">
                  <h4 className="text-sm font-semibold text-slate-700 mb-3">
                    Employment Documents
                  </h4>

                  <div className="flex flex-wrap gap-3">
                    {experienceLetter && (
                      <a
                        href={experienceLetter}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-blue-600 hover:bg-blue-50"
                      >
                        <FileText className="w-4 h-4" />
                        Experience Letter
                      </a>
                    )}

                    {relievingLetter && (
                      <a
                        href={relievingLetter}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-blue-600 hover:bg-blue-50"
                      >
                        <FileText className="w-4 h-4" />
                        Relieving Letter
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    ) : (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center">
        <Briefcase className="w-10 h-10 mx-auto text-slate-400 mb-3" />

        <h3 className="font-semibold text-slate-700">
          No Previous Employment Records
        </h3>

        <p className="text-sm text-slate-500 mt-1">
          No previous company details have been added for this employee.
        </p>
      </div>
    )}
  </div>
)}


          {/* Education Details - Read Only */}
          {activeTab === 3 && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-slate-800">
                    Education Details
                  </h3>
                  <p className="mt-1 text-sm text-slate-500">
                    Academic qualifications submitted during onboarding.
                  </p>
                </div>

                <span className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700">
                  {educationRecords.length} Qualifications
                </span>
              </div>

              {educationRecords.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {educationRecords.map((record, index) => {
                    const getValue = (value: unknown): string =>
                      value === null || value === undefined
                        ? ""
                        : String(value).trim();

                    const qualification =
                      getValue(record.qualification_name) ||
                      getValue(record.qualification_type) ||
                      `Education ${index + 1}`;

                    const resultValue = getValue(record.result_value);
                    const resultTotal = getValue(record.result_total);
                    const resultType = getValue(record.result_type);

                    const result =
                      resultValue && resultTotal
                        ? `${resultValue} / ${resultTotal}`
                        : resultValue;

                    const fields = [
                      { label: "Course", value: getValue(record.course) },
                      // {
                      //   label: "Specialization",
                      //   value: getValue(record.specialization),
                      // },
                      { label: "Course", value: getValue(record.stream) },
                      {
                        label: "School/Board",
                        value: getValue(record.institution_name),
                      },
                      // { label: "Board", value: getValue(record.board) },
                      // {
                      //   label: "University",
                      //   value: getValue(record.university),
                      // },
                    ].filter((field) => field.value !== "");

                    return (
                      <div
                        key={String(record.id ?? index)}
                        className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-all hover:border-blue-200 hover:shadow-md"
                      >
                        <div className="mb-4 flex items-start gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              width="21"
                              height="21"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="m22 10-10-5-10 5 10 5 10-5Z" />
                              <path d="M6 12.5V17c3.5 2.5 8.5 2.5 12 0v-4.5" />
                              <path d="M22 10v6" />
                            </svg>
                          </div>

                          <div className="min-w-0 flex-1">
                            <h4 className="text-sm font-bold text-slate-800">
                              {qualification}
                            </h4>
                            <p className="mt-1 text-xs text-slate-400">
                              Qualification {index + 1}
                            </p>
                          </div>
                        </div>

                        {getValue(record.year_of_passing) && (
                          <div className="mb-4 rounded-lg bg-slate-50 px-3 py-2">
                            <p className="text-xs text-slate-400">
                              Year of Passing
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-700">
                              {getValue(record.year_of_passing)}
                            </p>
                          </div>
                        )}

                        <div className="flex-1 space-y-3">
                          {fields.map((field) => (
                            <div
                              key={field.label}
                              className="border-b border-slate-100 pb-2 last:border-0"
                            >
                              <p className="text-xs font-medium text-slate-400">
                                {field.label}
                              </p>
                              <p className="mt-1 break-words text-sm font-semibold text-slate-700">
                                {field.value}
                              </p>
                            </div>
                          ))}
                        </div>

                        {(result || resultType) && (
                          <div className="mt-4 border-t border-slate-100 pt-4">
                            <p className="mb-2 text-xs font-medium text-slate-400">
                              Academic Result
                            </p>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-medium text-slate-500">
                                {resultType || "Result"}
                              </span>
                              {result && (
                                <span className="rounded-lg bg-emerald-50 px-3 py-1.5 text-sm font-bold text-emerald-700">
                                  {result}
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center">
                  <p className="text-sm font-semibold text-slate-600">
                    No Education Records
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Your submitted academic qualifications will appear here.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Statutory Eligibility */}
          {/* {activeTab === 5 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-3 uppercase tracking-wider text-slate-400">
                  Statutory Eligibility
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <DetailTile
                    label="ESI / Health Care Eligible"
                    value={employee.esi_healthcare_eligible ? "Yes" : "No"}
                  />

                  {employee.esi_healthcare_eligible && (
                    <DetailTile
                      label="ESI Number"
                      value={employee.esi_number}
                    />
                  )}

                  <DetailTile
                    label="P.F Eligible"
                    value={employee.pf_eligible ? "Yes" : "No"}
                  />

                  {employee.pf_eligible && (
                    <DetailTile
                      label="UAN Number"
                      value={employee.uan_number}
                    />
                  )}

                  <DetailTile
                    label="P.T Eligible"
                    value={employee.pt_eligible ? "Yes" : "No"}
                  />

                  {employee.pt_eligible && (
                    <DetailTile
                      label="P.T Number"
                      value={employee.pt_number}
                    />
                  )}

                  <DetailTile
                    label="T.D.S Eligible"
                    value={employee.tds_eligible ? "Yes" : "No"}
                  />
                </div>
              </div>
            </div>
          )} */}

          {/* Skills & Certification */}
          {activeTab === 4 && (
            <div className="space-y-6">
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-900">
                  Professional Certification
                </h3>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <DetailTile
                    label="Certification Name"
                    value={employee.professional_certification_name}
                  />
                  <DetailTile
                    label="Organization"
                    value={employee.professional_certification_organization}
                  />
                  <DetailTile
                    label="Credential ID"
                    value={employee.professional_certification_credential_id}
                  />
                  <DetailTile
                    label="Issue Date"
                    value={formatDate(
                      employee.professional_certification_issue_date
                    )}
                  />
                  <DetailTile
                    label="Expiry Date"
                    value={formatDate(
                      employee.professional_certification_expiry_date
                    )}
                  />
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-900">
                  Technical Skills
                </h3>

                <div className="flex flex-wrap gap-2">
                  {Array.isArray(employee.technical_skills) &&
                  employee.technical_skills.length > 0 ? (
                    employee.technical_skills.map((skill, index) => (
                      <span
                        key={`${skill}-${index}`}
                        className="rounded-full bg-blue-50 px-3 py-1.5 text-sm font-medium text-blue-700"
                      >
                        {skill}
                      </span>
                    ))
                  ) : (
                    <p className="text-sm text-slate-500">
                      No technical skills added.
                    </p>
                  )}
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-900">
                  Uploaded Certification
                </h3>

                {certificationDocuments.length > 0 ? (
                  <div className="space-y-3">
                    {certificationDocuments.map((doc) => (
                      <div
                        key={doc.id}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="rounded-lg bg-indigo-100 p-3">
                            <FileText className="h-5 w-5 text-indigo-600" />
                          </div>

                          <div className="min-w-0">
                            <p className="break-words text-sm font-semibold text-slate-900">
                              {doc.document_name ||
                                "Professional Certification"}
                            </p>
                            <p className="text-xs text-slate-500">
                              Professional Certification
                            </p>
                          </div>
                        </div>

                        {doc.document_url && (
                          <a
                            href={doc.document_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                          >
                            <Eye className="h-4 w-4" />
                            View Certificate
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">
                    No certification document uploaded.
                  </p>
                )}
              </section>
            </div>
          )}

          {activeTab === 5 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-3 uppercase tracking-wider text-slate-400">
                  Statutory Eligibility
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <DetailTile
                    label="ESI / Health Care Eligible"
                    value={employee.esi_healthcare_eligible ? "Yes" : "No"}
                  />

                  {employee.esi_healthcare_eligible && (
                    <DetailTile
                      label="ESI Number"
                      value={employee.esi_number}
                    />
                  )}

                  <DetailTile
                    label="P.F Eligible"
                    value={employee.pf_eligible ? "Yes" : "No"}
                  />

                  {employee.pf_eligible && (
                    <DetailTile
                      label="UAN Number"
                      value={employee.uan_number}
                    />
                  )}

                  <DetailTile
                    label="P.T Eligible"
                    value={employee.pt_eligible ? "Yes" : "No"}
                  />

                  {employee.pt_eligible && (
                    <DetailTile
                      label="P.T Number"
                      value={employee.pt_number}
                    />
                  )}

                  <DetailTile
                    label="T.D.S Eligible"
                    value={employee.tds_eligible ? "Yes" : "No"}
                  />
                </div>
              </div>
            </div>
          )}


          {/* Bank & Identity */}
          {activeTab === 6 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-3 uppercase tracking-wider text-slate-400">
                  Bank Details
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <DetailTile
                    label="Bank Account Name"
                    value={employee.bank_account_holder_name}
                  />
                  <DetailTile label="Bank Name" value={employee.bank_name} />
                  {renderSensitiveField(
                    "Bank Account Number",
                    employee.bank_account_number,
                    "bank_account_number"
                  )}
                  {renderSensitiveField(
                    "IFSC Code",
                    employee.ifsc_code,
                    "ifsc_code"
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <h3 className="text-sm font-bold text-slate-900 mb-3 uppercase tracking-wider text-slate-400">
                  Official Identification
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {renderSensitiveField(
                    "PAN Number",
                    employee.pan_number,
                    "pan_number"
                  )}
                  {renderSensitiveField(
                    "Aadhaar Number",
                    employee.aadhar_number,
                    "aadhar_number"
                  )}
                  {renderSensitiveField(
                    "Passport Number",
                    employee.passport_number,
                    "passport_number"
                  )}
                  {renderSensitiveField(
                    "Driving License",
                    employee.driving_license_number,
                    "driving_license_number"
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Address */}
          {activeTab === 7 && (
            <div className="space-y-8">
              {/* COMMUNICATION ADDRESS */}
              <div className="pt-6 border-t border-slate-100">
                <div className="flex items-center gap-2 mb-4">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center">
                    <MapPin className="w-4 h-4 text-blue-600" />
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Communication Address
                    </h3>
                    <p className="text-xs text-slate-500">
                      Employee&apos;s current or temporary residential address
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="md:col-span-2 lg:col-span-3">
                    <DetailTile
                      label="Address"
                      value={employee.temporary_address}
                    />
                  </div>
                  <DetailTile label="City" value={employee.temporary_city} />
                  <DetailTile label="State" value={employee.temporary_state} />
                  <DetailTile
                    label="Pincode"
                    value={employee.temporary_pincode}
                  />
                </div>
              </div>

              {/* PERMANENT ADDRESS */}
              <div>
                <div className="flex items-center gap-2 mb-4">
                  <div className="w-8 h-8 rounded-lg bg-indigo-50 flex items-center justify-center">
                    <MapPin className="w-4 h-4 text-indigo-600" />
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Permanent Address
                    </h3>
                    <p className="text-xs text-slate-500">
                      Employee&apos;s permanent residential address
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="md:col-span-2 lg:col-span-3">
                    <DetailTile
                      label="Address"
                      value={employee.permanent_address}
                    />
                  </div>
                  <DetailTile label="City" value={employee.permanent_city} />
                  <DetailTile label="State" value={employee.permanent_state} />
                  <DetailTile
                    label="Pincode"
                    value={employee.permanent_pincode}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Documents */}
          {activeTab === 8 && (
            <div>
              <DocumentUpload
                employeeId={employee.id}
                documents={documents}
                canUpload={false}
              />
            </div>
          )}

          {/* Accessory Management */}
          {activeTab === 9 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-3 uppercase tracking-wider text-slate-400">
                  Assigned Equipment
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <DetailTile
                    label="Accessory Type"
                    value={employee.accessory_type}
                  />
                  <DetailTile
                    label="Serial Number"
                    value={employee.accessory_serial}
                  />
                </div>
              </div>

              <div className="pt-5 border-t border-slate-100">
                <h3 className="text-sm font-bold text-slate-900 mb-3 uppercase tracking-wider text-slate-400">
                  Peripherals
                </h3>

                {employee.peripherals && employee.peripherals.length > 0 ? (
                  <div className="space-y-3">
                    {employee.peripherals.map((item, index) => (
                      <div
                        key={index}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3"
                      >
                        <div>
                          <p className="text-sm font-bold text-slate-900">
                            {item.type}
                          </p>
                          <p className="text-xs text-slate-500">
                            S.No: {item.serial}
                          </p>
                        </div>

                        <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-600">
                          Assigned
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
                    <p className="text-sm text-slate-500">
                      No peripherals assigned
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* GRATUITY */}
          {activeTab === 10 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                  Gratuity
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Gratuity is automatically calculated based on completed
                  service and the latest basic salary.
                </p>
              </div>

              {gratuityLoading ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  Loading gratuity details...
                </div>
              ) : gratuity ? (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <DetailTile
                      label="Joining Date"
                      value={formatDate(employee.joining_date)}
                    />
                    <DetailTile
                      label="Service Period"
                      value={gratuity.serviceYearsText}
                    />
                    <DetailTile
                      label="Gratuity Service Years"
                      value={`${gratuity.gratuityServiceYears} ${
                        gratuity.gratuityServiceYears === 1 ? "Year" : "Years"
                      }`}
                    />
                    <DetailTile
                      label="Monthly Basic"
                      value={`₹${Number(
                        gratuity.monthlyBasic
                      ).toLocaleString("en-IN", {
                        minimumFractionDigits: 2,
                      })}`}
                    />
                  </div>

                  <div className="rounded-xl border border-slate-200 p-5">
                    <div className="flex items-center justify-between gap-4 mb-5">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">
                          {gratuity.serviceYearsText} Gratuity
                        </h4>
                        <p className="text-xs text-slate-500 mt-1">
                          Current gratuity based on actual service period.
                        </p>
                      </div>

                      <span
                        className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase border ${
                          gratuity.gratuity5YearTaken
                            ? "bg-blue-50 text-blue-700 border-blue-200"
                            : (gratuity.gratuityServiceYears ?? 0) >= 5
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-slate-50 text-slate-500 border-slate-200"
                        }`}
                      >
                        {gratuity.gratuity5YearTaken
                          ? "Taken"
                          : (gratuity.gratuityServiceYears ?? 0) >= 5
                            ? "Available"
                            : "Not Eligible"}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <DetailTile
                        label="Current Gratuity Amount"
                        value={
                          (gratuity.gratuityServiceYears ?? 0) >= 5
                            ? `₹${Number(
                                gratuity.gratuityAmount
                              ).toLocaleString("en-IN", {
                                minimumFractionDigits: 2,
                              })}`
                            : "₹0.00"
                        }
                      />

                      <DetailTile
                        label="Calculation Service"
                        value={
                          (gratuity.gratuityServiceYears ?? 0) >= 5
                            ? `${gratuity.gratuityServiceYears} ${
                                gratuity.gratuityServiceYears === 1
                                  ? "Year"
                                  : "Years"
                              }`
                            : "Not Eligible"
                        }
                      />

                      <DetailTile
                        label="Status"
                        value={
                          gratuity.gratuity5YearTaken
                            ? "Taken"
                            : (gratuity.gratuityServiceYears ?? 0) >= 5
                              ? "Available"
                              : "Not Eligible"
                        }
                      />
                    </div>

                    {gratuity.gratuity5YearTaken && (
                      <div className="mt-4 p-3 rounded-lg bg-blue-50 border border-blue-100 text-xs text-blue-700">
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
                            })}.`
                          : ""}
                      </div>
                    )}

                    {!gratuity.gratuity5YearTaken &&
                      (gratuity.gratuityServiceYears ?? 0) >= 5 &&
                      (role === "hr" || role === "ceo") && (
                        <button
                          type="button"
                          disabled={gratuityProcessing}
                          onClick={handleTakeGratuity}
                          className="mt-5 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg"
                        >
                          {gratuityProcessing
                            ? "Processing..."
                            : "Take Gratuity"}
                        </button>
                      )}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-semibold text-slate-700">
                      Gratuity Calculation
                    </p>
                    <p className="mt-2 text-xs text-slate-500">
                      Monthly Basic × 15 × Gratuity Service Years ÷ 26
                    </p>
                    <p className="mt-2 text-xs text-slate-500">
                      Service of 6 months or more after a completed year is
                      rounded up to the next year for gratuity calculation.
                    </p>
                  </div>
                </>
              ) : (
                <div className="py-10 text-center text-sm text-slate-500">
                  Gratuity information is unavailable.
                </div>
              )}
            </div>
          )}

          {/* Employee Exit */}
          {activeTab === 11 && (
            <div className="space-y-6">

              {/* =====================================================
                  EMPLOYEE EXIT ACTIONS
              ====================================================== */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Employee Exit Actions
                    </h3>
                    <p className="mt-1 text-sm text-slate-500">
                      View resignation history or manage employee exit actions.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setShowExitMenu((previous) => !previous);
                      setExitAction(null);
                    }}
                    className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700"
                  >
                    {showExitMenu ? "Close Actions" : "Exit Actions"}
                  </button>
                </div>

                {/* =====================================================
                    ACTION SELECTION
                ====================================================== */}
                {showExitMenu && (
                  <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">

                    {/* RESIGNATION */}
                    <button
                      type="button"
                      onClick={() => {
                        setExitAction("resignation");
                        setShowExitMenu(false);
                      }}
                      className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-left transition hover:bg-blue-100"
                    >
                      <div className="mb-2 text-xl">📋</div>
                      <p className="font-bold text-blue-800">Resignation</p>
                      <p className="mt-1 text-sm text-blue-700">
                        View resignation and reversal history.
                      </p>
                    </button>

                    {/* LAY OFF */}
                    {!isExitStatus && (
                      <button
                        type="button"
                        onClick={() => {
                          setExitAction("laid_off");
                          setShowExitMenu(false);
                        }}
                        className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-left transition hover:bg-amber-100"
                      >
                        <div className="mb-2 text-xl">⚠️</div>
                        <p className="font-bold text-amber-800">Lay Off</p>
                        <p className="mt-1 text-sm text-amber-700">
                          Initiate employee layoff.
                        </p>
                      </button>
                    )}

                    {/* TERMINATION */}
                    {!isExitStatus && (
                      <button
                        type="button"
                        onClick={() => {
                          setExitAction("terminated");
                          setShowExitMenu(false);
                        }}
                        className="rounded-xl border border-red-200 bg-red-50 p-4 text-left transition hover:bg-red-100"
                      >
                        <div className="mb-2 text-xl">🚫</div>
                        <p className="font-bold text-red-800">Termination</p>
                        <p className="mt-1 text-sm text-red-700">
                          Initiate employee termination.
                        </p>
                      </button>
                    )}
                  </div>
                )}

                {/* =====================================================
                    RESIGNATION HISTORY
                    Show only after selecting Resignation.
                    No empty-state message when there are no records.
                ====================================================== */}
                {exitAction === "resignation" && (
                  <div className="mt-6">
                    {resignationRequests.length > 0 ? (
                      <div className="space-y-5">
                        {/* KEEP YOUR EXISTING resignationRequests.map(...) HERE */}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center">
                        <div className="mb-3 text-3xl">📋</div>
                        <h4 className="text-sm font-bold text-slate-800">
                          No Resignation History
                        </h4>
                        <p className="mt-1 text-sm text-slate-500">
                          No resignation requests or reversal records are available for this employee.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* =====================================================
                    LAY OFF / TERMINATION FORM
                ====================================================== */}
                {(exitAction === "laid_off" || exitAction === "terminated") && (
                  <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-5">
                    <div className="mb-5">
                      <h4 className="font-bold text-slate-900">
                        {exitAction === "laid_off"
                          ? "Lay Off Employee"
                          : "Terminate Employee"}
                      </h4>
                      <p className="mt-1 text-sm text-slate-500">
                        Enter the details below to record this employee exit.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">

                      {/* EXIT DATE */}
                      <div>
                        <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600">
                          Exit Date *
                        </label>
                        <input
                          type="date"
                          value={exitDate}
                          onChange={(event) => setExitDate(event.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                        />
                      </div>

                      {/* TEMPORARY LOGIN DAYS */}
                      <div>
                        <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600">
                          Temporary Login Access (Days)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={45}
                          value={exitLoginDays}
                          onChange={(event) => setExitLoginDays(event.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                        />
                        <p className="mt-1 text-xs text-slate-500">
                          Enter 0 to disable access or up to 45 days.
                        </p>
                      </div>

                      {/* EXIT REASON */}
                      <div className="md:col-span-2">
                        <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600">
                          Reason *
                        </label>
                        <textarea
                          rows={4}
                          value={exitReason}
                          onChange={(event) => setExitReason(event.target.value)}
                          placeholder="Enter the reason for employee exit..."
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                        />
                      </div>

                      {/* SUPPORTING DOCUMENT */}
                      <div className="md:col-span-2">
                        <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600">
                          Supporting Document *
                        </label>
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png"
                          onChange={(event) =>
                            setExitDocument(event.target.files?.[0] || null)
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold"
                        />

                        <p className="mt-1 text-xs text-slate-500">
                          Upload a PDF, JPG or PNG supporting document.
                        </p>

                        {exitDocument && (
                          <p className="mt-2 text-sm font-medium text-emerald-700">
                            Selected: {exitDocument.name}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* FORM ACTIONS */}
                    <div className="mt-5 flex flex-wrap justify-end gap-3">
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={() => {
                          setExitAction(null);
                          setExitDate("");
                          setExitReason("");
                          setExitDocument(null);
                          setExitLoginDays("0");
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        Cancel
                      </button>

                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={handleConfirmExit}
                        className={`rounded-lg px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${
                          exitAction === "laid_off"
                            ? "bg-amber-600 hover:bg-amber-700"
                            : "bg-red-600 hover:bg-red-700"
                        }`}
                      >
                        {isLoading
                          ? "Processing..."
                          : exitAction === "laid_off"
                            ? "Confirm Lay Off"
                            : "Confirm Termination"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* GRATUITY CONFIRMATION MODAL */}
      {gratuityConfirm && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/50"
            style={{
              backdropFilter: "blur(16px)",
              WebkitBackdropFilter: "blur(16px)",
            }}
          />

          <div className="relative z-10 w-[90%] max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="text-center">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100">
                <span className="text-xl font-bold text-amber-600">!</span>
              </div>

              <h3 className="text-lg font-semibold text-gray-900">
                Confirm Gratuity
              </h3>

              <p className="mt-2 text-sm text-gray-600">
                Are you sure you want to process the
                <span className="font-semibold text-gray-900">
                  {" "}current gratuity amount
                </span>
                ?
              </p>

              {gratuity && (
                <div className="mt-4 rounded-lg bg-slate-50 border border-slate-200 p-4">
                  <p className="text-xs text-slate-500">Service Period</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {gratuity.serviceYearsText}
                  </p>

                  <p className="mt-3 text-xs text-slate-500">Gratuity Amount</p>
                  <p className="mt-1 text-lg font-bold text-indigo-600">
                    ₹
                    {Number(gratuity.gratuityAmount).toLocaleString("en-IN", {
                      minimumFractionDigits: 2,
                    })}
                  </p>
                </div>
              )}

              <div className="mt-6 flex justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setGratuityConfirm(false)}
                  disabled={gratuityProcessing}
                  className="rounded-lg border border-gray-300 bg-white px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={processGratuity}
                  disabled={gratuityProcessing}
                  className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {gratuityProcessing ? "Processing..." : "Confirm"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GRATUITY RESULT MODAL */}
      {gratuityMessage && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/50"
            style={{
              backdropFilter: "blur(16px)",
              WebkitBackdropFilter: "blur(16px)",
            }}
          />

          <div className="relative z-10 w-[90%] max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl">
            <div
              className={`mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full ${
                gratuityMessage.type === "success"
                  ? "bg-green-100"
                  : "bg-red-100"
              }`}
            >
              <span
                className={`text-2xl font-bold ${
                  gratuityMessage.type === "success"
                    ? "text-green-600"
                    : "text-red-600"
                }`}
              >
                {gratuityMessage.type === "success" ? "✓" : "!"}
              </span>
            </div>

            <h3 className="text-lg font-semibold text-gray-900">
              {gratuityMessage.type === "success"
                ? "Gratuity Taken"
                : "Failed"}
            </h3>

            <p className="mt-2 text-sm text-gray-600">
              {gratuityMessage.message}
            </p>

            <button
              type="button"
              onClick={() => setGratuityMessage(null)}
              className={`mt-5 rounded-lg px-6 py-2.5 text-sm font-medium text-white ${
                gratuityMessage.type === "success"
                  ? "bg-indigo-600 hover:bg-indigo-700"
                  : "bg-red-600 hover:bg-red-700"
              }`}
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}