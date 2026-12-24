"use client";

import { Employee, EmployeeDocument, UserRole } from "@/lib/types";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase-browser";
import Image from "next/image";
import { toast } from "react-hot-toast";
import { User, MapPin, Briefcase, CreditCard, FileText, Gift, Edit, DeleteIcon, LaptopMinimal, Phone, Eye, EyeOff, Copy, File } from "lucide-react";
import Link from "next/link";
import { useEffect,useState } from "react";
import DocumentUpload from "./DocumentUpload";

interface EmployeeDetailProps {
  employee: Employee;
  documents: EmployeeDocument[];
  educationRecords: Record<string, unknown>[];
  previousEmploymentRecords: Record<string, unknown>[];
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

export default function EmployeeDetail({ employee, documents, educationRecords,previousEmploymentRecords,role }: EmployeeDetailProps) {
  const router = useRouter();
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
  const [showEarlyReleaseForm, setShowEarlyReleaseForm] = useState(false);
  const [showCompleteNoticeConfirm, setShowCompleteNoticeConfirm] = useState(false);
  const [gratuityMessage, setGratuityMessage] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [showExitMenu, setShowExitMenu] = useState(false);
  const [exitAction, setExitAction] = useState< "resigned" | "laid_off" | "terminated" | null > (null);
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

  const renderSensitiveField = (label: string,value: string | null | undefined,fieldKey: string) =>
    {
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
  {(Array.isArray(employee.technical_skills) ? employee.technical_skills : []).map((skill, index) => (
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

      const uploadFormData = new FormData();
      uploadFormData.append("employee_id", employee.id);
      uploadFormData.append(
        "purpose",
        isResignation ? "resignation" : "termination"
      );
      uploadFormData.append("file", exitDocument);

      const uploadResponse = await fetch(
        "/api/employee-exit-documents/upload",
        {
          method: "POST",
          body: uploadFormData,
        }
      );

      const uploadResult = await uploadResponse.json();

      if (!uploadResponse.ok) {
        throw new Error(
          uploadResult.error || "Exit document upload failed."
        );
      }

      const filePath = uploadResult.path;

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
          exit_date: earlyReleaseDate,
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
      const msg = error instanceof Error ? error.message : "Failed to record early release";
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
    { name: "Statutory", icon: File },
    { name: "Skills & Certification", icon: FileText },
    { name: "Bank & Identity", icon: CreditCard },
    { name: "Address & Emergency", icon: MapPin },
    { name: "Documentation", icon: FileText },
    { name: "Accessory Management", icon: LaptopMinimal },
    { name: "Gratuity", icon: Gift },
    ...(!isExitStatus ? [{ name: "Terminated", icon: DeleteIcon }] : []),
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

        <div className="flex flex-wrap items-center gap-2">
          {(role === "ceo" || role === "hr") &&
            employee.exit_document_url &&
            employee.exit_document_name && (
              <a
                href={`/api/employees/${employee.id}/exit-document`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm transition-all"
              >
                <FileText className="w-4 h-4" />
                <span>View Exit Document</span>
              </a>
            )}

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
                <Icon className={`w-4 h-4 ${isActive ? "text-indigo-600" : "text-slate-400"}`} />
                <span>{tab.name}</span>
              </button>
            );
          })}
        </div>

        <div className="p-6 sm:p-7">
          {/* Personal */}
          {activeTab === 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <DetailTile label="First Name" value={employee.first_name} />
              <DetailTile label="Last Name" value={employee.last_name} />
              <DetailTile label="Email Address" value={employee.email} />
              <DetailTile label="Phone Number" value={employee.phone} />
              <DetailTile label="Date of Birth" value={formatDate(employee.date_of_birth)} />
              <DetailTile label="Gender" value={<span className="capitalize">{employee.gender || "N/A"}</span>} />
              <DetailTile label="Blood Group" value={employee.blood_group} />
              <DetailTile label="Marital Status" value={<span className="capitalize">{employee.marital_status || "N/A"}</span>} />
            </div>
          )}

          {/*Curr Employment */}
          {activeTab === 1 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <DetailTile label="Employee ID" value={employee.employee_id} />
              <DetailTile label="Department" value={employee.department?.name} />
              <DetailTile label="Designation" value={employee.designation} />
              <DetailTile label="Employment Type" value={<span className="capitalize">{employee.employment_type?.replace("-", " ") || "N/A"}</span>} />
              <DetailTile label="Joining Date" value={formatDate(employee.joining_date)} />
              <DetailTile label="Probation End Date" value={formatDate(employee.probation_end_date)} />
              <DetailTile label="Confirmation Date" value={formatDate(employee.confirmation_date)} />
              <DetailTile label="Shift" value={ employee.shift_type === "night" ? "Night (06:30 PM – 03:30 AM)" : "General (09:00 AM – 06:00 PM)"}/>
              <DetailTile label="Experience Level" value={employee.experience_level === "fresher" ? "Fresher" : employee.experience_level === "experienced" ? "Experienced": "Not provided"}/>
              <DetailTile label="Total Experience" value={employee.experience_level === "fresher"? "0 Years, 0 Months" : employee.experience_level === "experienced" ? employee.total_experience_years == null && employee.total_experience_months == null ? "Not provided": `${employee.total_experience_years ?? 0} Years, ${employee.total_experience_months ?? 0} Months` : "Not provided"}/>
              <DetailTile label="Reporting Manager" value={employee.assigned_reporting_manager_name || "Not Assigned"} />
              <DetailTile label="Work Location" value={employee.work_location} />
            </div>
          )}

          {/* Skills & Certification */}
          {activeTab === 5 && (
            <div className="space-y-6">

              {/* Professional Certification */}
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
                    value={formatDate(employee.professional_certification_issue_date)}
                  />

                  <DetailTile
                    label="Expiry Date"
                    value={formatDate(employee.professional_certification_expiry_date)}
                  />
                </div>
              </section>

              {/* Technical Skills */}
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

              {/* Uploaded Certification Documents */}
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
                              {doc.document_name || "Professional Certification"}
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

          {/* Bank & Identity */}
          {activeTab === 6 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-3 uppercase tracking-wider text-slate-400">Financial Details</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <DetailTile label="Annual CTC" value={employee.salary ? `₹${employee.salary.toLocaleString('en-IN')}` : "N/A"} />
                  <DetailTile label="Bank Name" value={employee.bank_name} />
                  {renderSensitiveField("Bank Account Number",employee.bank_account_number,"bank_account_number")}
                  {renderSensitiveField("IFSC Code", employee.ifsc_code, "ifsc_code")}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <h3 className="text-sm font-bold text-slate-900 mb-3 uppercase tracking-wider text-slate-400">Official Identification</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {renderSensitiveField("PAN Number",employee.pan_number,"pan_number")}
                  {renderSensitiveField("Aadhaar Number",employee.aadhar_number,"aadhar_number")}
                  {renderSensitiveField("Passport Number",employee.passport_number,"passport_number")}
                  {renderSensitiveField("Driving License",employee.driving_license_number,"driving_license_number")}
                </div>
              </div>
            </div>
          )}

          {/* Address & Emergency */}
          {activeTab === 7 && (
            <div className="space-y-8">

              {/* ================= COMMUNICATION ADDRESS ================= */}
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

                  <DetailTile
                    label="City"
                    value={employee.temporary_city}
                  />

                  <DetailTile
                    label="State"
                    value={employee.temporary_state}
                  />

                  <DetailTile
                    label="Pincode"
                    value={employee.temporary_pincode}
                  />
                </div>
              </div>
              {/* ================= PERMANENT ADDRESS ================= */}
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

                  <DetailTile
                    label="City"
                    value={employee.permanent_city}
                  />

                  <DetailTile
                    label="State"
                    value={employee.permanent_state}
                  />

                  <DetailTile
                    label="Pincode"
                    value={employee.permanent_pincode}
                  />
                </div>
              </div>





              {/* ================= EMERGENCY CONTACTS ================= */}
              <div className="pt-6 border-t border-slate-100">
                <div className="flex items-center gap-2 mb-4">
                  <div className="w-8 h-8 rounded-lg bg-rose-50 flex items-center justify-center">
                    <Phone className="w-4 h-4 text-rose-600" />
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

                <div className="space-y-6">

                  {/* ================= CONTACT 1 ================= */}
                  <div className="rounded-xl border border-slate-200 p-5">
                    <h4 className="text-sm font-bold text-slate-900 mb-4">
                      Emergency Contact 1
                    </h4>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      <DetailTile
                        label="Contact Name"
                        value={employee.emergency_contact_name}
                      />

                      <DetailTile
                        label="Relationship"
                        value={employee.emergency_contact_relation}
                      />

                      <DetailTile
                        label="Contact Phone"
                        value={employee.emergency_contact_phone}
                      />
                    </div>
                  </div>


                  {/* ================= CONTACT 2 ================= */}
                  <div className="rounded-xl border border-slate-200 p-5">
                    <h4 className="text-sm font-bold text-slate-900 mb-4">
                      Emergency Contact 2
                    </h4>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      <DetailTile
                        label="Contact Name"
                        value={employee.emergency_contact_name_2}
                      />

                      <DetailTile
                        label="Relationship"
                        value={employee.emergency_contact_relation_2}
                      />

                      <DetailTile
                        label="Contact Phone"
                        value={employee.emergency_contact_phone_2}
                      />
                    </div>
                  </div>


                  {/* ================= CONTACT 3 ================= */}
                  <div className="rounded-xl border border-slate-200 p-5">
                    <h4 className="text-sm font-bold text-slate-900 mb-4">
                      Emergency Contact 3
                    </h4>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      <DetailTile
                        label="Contact Name"
                        value={employee.emergency_contact_name_3}
                      />

                      <DetailTile
                        label="Relationship"
                        value={employee.emergency_contact_relation_3}
                      />

                      <DetailTile
                        label="Contact Phone"
                        value={employee.emergency_contact_phone_3}
                      />
                    </div>
                  </div>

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
                      { label: "Specialization", value: getValue(record.specialization) },
                      { label: "Stream", value: getValue(record.stream) },
                      { label: "Institution / College", value: getValue(record.institution_name) },
                      { label: "Board", value: getValue(record.board) },
                      { label: "University", value: getValue(record.university) },
                    ].filter((field) => field.value !== "");

                    return (
                      <div
                        key={String(record.id ?? index)}
                        className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-all hover:border-blue-200 hover:shadow-md"
                      >
                        {/* Card Header */}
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

                        {/* Passing Year */}
                        {getValue(record.year_of_passing) && (
                          <div className="mb-4 rounded-lg bg-slate-50 px-3 py-2">
                            <p className="text-xs text-slate-400">Year of Passing</p>
                            <p className="mt-1 text-sm font-semibold text-slate-700">
                              {getValue(record.year_of_passing)}
                            </p>
                          </div>
                        )}

                        {/* Academic Fields */}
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

                        {/* Result */}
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

          {/* Previous Employment - Read Only */}
          {activeTab === 2 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-400">
                  Previous Employment Details
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Previous employment history submitted during onboarding. These records are read-only.
                </p>
              </div>

              {previousEmploymentRecords.length > 0 ? (
                <div className="space-y-4">
                  {previousEmploymentRecords.map((record, index) => (
                    <div
                      key={String(record.id ?? index)}
                      className="rounded-xl border border-slate-200 bg-white p-5"
                    >
                      <h4 className="mb-4 text-sm font-bold text-slate-900">
                        {String(record.company_name || `Previous Employer ${index + 1}`)}
                      </h4>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                        <DetailTile label="Designation" value={record.designation as string} />
                        <DetailTile label="Employment Start Date" value={record.employment_start_date as string} />
                        <DetailTile label="Employment End Date" value={record.employment_end_date as string} />
                        <DetailTile label="Reference Person" value={record.reference_person_name as string} />
                        <DetailTile label="Reference Designation" value={record.reference_person_designation as string} />
                        <DetailTile label="Reference Contact" value={record.reference_contact_number as string} />
                        <DetailTile label="Reference Official Email" value={record.reference_official_email as string} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
                  <p className="text-sm text-slate-500">
                    No previous employment records available.
                  </p>
                </div>
              )}
            </div>
          )}

          {activeTab === 9 && (
            <div className="space-y-6">

              {/* Main Accessory */}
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

              {/* Peripherals */}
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

          {/* {tab 2: options to selct eligabilty of pt ,tds} */}
          {activeTab === 4 && (
            <div className="space-y-6">

              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-3 uppercase tracking-wider text-slate-400">
                  Statutory Eligibility
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">

                  {/* ESI */}
                  <DetailTile
                    label="ESI / Health Care Eligible"
                    value={
                      employee.esi_healthcare_eligible
                        ? "Yes"
                        : "No"
                    }
                  />

                  {employee.esi_healthcare_eligible && (
                    <DetailTile
                      label="ESI Number"
                      value={employee.esi_number}
                    />
                  )}

                  {/* PF */}
                  <DetailTile
                    label="P.F Eligible"
                    value={
                      employee.pf_eligible
                        ? "Yes"
                        : "No"
                    }
                  />

                  {employee.pf_eligible && (
                    <DetailTile
                      label="UAN Number"
                      value={employee.uan_number}
                    />
                  )}

                  {/* PT */}
                  <DetailTile
                    label="P.T Eligible"
                    value={
                      employee.pt_eligible
                        ? "Yes"
                        : "No"
                    }
                  />

                  {employee.pt_eligible && (
                    <DetailTile
                      label="P.T Number"
                      value={employee.pt_number}
                    />
                  )}

                  {/* TDS */}
                  <DetailTile
                    label="T.D.S Eligible"
                    value={
                      employee.tds_eligible
                        ? "Yes"
                        : "No"
                    }
                  />

                </div>
              </div>

            </div>
          )}

          {/* ================= GRATUITY ================= */}
          {activeTab === 10 && (
            <div className="space-y-6">

              {/* HEADER */}
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                  Gratuity
                </h3>

                <p className="text-xs text-slate-500 mt-1">
                  Gratuity is automatically calculated based on
                  completed service and the latest basic salary.
                </p>
              </div>

              {gratuityLoading ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  Loading gratuity details...
                </div>
              ) : gratuity ? (
                <>
                  {/* =====================================================
                      SERVICE INFORMATION
                  ===================================================== */}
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
                        gratuity.gratuityServiceYears === 1
                          ? "Year"
                          : "Years"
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

                  {/* =====================================================
                      CURRENT GRATUITY
                  ===================================================== */}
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

                      {/* CURRENT AMOUNT */}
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

                      {/* SERVICE YEARS */}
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

                      {/* STATUS */}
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

                    {/* ===================================================
                        TAKEN INFORMATION
                    =================================================== */}
                    {gratuity.gratuity5YearTaken && (
                      <div className="mt-4 p-3 rounded-lg bg-blue-50 border border-blue-100 text-xs text-blue-700">
                        Gratuity already taken on{" "}
                        {gratuity.gratuity5YearTakenDate
                          ? formatDate(
                              gratuity.gratuity5YearTakenDate
                            )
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

                    {/* ===================================================
                        TAKE GRATUITY
                    =================================================== */}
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

                  {/* =====================================================
                      FORMULA
                  ===================================================== */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">

                    <p className="text-xs font-semibold text-slate-700">
                      Gratuity Calculation
                    </p>

                    <p className="mt-2 text-xs text-slate-500">
                      Monthly Basic × 15 × Gratuity Service Years ÷ 26
                    </p>

                    <p className="mt-2 text-xs text-slate-500">
                      Service of 6 months or more after a completed year
                      is rounded up to the next year for gratuity
                      calculation.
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

          {/* Delete */}
          {!isExitStatus && activeTab === 11 && (
            <div className="space-y-6">
              {isOnNotice && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 space-y-4">
                  <div>
                    <h3 className="text-lg font-bold text-amber-900">
                      Notice Period
                    </h3>
                    <p className="text-sm text-amber-800 mt-1">
                      This employee is currently serving their notice period.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <DetailTile
                      label="Resignation Date"
                      value={formatDate(noticeEmployee.resignation_date)}
                    />
                    <DetailTile
                      label="Notice Duration"
                      value={
                        noticeEmployee.notice_period_days
                          ? `${noticeEmployee.notice_period_days} days`
                          : "N/A"
                      }
                    />
                    <DetailTile
                      label="Planned Last Working Day"
                      value={
                        plannedLastWorkingDate
                          ? formatDate(plannedLastWorkingDate)
                          : "N/A"
                      }
                    />
                  </div>

                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => setShowEarlyReleaseForm((value) => !value)}
                      className="rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      Early Release
                    </button>

                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => setShowCompleteNoticeConfirm(true)}
                      className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      Complete Notice
                    </button>
                  </div>

                  {showEarlyReleaseForm && (
                    <div className="rounded-lg border border-amber-200 bg-white p-4 space-y-4">
                      <h4 className="font-bold text-slate-900">
                        Record Early Release
                      </h4>

                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">
                          Actual Release Date *
                        </label>
                        <input
                          type="date"
                          value={earlyReleaseDate}
                          onChange={(e) => setEarlyReleaseDate(e.target.value)}
                          max={noticeEmployee.planned_last_working_date || undefined}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">
                          Reason for Early Release *
                        </label>
                        <textarea
                          value={earlyReleaseReason}
                          onChange={(e) => setEarlyReleaseReason(e.target.value)}
                          rows={3}
                          placeholder="Enter the reason for early release"
                          className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">
                          Login Access After Exit (0–45 days) *
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={45}
                          value={exitLoginDays}
                          onChange={(e) => setExitLoginDays(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                      </div>

                      <div className="flex justify-end gap-3">
                        <button
                          type="button"
                          disabled={isLoading}
                          onClick={() => setShowEarlyReleaseForm(false)}
                          className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isLoading}
                          onClick={handleEarlyRelease}
                          className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          {isLoading ? "Processing..." : "Confirm Early Release"}
                        </button>
                      </div>
                    </div>
                  )}

                  {showCompleteNoticeConfirm && (
                    <div className="rounded-lg border border-emerald-200 bg-white p-4 space-y-4">
                      <h4 className="font-bold text-slate-900">
                        Complete Notice Period
                      </h4>

                      <p className="text-sm text-slate-600">
                        The employee&apos;s final exit date will be{" "}
                        <strong>{formatDate(plannedLastWorkingDate)}</strong>.
                      </p>

                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">
                          Login Access After Exit (0–45 days) *
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={45}
                          value={exitLoginDays}
                          onChange={(e) => setExitLoginDays(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                      </div>

                      <div className="flex justify-end gap-3">
                        <button
                          type="button"
                          disabled={isLoading}
                          onClick={() => setShowCompleteNoticeConfirm(false)}
                          className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isLoading}
                          onClick={handleCompleteNotice}
                          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          {isLoading ? "Processing..." : "Confirm Completion"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-3 uppercase tracking-wider text-center text-slate-400"> Employee Exit </h3>
                {!isOnNotice && (
                  <div className="flex justify-center gap-3 mt-4">
                    <button
                      type="button"
                      onClick={() => setShowExitMenu(true)}
                      className="px-6 py-2.5 rounded-lg bg-[#4F46E5] text-white font-medium hover:bg-[#4338CA] disabled:opacity-50"
                    >
                      Employee Exit
                    </button>
                  </div>
                )}
              </div>

              {showExitMenu && (
                <div className="border rounded-xl p-4 bg-white shadow-sm space-y-3">
                  <h4 className="font-semibold text-slate-900 text-center">
                    Select Exit Action
                  </h4>

                  <div className="flex justify-center gap-3 mt-4">
                    {/* <button
                      type="button"
                      onClick={() => {
                        setExitAction("resigned");
                        setShowExitMenu(false);
                      }}
                      className="px-4 py-2 rounded-lg border border-slate-300"
                    >
                      Resign
                    </button> */}

                    <button
                      type="button"
                      onClick={() => {
                        setExitAction("laid_off");
                        setShowExitMenu(false);
                      }}
                      className="px-4 py-2 rounded-lg border border-slate-300"
                    >
                      Lay Off
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                       setExitAction("terminated");
                       setShowExitMenu(false);
                      }}
                      className="px-6 py-2.5 rounded-lg bg-[#4F46E5] text-white font-medium hover:bg-[#4338CA] disabled:opacity-50"
                    >
                      Terminate
                    </button>
                  </div>
                </div>
              )}

              {exitAction === "resigned" && (
                <>
                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                      Resignation Date *
                    </label>
                    <input
                      type="date"
                      value={resignationDate}
                      onChange={(e) => setResignationDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                      Notice Period *
                    </label>
                    <select
                      value={noticePeriodDays}
                      onChange={(e) => setNoticePeriodDays(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    >
                      <option value="30">30 days</option>
                      <option value="60">60 days</option>
                      <option value="90">90 days</option>
                      <option value="custom">Custom</option>
                    </select>

                    {noticePeriodDays === "custom" && (
                      <input
                        type="number"
                        min={1}
                        max={365}
                        placeholder="Enter custom notice period in days"
                        value={customNoticeDays}
                        onChange={(e) => setCustomNoticeDays(e.target.value)}
                        className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2"
                      />
                    )}
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                      Planned Last Working Day
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={
                        plannedLastWorkingDate
                          ? formatDate(plannedLastWorkingDate)
                          : ""
                      }
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                    />
                  </div>
                </>
              )}

                        {(exitAction === "laid_off" || exitAction === "terminated") && (
            <div className="mt-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div>
                <h4 className="text-lg font-bold text-slate-900">
                  {exitAction === "laid_off" ? "Lay Off Employee" : "Terminate Employee"}
                </h4>
                <p className="mt-1 text-sm text-slate-500">
                  Enter the exit details and upload the supporting document.
                </p>
              </div>

              {/* Exit Date */}
              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">
                  {exitAction === "laid_off" ? "Lay Off Date *" : "Termination Date *"}
                </label>
                <input
                  type="date"
                  value={exitDate}
                  onChange={(e) => setExitDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  required
                />
              </div>

              {/* Reason */}
              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">
                  Reason *
                </label>
                <textarea
                  value={exitReason}
                  onChange={(e) => setExitReason(e.target.value)}
                  placeholder="Enter the reason for employee exit"
                  rows={3}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  required
                />
              </div>

              {/* Supporting Document */}
              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">
                  Supporting Document *
                </label>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                  onChange={(e) => setExitDocument(e.target.files?.[0] || null)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  required
                />
                {exitDocument && (
                  <p className="mt-2 text-sm text-emerald-700">
                    Selected: {exitDocument.name}
                  </p>
                )}
              </div>

              {/* Temporary Login */}
              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">
                  Login Access After Exit (0–45 days) *
                </label>
                <input
                  type="number"
                  min={0}
                  max={45}
                  value={exitLoginDays}
                  onChange={(e) => setExitLoginDays(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  required
                />
                <p className="mt-1 text-xs text-slate-500">
                  The employee&aposs temporary login access will expire according to this
                  period after the exit date.
                </p>
              </div>

              {/* Actions */}
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    setExitAction(null);
                    setExitReason("");
                    setExitDate("");
                    setExitDocument(null);
                  }}
                  className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  disabled={isLoading}
                  onClick={handleConfirmExit}
                  className={`rounded-lg px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50 ${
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
          )}
        </div>
      </div>
      {/* =========================================================
          GRATUITY CONFIRMATION MODAL
      ========================================================= */}
      {gratuityConfirm && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center">

          {/* FULL SCREEN BACKDROP */}
          <div
            className="absolute inset-0 bg-black/50"
            style={{
              backdropFilter: "blur(16px)",
              WebkitBackdropFilter: "blur(16px)",
            }}
          />

          {/* CONFIRMATION BOX */}
          <div className="relative z-10 w-[90%] max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="text-center">

              {/* ICON */}
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100">
                <span className="text-xl font-bold text-amber-600">
                  !
                </span>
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
                  <p className="text-xs text-slate-500">
                    Service Period
                  </p>

                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {gratuity.serviceYearsText}
                  </p>

                  <p className="mt-3 text-xs text-slate-500">
                    Gratuity Amount
                  </p>

                  <p className="mt-1 text-lg font-bold text-indigo-600">
                    ₹{Number(
                      gratuity.gratuityAmount
                    ).toLocaleString("en-IN", {
                      minimumFractionDigits: 2,
                    })}
                  </p>
                </div>
              )}

              <div className="mt-6 flex justify-center gap-3">

                {/* CANCEL */}
                <button
                  type="button"
                  onClick={() => setGratuityConfirm(false)}
                  disabled={gratuityProcessing}
                  className="rounded-lg border border-gray-300 bg-white px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Cancel
                </button>

                {/* CONFIRM */}
                <button
                  type="button"
                  onClick={processGratuity}
                  disabled={gratuityProcessing}
                  className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {gratuityProcessing
                    ? "Processing..."
                    : "Confirm"}
                </button>

              </div>
            </div>
          </div>
        </div>
      )}
      {/* =========================================================
          GRATUITY RESULT MODAL
      ========================================================= */}
      {gratuityMessage && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center">

          {/* FULL SCREEN BACKDROP */}
          <div
            className="absolute inset-0 bg-black/50"
            style={{
              backdropFilter: "blur(16px)",
              WebkitBackdropFilter: "blur(16px)",
            }}
          />

          {/* RESULT BOX */}
          <div className="relative z-10 w-[90%] max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl">

            {/* ICON */}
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
                {gratuityMessage.type === "success"
                  ? "✓"
                  : "!"}
              </span>
            </div>

            {/* TITLE */}
            <h3 className="text-lg font-semibold text-gray-900">
              {gratuityMessage.type === "success"
                ? "Gratuity Taken"
                : "Failed"}
            </h3>

            {/* MESSAGE */}
            <p className="mt-2 text-sm text-gray-600">
              {gratuityMessage.message}
            </p>

            {/* OK */}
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