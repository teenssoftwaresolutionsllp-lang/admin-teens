"use client";

import { useState , useEffect, useRef} from "react";
import { toast } from "react-hot-toast"
import { useAppRouter } from "@/components/NavigationLoadingProvider";
import { Department, Employee, UserRole, EmployeeDocument, Project, } from "@/lib/types";
import { User, Briefcase, Loader2, KeyRound, File, CreditCard, FileText, MapPin, Copy, LaptopMinimal } from "lucide-react";
import companiesData from "@/data/companies.json";
import jobTitlesData from "@/data/employee_job_titles.json";
import DocumentUpload from "./DocumentUpload";
import countryPhoneCodesData from "@/data/phone-code.json";


const companies = companiesData.companies;
const jobTitlesList: string[] = Array.from(
  new Set(
    (
      (jobTitlesData as { departments?: Array<{ titles?: string[] }> })
        ?.departments || []
    ).flatMap((dept) => dept.titles || [])
  )
).sort((a, b) => a.localeCompare(b));
const PHONE_COUNTRY_CODES = countryPhoneCodesData.countries;

interface EmployeeFormProps {
  employee: Employee;
  employeeEducation?: {
    source_qualification_key: string;
    qualification_type: string | null;
    institution_name: string | null;
    board: string | null;
    university: string | null;
    year_of_passing: string | null;
    result_type: string | null;
    result_value: string | null;
  }[];
  departments: Department[];
  projects: Project[];
  role: UserRole;
}


export default function EmployeeForm({ employee, employeeEducation = [], departments, projects, role }: EmployeeFormProps) {
  const router = useAppRouter();
  const [activeTab, setActiveTab] = useState(0);
  const [isEmailEditing, setIsEmailEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isReportingManager, setIsReportingManager] = useState(
    employee?.is_reporting_manager === true
  );
  const [isManagerPermissionLoading, setIsManagerPermissionLoading] =
    useState(false);
  const [esiEligible, setEsiEligible] = useState(false);
  const [esiNumber, setEsiNumber] = useState("");
  const [pfEligible, setPfEligible] = useState(false);
  const [ptEligible, setPtEligible] = useState(false);
  const [ptNumber, setPtNumber] = useState("");
  const [accessoryType, setAccessoryType] = useState( employee?.accessory_type || "");
  const [accessorySerial,setAccessorySerial] = useState(employee?.accessory_serial || "");
  const [peripheralType,setPeripheralType] = useState("");
  const [peripheralSerial,setPeripheralSerial] = useState("");
  const [peripherals,setPeripherals] = useState<{ type: string; serial: string }[]>(employee?.peripherals || []);
  const [tdsEligible, setTdsEligible] = useState(false);
  const [documents, setDocuments] = useState<EmployeeDocument[]>([]);
  const [error, setError] = useState<string []>([]);
  const [skillInput, setSkillInput] = useState("");
  const handleAddSkill = () => {
    const skill = skillInput.trim();

    if (!skill) return;

    const currentSkills = Array.isArray(formData.technical_skills)
      ? formData.technical_skills
      : [];

    const alreadyExists = currentSkills.some(
      (item: string) => item.toLowerCase() === skill.toLowerCase()
    );

    if (alreadyExists) {
      toast.error("Skill already added");
      return;
    }

    setFormData((prev) => ({
      ...prev,
      technical_skills: [
        ...(Array.isArray(prev.technical_skills)
          ? prev.technical_skills
          : []),
        skill,
      ],
    }));

    setSkillInput("");
  };
  const [companySearch, setCompanySearch] = useState(
    employee?.company_name || ""
  );

  const [showCompanyDropdown, setShowCompanyDropdown] = useState(false);

  const companyRef = useRef<HTMLDivElement>(null);

  const filteredCompanies = companies.filter((company) =>
    company.company_name
      .toLowerCase()
      .startsWith(companySearch.toLowerCase())
  );
  
  // Basic form state
const [formData, setFormData] = useState<
  Partial<Employee> & {
    educational_details?: Record<string, string>;
  }
>({
    // Personal Information
    first_name: employee?.first_name || "",
    last_name: employee?.last_name || "",
    email: employee?.email || "",
    phone: employee?.phone || "",
    phone_country_code: employee?.phone_country_code || "+91",
    date_of_birth: employee?.date_of_birth?.split("T")[0] || "",
    gender: employee?.gender || null,
    blood_group: employee?.blood_group || "",
    marital_status: employee?.marital_status || null,
    mother_name: employee?.mother_name || "",
    father_name: employee?.father_name || "",
    nominee_name: employee?.nominee_name || "",


    // Employment Information
    employee_id: employee?.employee_id || "",
    department_id: employee?.department_id || "",
    project_id: employee?.project_id || "",
    shift_type: employee?.shift_type || "general",
    designation: employee?.designation || "",
    employment_type: employee?.employment_type || null,
    experience_level: employee?.experience_level ?? null,
    total_experience_years: employee?.total_experience_years ?? null,
    total_experience_months: employee?.total_experience_months ?? null,
    joining_date: employee?.joining_date?.split("T")[0] || "",
    probation_duration: employee?.probation_duration || 6,
    appointment_date :employee?.appointment_date?.split("T")[0] || "",
    probation_end_date: employee?.probation_end_date?.split("T")[0] || "",
    confirmation_date: employee?.confirmation_date?.split("T")[0] || "",
    reporting_manager: employee?.reporting_manager || "",
    work_location: employee?.work_location || "",

    // Client / Project Information
    client_type: employee?.client_type || "",
    company_name: employee?.company_name || "",

    // Salary Information
    salary: employee?.salary || undefined,

    // Bank & Identity Information
    bank_account_holder_name: employee?.bank_account_holder_name || "",
    bank_name: employee?.bank_name || "",
    bank_account_number: employee?.bank_account_number || "",
    ifsc_code: employee?.ifsc_code || "",
    pan_number: employee?.pan_number || "",
    aadhar_number: employee?.aadhar_number || "",
    passport_number : employee?.passport_number||"",
    driving_license_number: employee?.driving_license_number || "",

    // Address Information
    permanent_address: employee?.permanent_address || "",
    permanent_city: employee?.permanent_city || "",
    permanent_state: employee?.permanent_state || "",
    permanent_pincode: employee?.permanent_pincode || "",

    temporary_address: employee?.temporary_address || "",
    temporary_city: employee?.temporary_city || "",
    temporary_state: employee?.temporary_state || "",
    temporary_pincode: employee?.temporary_pincode || "",

    // Emergency Contact 1
    emergency_contact_name: employee?.emergency_contact_name || "",
    emergency_contact_relation: employee?.emergency_contact_relation || "",
    emergency_contact_phone: employee?.emergency_contact_phone || "",

    // Emergency Contact 2
    emergency_contact_name_2: employee?.emergency_contact_name_2 || "",
    emergency_contact_relation_2: employee?.emergency_contact_relation_2 || "",
    emergency_contact_phone_2: employee?.emergency_contact_phone_2 || "",

    // Emergency Contact 3
    emergency_contact_name_3: employee?.emergency_contact_name_3 || "",
    emergency_contact_relation_3: employee?.emergency_contact_relation_3 || "",
    emergency_contact_phone_3: employee?.emergency_contact_phone_3 || "",

    // Skills & Certification
professional_certification_name:
  employee?.professional_certification_name || "",
professional_certification_organization:
  employee?.professional_certification_organization || "",
professional_certification_credential_id:
  employee?.professional_certification_credential_id || "",
professional_certification_issue_date:
  employee?.professional_certification_issue_date?.split("T")[0] || "",
professional_certification_expiry_date:
  employee?.professional_certification_expiry_date?.split("T")[0] || "",
technical_skills: employee?.technical_skills || [],


    // Accessories 
    accessory_type: employee?.accessory_type || "",
    accessory_serial: employee?.accessory_serial || "",
    peripherals: employee?.peripherals || [],

    // Statutory Information
    esi_number: employee?.esi_number || "",
    uan_number: employee?.uan_number || "",

    // Education Information
educational_details: {
  education_10th_institution: "",
  education_10th_board: "",
  education_10th_year: "",
  education_10th_result_type: "",
  education_10th_result: "",

  education_12th_institution: "",
  education_12th_board: "",
  education_12th_year: "",
  education_12th_result_type: "",
  education_12th_result: "",

  education_graduation_institution: "",
  education_graduation_board: "",
  education_graduation_year: "",
  education_graduation_result_type: "",
  education_graduation_result: "",

  education_post_graduation_institution: "",
  education_post_graduation_board: "",
  education_post_graduation_year: "",
  education_post_graduation_result_type: "",
  education_post_graduation_result: "",

  education_diploma_institution: "",
  education_diploma_board: "",
  education_diploma_year: "",
  education_diploma_result_type: "",
  education_diploma_result: "",
},

    // Profile / Status
    status: employee?.status || "active",

  } as Partial<Employee>);


  useEffect(() => {
    if (!employee) return;

    // =========================
    // STATUTORY
    // =========================
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEsiEligible(employee.esi_healthcare_eligible ?? false);
    setEsiNumber(employee.esi_number ?? "");

    setPfEligible(employee.pf_eligible ?? false);

    setPtEligible(employee.pt_eligible ?? false);
    setPtNumber(employee.pt_number ?? "");

    setTdsEligible(employee.tds_eligible ?? false);

    // =========================
    // ACCESSORIES
    // =========================
    setAccessoryType(employee.accessory_type ?? "");
    setAccessorySerial(employee.accessory_serial ?? "");
    setPeripherals(employee.peripherals ?? []);

    // Documents
    setDocuments(employee.documents ?? []);

    // =========================
    // CLIENT
    // =========================
    setCompanySearch(employee.company_name ?? "");

    // =========================
    // FORM DATA
    // =========================

    if (employee) {
      // Map education records from the employee_education table
      const educationDetails: Record<string, string> = {
        education_10th_institution: "",
        education_10th_board: "",
        education_10th_year: "",
        education_10th_result_type: "",
        education_10th_result: "",
        education_12th_institution: "",
        education_12th_board: "",
        education_12th_year: "",
        education_12th_result_type: "",
        education_12th_result: "",
        education_graduation_institution: "",
        education_graduation_board: "",
        education_graduation_year: "",
        education_graduation_result_type: "",
        education_graduation_result: "",
        education_post_graduation_institution: "",
        education_post_graduation_board: "",
        education_post_graduation_year: "",
        education_post_graduation_result_type: "",
        education_post_graduation_result: "",
        education_diploma_institution: "",
        education_diploma_board: "",
        education_diploma_year: "",
        education_diploma_result_type: "",
        education_diploma_result: "",
      };

      Object.assign(
        educationDetails,
        (employee as Employee & {
          educational_details?: Record<string, string>;
        }).educational_details || {}
      );

      const qualificationMap: Record<string, string> = {
        tenth: "10th",
        twelfth: "12th",
        graduation: "graduation",
        post_graduation: "post_graduation",
        diploma: "diploma",
      };

      employeeEducation.forEach((record) => {
        const qualification =
          qualificationMap[record.source_qualification_key?.toLowerCase()];
        if (!qualification) return;

        educationDetails[`education_${qualification}_institution`] =
          record.institution_name ?? "";
        educationDetails[`education_${qualification}_board`] =
          record.university || record.board || "";
        educationDetails[`education_${qualification}_year`] =
          record.year_of_passing ?? "";
        educationDetails[`education_${qualification}_result_type`] =
          record.result_type ?? "";
        educationDetails[`education_${qualification}_result`] =
          record.result_value ?? "";
      });

      setFormData({
        first_name: employee.first_name ?? "",
        last_name: employee.last_name ?? "",
        email: employee.email ?? "",
        phone: employee.phone ?? "",
        phone_country_code: employee.phone_country_code ?? "+91",
        date_of_birth: employee.date_of_birth ? employee.date_of_birth.split("T")[0] : "",
        gender: employee.gender ?? null,
        blood_group: employee.blood_group ?? "",
        marital_status: employee.marital_status ?? null,
        mother_name: employee.mother_name ?? "",
        father_name: employee.father_name ?? "",
        nominee_name: employee.nominee_name ?? "",
        employee_id: employee.employee_id ?? "",
        department_id: employee.department_id ?? "",
        project_id: employee.project_id ?? "",
        designation: employee.designation ?? "",
        employment_type: employee.employment_type ?? null,
        experience_level: employee.experience_level ?? null,
        total_experience_years: employee.total_experience_years ?? null,
        total_experience_months: employee.total_experience_months ?? null,
        joining_date: employee.joining_date ? employee.joining_date.split("T")[0] : "",
        probation_duration: employee.probation_duration ?? 6,
        appointment_date: employee.appointment_date ? employee.appointment_date.split("T")[0] : "",
        probation_end_date: employee.probation_end_date ? employee.probation_end_date.split("T")[0] : "",
        confirmation_date: employee.confirmation_date ? employee.confirmation_date.split("T")[0] : "",
        reporting_manager: employee.reporting_manager ?? "",
        work_location: employee.work_location ?? "",
        client_type: employee.client_type ?? "",
        company_name: employee.company_name ?? "",
        salary: employee.salary ?? undefined,
        bank_name: employee.bank_name ?? "",
        bank_account_holder_name: employee.bank_account_holder_name ?? "",
        bank_account_number: employee.bank_account_number ?? "",
        ifsc_code: employee.ifsc_code ?? "",
        pan_number: employee.pan_number ?? "",
        aadhar_number: employee.aadhar_number ?? "",
        passport_number: employee.passport_number ?? "",
        driving_license_number: employee.driving_license_number ?? "",
        permanent_address: employee.permanent_address ?? "",
        permanent_city: employee.permanent_city ?? "",
        permanent_state: employee.permanent_state ?? "",
        permanent_pincode: employee.permanent_pincode ?? "",
        temporary_address: employee.temporary_address ?? "",
        temporary_city: employee.temporary_city ?? "",
        temporary_state: employee.temporary_state ?? "",
        temporary_pincode: employee.temporary_pincode ?? "",
        emergency_contact_name: employee.emergency_contact_name ?? "",
        emergency_contact_relation: employee.emergency_contact_relation ?? "",
        emergency_contact_phone: employee.emergency_contact_phone ?? "",
        emergency_contact_name_2: employee.emergency_contact_name_2 ?? "",
        emergency_contact_relation_2: employee.emergency_contact_relation_2 ?? "",
        emergency_contact_phone_2: employee.emergency_contact_phone_2 ?? "",
        emergency_contact_name_3: employee.emergency_contact_name_3 ?? "",
        emergency_contact_relation_3: employee.emergency_contact_relation_3 ?? "",
        emergency_contact_phone_3: employee.emergency_contact_phone_3 ?? "",
        professional_certification_name: employee.professional_certification_name ?? "",
        professional_certification_organization: employee.professional_certification_organization ?? "",
        professional_certification_credential_id: employee.professional_certification_credential_id ?? "",
        professional_certification_issue_date: employee.professional_certification_issue_date
          ? employee.professional_certification_issue_date.split("T")[0]
          : "",
        professional_certification_expiry_date: employee.professional_certification_expiry_date
          ? employee.professional_certification_expiry_date.split("T")[0]
          : "",
        technical_skills: employee.technical_skills ?? [],
        accessory_type: employee.accessory_type ?? "",
        accessory_serial: employee.accessory_serial ?? "",
        peripherals: employee.peripherals ?? [],
        esi_number: employee.esi_number ?? "",
        uan_number: employee.uan_number ?? "",
        educational_details: educationDetails,
        status: employee.status ?? "active",
      } as Partial<Employee>);
    }
    }, [employee, employeeEducation]);
  
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value === "" ? null : value }));
  };


  const genrateEmail = (firstName: string, lastName: string)=>{
    const first = firstName.trim().toLowerCase().replace(/\s+/g, "");
    const last = lastName.trim().toLowerCase().replace(/\s+/g, "").slice(0,1);

    if(!first || !last){
      return("")
    }
    return `${first}.${last}@teenss.com`;
  }

  const calculatephrobDate = (joiningDate: string,duration :number)=>{
     if (!joiningDate || !duration) return "";
     const date = new Date(joiningDate);
     date.setMonth(date.getMonth() + duration);

     return date.toISOString().split("T")[0];
  }

const handleManagerPermission = async () => {
  if (!employee?.id) return;

  const nextValue = !isReportingManager;

  const confirmed = window.confirm(
    nextValue
      ? "Provision this employee as a Reporting Manager?"
      : "Revoke Reporting Manager access?"
  );

  if (!confirmed) return;

  setIsManagerPermissionLoading(true);

  try {
    const response = await fetch("/api/reporting-managers/permission", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        employeeId: employee.id,
        isReportingManager: nextValue,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Failed to update manager permission");
    }

    setIsReportingManager(nextValue);
    toast.success(data.message || "Manager permission updated successfully");
    router.refresh();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update manager permission";
    toast.error(message);
  } finally {
    setIsManagerPermissionLoading(false);
  }
};

const handleSubmit = async (e: React.FormEvent) => {
  e.preventDefault();
  setError([]);
  const phone = (formData.phone || "").trim();

  if (!/^\d{10}$/.test(phone)) {
    toast.error("Phone number must contain exactly 10 digits");
    return;
  }

  // ---------------------------------------------------------
  // SAVE
  // ---------------------------------------------------------
  setIsLoading(true);

  try {
    if (!employee?.id) {
      throw new Error("Employee record not found");
    }

    const url = `/api/employees/${employee.id}`;
    const method = "PUT";
    const employeeData = formData;

    const payload: Record<string, unknown> = {
      ...employeeData,

      // Client
      client_type: formData.client_type || null,
      company_name: formData.company_name || null,

      // Statutory
      esi_healthcare_eligible: esiEligible,
      esi_number: esiEligible ? esiNumber : null,

      pf_eligible: pfEligible,
      uan_number: pfEligible ? formData.uan_number : null,

      pt_eligible: ptEligible,
      pt_number: ptEligible ? ptNumber : null,

      tds_eligible: tdsEligible,

      //accessory
      accessory_type: accessoryType || null,
      accessory_serial: accessorySerial || null,
      peripherals: peripherals || [],
          
    };


    console.log("Saving employee:", payload);

    const res = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json();

    console.log("Employee API response:", {
      status: res.status,
      ok: res.ok,
      data,
    });

    if (!res.ok) {
      throw new Error(
        data.error || "Failed to save employee"
      );
    }

    toast.success("Employee profile updated successfully");

    const employeeId = employee.id;
    
    if (!employeeId) {
      throw new Error("Employee ID not found after saving");
    }



    router.push(
      `/dashboard/employees/${employeeId}`
    );

    router.refresh();
  } catch (err: unknown) {
    console.error("Employee save error:", err);

    const message =
      err instanceof Error ? err.message : "Failed to save employee";

    setError([message]);
    toast.error(message);
  } finally {
    setIsLoading(false);
  }
};

  const tabs = [
    { name: "Personal", icon: User },
    { name: "Current Employment", icon: Briefcase },
    { name: "Statutory", icon: File },
    { name: "Education", icon: FileText },
    { name: "Skills & Certification", icon: KeyRound },
    { name: "Bank & Identity", icon: CreditCard },
    { name: "Address", icon: MapPin },
    { name: "Documentation", icon: FileText },
    { name: "Accessory Management", icon: LaptopMinimal },
  ];
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200/90 overflow-hidden">
      {/* Tabs Bar */}
      <div className="flex border-b border-slate-100 bg-slate-50/50 px-3 pt-2 overflow-x-auto gap-2">
        {tabs.map((tab, idx) => {
          const Icon = tab.icon;
          const isActive = activeTab === idx;
          return (
            <button
              key={tab.name}
              type="button"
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

      <form onSubmit={handleSubmit} className="p-6 sm:p-7">
        {error.length > 0 && (
          <div className="mb-5 p-4 bg-rose-50 border border-rose-300 text-rose-700 rounded-xl">
            <div className="flex items-start gap-3">
              <div className="flex-shrink-0 w-5 h-5 rounded-full bg-rose-500 text-white flex items-center justify-center text-xs font-bold mt-0.5">
                ×
              </div>

              <div>
                <p className="text-sm font-semibold mb-2">
                  Please fill the following required fields:
                </p>

                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs font-semibold">
                  {error.map((field, index) => (
                    <span key={`${field}-${index}`}>
                      • {field}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 0: Personal */}
        <div className={activeTab === 0 ? "block" : "hidden"}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

            {/* Given Name */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Given Name *
              </label>
              <input
                required
                type="text"
                name="first_name"
                value={formData.first_name || ""}
                onChange={(e) => {
                  const firstName = e.target.value;

                  setFormData((prev) => ({
                    ...prev,
                    first_name: firstName,
                  }));

                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* Surname */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Surname *
              </label>
              <input
                required
                type="text"
                name="last_name"
                value={formData.last_name || ""}
                onChange={(e) => {
                  const lastName = e.target.value;

                  setFormData((prev) => ({
                    ...prev,
                    last_name: lastName,
                  }));


                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* Email */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Email *
                </label>

                {isEmailEditing ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIsEmailEditing(false);

                      setFormData((prev) => ({
                        ...prev,
                        email: genrateEmail(
                          prev.first_name || "",
                          prev.last_name || ""
                        ),
                      }));
                    }}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                  >
                    Use Generated Email
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsEmailEditing(true)}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                  >
                    Edit Email
                  </button>
                )}
              </div>

              <input
                required
                type="email"
                name="email"
                value={formData.email || ""}
                readOnly={!isEmailEditing}
                onChange={(e) => {
                  setFormData((prev) => ({
                    ...prev,
                    email: e.target.value,
                  }));
                }}
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-semibold outline-none transition-all ${
                  isEmailEditing
                    ? "border-slate-200 bg-white text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                    : "border-slate-200 bg-slate-100 text-slate-600 cursor-not-allowed"
                }`}
              />

            </div>

            {/* Phone Number */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Phone Number
              </label>

              <div className="flex gap-2">
                <select
                  value={formData.phone_country_code || "+91"}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      phone_country_code: e.target.value,
                    }))
                  }
                  className="w-36 rounded-xl border border-slate-200 bg-white px-2 py-2.5 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
                >
                  {PHONE_COUNTRY_CODES.map((country) => (
                    <option
                      key={`${country.iso2}-${country.callingCode}`}
                      value={country.callingCode}
                    >
                      {country.flag} {country.callingCode} ({country.iso2})
                    </option>
                  ))}
                </select>

                <input
                  type="tel"
                  name="phone"
                  value={formData.phone || ""}
                  onChange={(e) => {
                    const value = e.target.value.replace(/\D/g, "").slice(0, 10);

                    setFormData((prev) => ({
                      ...prev,
                      phone: value,
                    }));
                  }}
                  inputMode="numeric"
                  maxLength={10}
                  pattern="[0-9]{10}"
                  required
                  placeholder="10-digit number"
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
                />
              </div>
            </div>

            {/* Date of Birth */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Date of Birth
              </label>
              <input
                type="date"
                name="date_of_birth"
                value={formData.date_of_birth || ""}
                onChange={handleChange}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* Calculated Age */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Age
              </label>
              <input
                type="text"
                readOnly
                value={
                  formData.date_of_birth
                    ? (() => {
                        const dob = new Date(
                          `${formData.date_of_birth}T00:00:00`
                        );
                        const today = new Date();

                        let age = today.getFullYear() - dob.getFullYear();

                        const birthdayPending =
                          today.getMonth() < dob.getMonth() ||
                          (today.getMonth() === dob.getMonth() &&
                            today.getDate() < dob.getDate());

                        if (birthdayPending) age--;

                        return age >= 0 ? `${age} years` : "";
                      })()
                    : ""
                }
                placeholder="Calculated from date of birth"
                className="w-full rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-sm font-semibold text-slate-600 outline-none cursor-not-allowed"
              />
            </div>

            {/* Gender */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Gender
              </label>
              <select
                name="gender"
                value={formData.gender || ""}
                onChange={handleChange}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              >
                <option value="">Select Gender</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </div>

            {/* Blood Group */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Blood Group
              </label>
              <select
                name="blood_group"
                value={formData.blood_group || ""}
                onChange={handleChange}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              >
                <option value="">Select Blood Group</option>
                <option value="A+">A+</option>
                <option value="A-">A-</option>
                <option value="B+">B+</option>
                <option value="B-">B-</option>
                <option value="AB+">AB+</option>
                <option value="AB-">AB-</option>
                <option value="O+">O+</option>
                <option value="O-">O-</option>
              </select>
            </div>

            {/* Marital Status */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Marital Status
              </label>
              <select
                name="marital_status"
                value={formData.marital_status || ""}
                onChange={handleChange}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              >
                <option value="">Select Marital Status</option>
                <option value="single">Single</option>
                <option value="married">Married</option>
                <option value="divorced">Divorced</option>
                <option value="widowed">Widowed</option>
              </select>
            </div>

            {/* Mother's Name */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Mother&apos;s Name
              </label>
              <input
                type="text"
                name="mother_name"
                value={formData.mother_name || ""}
                onChange={handleChange}
                placeholder="Enter mother's full name"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* Father's Name */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Father&apos;s Name
              </label>
              <input
                type="text"
                name="father_name"
                value={formData.father_name || ""}
                onChange={handleChange}
                placeholder="Enter father's full name"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* Nominee Name */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Nominee Name
              </label>
              <input
                type="text"
                name="nominee_name"
                value={formData.nominee_name || ""}
                onChange={handleChange}
                placeholder="Enter nominee's full name"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>
          </div>

          {/* Emergency Contacts */}
          <div className="mt-8 border-t border-slate-200 pt-6">
            <div className="mb-5">
              <h3 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider">
                Emergency Contacts
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Add people to contact in case of an emergency.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

              {/* Emergency Contact 1 */}
              <div className="md:col-span-2">
                <h4 className="text-xs font-bold text-indigo-700 uppercase tracking-wider">
                  Primary Emergency Contact
                </h4>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Contact Name
                </label>
                <input
                  type="text"
                  name="emergency_contact_name"
                  value={formData.emergency_contact_name || ""}
                  onChange={handleChange}
                  placeholder="Enter contact name"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Relationship
                </label>
                <input
                  type="text"
                  name="emergency_contact_relation"
                  value={formData.emergency_contact_relation || ""}
                  onChange={handleChange}
                  placeholder="e.g. Father, Mother, Spouse"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Phone Number
                </label>
                <input
                  type="tel"
                  name="emergency_contact_phone"
                  value={formData.emergency_contact_phone || ""}
                  onChange={handleChange}
                  placeholder="Enter 10-digit phone number"
                  inputMode="numeric"
                  maxLength={10}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                />
              </div>

              {/* Emergency Contact 2 */}
              <div className="md:col-span-2 mt-4">
                <h4 className="text-xs font-bold text-indigo-700 uppercase tracking-wider">
                  Secondary Emergency Contact
                </h4>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Contact Name
                </label>
                <input
                  type="text"
                  name="emergency_contact_name_2"
                  value={formData.emergency_contact_name_2 || ""}
                  onChange={handleChange}
                  placeholder="Enter contact name"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Relationship
                </label>
                <input
                  type="text"
                  name="emergency_contact_relation_2"
                  value={formData.emergency_contact_relation_2 || ""}
                  onChange={handleChange}
                  placeholder="e.g. Brother, Sister, Friend"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Phone Number
                </label>
                <input
                  type="tel"
                  name="emergency_contact_phone_2"
                  value={formData.emergency_contact_phone_2 || ""}
                  onChange={handleChange}
                  placeholder="Enter 10-digit phone number"
                  inputMode="numeric"
                  maxLength={10}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                />
              </div>

              {/* Emergency Contact 3 */}
              <div className="md:col-span-2 mt-4">
                <h4 className="text-xs font-bold text-indigo-700 uppercase tracking-wider">
                  Additional Emergency Contact
                </h4>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Contact Name
                </label>
                <input
                  type="text"
                  name="emergency_contact_name_3"
                  value={formData.emergency_contact_name_3 || ""}
                  onChange={handleChange}
                  placeholder="Enter contact name"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Relationship
                </label>
                <input
                  type="text"
                  name="emergency_contact_relation_3"
                  value={formData.emergency_contact_relation_3 || ""}
                  onChange={handleChange}
                  placeholder="e.g. Relative, Friend"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Phone Number
                </label>
                <input
                  type="tel"
                  name="emergency_contact_phone_3"
                  value={formData.emergency_contact_phone_3 || ""}
                  onChange={handleChange}
                  placeholder="Enter 10-digit phone number"
                  inputMode="numeric"
                  maxLength={10}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Tab 1: Employment */}
        <div className={activeTab === 1 ? "block" : "hidden"}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

            {/* Employee ID */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Employee ID
              </label>
              <input
                required
                type="text"
                name="employee_id"
                value={formData.employee_id || ""}
                readOnly
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* Department */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Department
              </label>
              <select
                name="department_id"
                value={formData.department_id || ""}
                onChange={handleChange}
                required
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              >
                <option value="">Select Department</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Designation */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Designation
              </label>
              <input
                type="text"
                name="designation"
                list="employee-job-titles-datalist"
                value={formData.designation || ""}
                onChange={handleChange}
                required
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
              <datalist id="employee-job-titles-datalist">
                {jobTitlesList.map((title) => (
                  <option key={title} value={title} />
                ))}
              </datalist>
            </div>
            {/* CTC */}
             <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                CTC (Lakhs / Year)
              </label>
              <input
                type="number"
                name="salary"
                step="0.01"
                min="0"
                value={formData.salary ?? ""}
                onChange={(e) => {
                  const value = e.target.value;

                  setFormData((prev) => ({
                    ...prev,
                    salary: value === "" ? undefined : Number(value),
                  }));
                }}
                required
                placeholder="e.g. 5.5"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
              <p className="text-[11px] text-slate-500 mt-1.5">
                Enter annual CTC in lakhs. Example: 5.5 = ₹5.5 Lakhs per year.
              </p>
            </div>

            {/* Employment Type */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Employment Type
              </label>
              <select
                name="employment_type"
                value={formData.employment_type || ""}
                onChange={handleChange}
                required
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              >
                <option value="">Select Type</option>
                <option value="full-time">Full-time</option>
                <option value="part-time">Part-time</option>
                <option value="contract">Contract</option>
                <option value="intern">Intern</option>
              </select>
            </div>

            {/* Joining Date */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Joining Date
              </label>
              <input
                type="date"
                name="joining_date"
                value={formData.joining_date || ""}
                required
                onChange={(e) => {
                  const joiningDate = e.target.value;

                  setFormData((prev) => ({
                    ...prev,
                    joining_date: joiningDate,
                    probation_end_date: calculatephrobDate(
                      joiningDate,
                      Number(prev.probation_duration) || 6
                    ),
                  }));
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* Probation Duration */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Probation Duration
              </label>
              <select
                name="probation_duration"
                value={formData.probation_duration || 6}
                required
                onChange={(e) => {
                  const duration = Number(e.target.value);

                  setFormData((prev) => ({
                    ...prev,
                    probation_duration: duration,
                    probation_end_date: calculatephrobDate(
                      prev.joining_date || "",
                      duration
                    ),
                  }));
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              >
                <option value={3}>3 Months</option>
                <option value={6}>6 Months</option>
                <option value={9}>9 Months</option>
                <option value={12}>12 Months</option>
              </select>
            </div>

            {/* Probation End Date */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Probation End Date
              </label>
              <input
                type="date"
                name="probation_end_date"
                value={formData.probation_end_date || ""}
                readOnly
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* Experience Level */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Experience Level
              </label>
              <select
                name="experience_level"
                value={formData.experience_level ?? ""}
                onChange={(e) => {
                  const selectedValue = e.target.value;
                  const level =
                    selectedValue === ""
                      ? null
                      : (selectedValue as "fresher" | "experienced");

                  setFormData((prev) => ({
                    ...prev,
                    experience_level: level,
                    total_experience_years:
                      level === "fresher"
                        ? 0
                        : level === null
                          ? null
                          : prev.total_experience_years,
                    total_experience_months:
                      level === "fresher"
                        ? 0
                        : level === null
                          ? null
                          : prev.total_experience_months,
                  }));
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              >
                <option value="">Not provided</option>
                <option value="fresher">Fresher</option>
                <option value="experienced">Experienced</option>
              </select>
            </div>

            {/* Total Experience */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Total Experience
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <input
                    type="number"
                    min="0"
                    max="50"
                    name="total_experience_years"
                    value={formData.total_experience_years ?? ""}
                    disabled={
                      !formData.experience_level ||
                      formData.experience_level === "fresher"
                    }
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        total_experience_years:
                          e.target.value === "" ? null : Number(e.target.value),
                      }))
                    }
                    placeholder="Years"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <span className="mt-1 block text-xs text-slate-500">
                    Years
                  </span>
                </div>

                <div>
                  <input
                    type="number"
                    min="0"
                    max="11"
                    name="total_experience_months"
                    value={formData.total_experience_months ?? ""}
                    disabled={
                      !formData.experience_level ||
                      formData.experience_level === "fresher"
                    }
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        total_experience_months:
                          e.target.value === "" ? null : Number(e.target.value),
                      }))
                    }
                    placeholder="Months"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <span className="mt-1 block text-xs text-slate-500">
                    Months
                  </span>
                </div>
              </div>

              <p className="mt-2 text-xs text-slate-500">
                {formData.experience_level === "fresher"
                  ? "Fresher (0 Years, 0 Months)"
                  : formData.experience_level === "experienced"
                    ? formData.total_experience_years == null &&
                      formData.total_experience_months == null
                      ? "Experience value not provided"
                      : `${formData.total_experience_years ?? 0} Years ${formData.total_experience_months ?? 0} Months`
                    : "Experience details not provided"}
              </p>
            </div>

            {/* Appointment Date */}
            {/* <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Appointment Date
              </label>
              <input
                type="date"
                name="appointment_date"
                value={formData.appointment_date || ""}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    appointment_date: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div> */}

            {/* Reporting Manager */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Reporting Manager
              </label>
              <input
                type="text"
                name="reporting_manager"
                value={formData.reporting_manager || ""}
                onChange={handleChange}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* Work Location */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Work Location
              </label>
              <select
                name="work_location"
                value={formData.work_location || ""}
                onChange={handleChange}
                required
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              >
                <option value="">Select Work Location</option>
                <option value="On-site">On-site</option>
                <option value="Hybrid">Hybrid</option>
                <option value="Remote">Remote</option>
              </select>
            </div>

            {/* CTC */}
           

            {/* Client Type */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Client Type
              </label>
              <select
                name="client_type"
                value={formData.client_type || ""}
                required
                onChange={(e) => {
                  const value = e.target.value as "in-house" | "outsource";

                  setFormData((prev) => ({
                    ...prev,
                    client_type: value,
                    project_id: value === "outsource" ? "" : prev.project_id,
                  }));
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              >
                <option value="">Select Client Type</option>
                <option value="in-house">In-House</option>
                <option value="outsource">Outsource</option>
              </select>
            </div>

            {/* Client Name - Only Outsource */}
            {formData.client_type === "outsource" && (
              <div ref={companyRef} className="relative">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Client Name
                </label>

                <input
                  type="text"
                  name="company_name"
                  value={companySearch}
                  onChange={(e) => {
                    const value = e.target.value;

                    setCompanySearch(value);

                    setFormData((prev) => ({
                      ...prev,
                      company_name: value,
                    }));

                    setShowCompanyDropdown(true);
                  }}
                  onFocus={() => setShowCompanyDropdown(true)}
                  placeholder="Search company"
                  autoComplete="off"
                  required={formData.client_type === "outsource"}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                />

                {showCompanyDropdown && companySearch && (
                  <div className="absolute z-50 mt-1 w-full max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                    {filteredCompanies.length > 0 ? (
                      filteredCompanies.map((company, index) => (
                        <button
                          key={`${company.company_name}-${index}`}
                          type="button"
                          onClick={() => {
                            setCompanySearch(company.company_name);

                            setFormData((prev) => ({
                              ...prev,
                              company_name: company.company_name,
                            }));

                            setShowCompanyDropdown(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-sm font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 transition-colors"
                        >
                          {company.company_name}
                        </button>
                      ))
                    ) : (
                      <div className="px-4 py-3 text-sm text-slate-500">
                        No companies found
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Employee Shift - Used When No Project Is Assigned */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Employee Shift
              </label>

              <select
                name="shift_type"
                value={formData.shift_type || "general"}
                onChange={handleChange}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              >
                <option value="general">General (09:00 AM – 06:00 PM)</option>
                <option value="night">Night (06:30 PM – 03:30 AM)</option>
              </select>

              <p className="text-[11px] text-slate-500 mt-1.5">
                Applies when no project is assigned. An assigned project&apos;s shift settings always take priority.
              </p>
            </div>

            {/* Project - Only In-House */}
            {formData.client_type === "in-house" && (
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Project & Work Calendar
                </label>

                <select
                  name="project_id"
                  value={formData.project_id || ""}
                  onChange={handleChange}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                >
                  <option value="">No Project Assigned</option>

                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name} | {project.timezone} |{" "}
                      {project.shift_start_time}-{project.shift_end_time}
                    </option>
                  ))}
                </select>

                <p className="text-[11px] text-slate-500 mt-1.5">
                  Project assignment is optional. When assigned, the project&apos;s timezone,
                  shift rules, and linked holiday calendar take priority over the employee shift.
                </p>
              </div>
            )}

            {/* Status - Edit Only */}
              {(role === "hr" || role === "ceo") && (
                <div className="md:col-span-2 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-slate-800">
                        Reporting Manager Access
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {isReportingManager
                          ? "This employee is provisioned as a Reporting Manager."
                          : "This employee currently has normal employee access only."}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleManagerPermission}
                      disabled={isManagerPermissionLoading || isLoading}
                      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-60 ${
                        isReportingManager
                          ? "bg-rose-600 hover:bg-rose-700"
                          : "bg-indigo-600 hover:bg-indigo-700"
                      }`}
                    >
                      {isManagerPermissionLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : null}

                      {isManagerPermissionLoading
                        ? "Updating..."
                        : isReportingManager
                          ? "Revoke Reporting Manager Access"
                          : "Provision as Reporting Manager"}
                    </button>
                  </div>
                </div>
              )}
          </div>
        </div>

        {/* Tab 4:  Bank & Identity*/}
        <div className={activeTab === 5? "block" : "hidden"}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Bank Account Name */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Bank Account Name
              </label>

              <input
                type="text"
                name="bank_account_holder_name"
                value={formData.bank_account_holder_name || ""}
                onChange={handleChange}
                placeholder="Enter name as per bank account"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* Bank Name */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Bank Name
              </label>

              <input
                type="text"
                name="bank_name"
                value={formData.bank_name || ""}
                onChange={handleChange}
                placeholder="Enter bank name"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* Bank Account Number */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Bank Account Number
              </label>

              <input
                type="text"
                name="bank_account_number"
                value={formData.bank_account_number || ""}
                onChange={handleChange}
                placeholder="Enter account number"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* IFSC Code */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                IFSC Code
              </label>

              <input
                type="text"
                name="ifsc_code"
                value={formData.ifsc_code || ""}
                onChange={handleChange}
                placeholder="e.g. SBIN0001234"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 uppercase focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* PAN */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                PAN Number
              </label>

              <input
                type="text"
                name="pan_number"
                value={formData.pan_number || ""}
                onChange={handleChange}
                placeholder="Enter PAN number"
                maxLength={10}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 uppercase focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* Aadhaar */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Aadhaar Number
              </label>

              <input
                type="text"
                name="aadhar_number"
                value={formData.aadhar_number || ""}
                onChange={handleChange}
                placeholder="Enter Aadhaar number"
                maxLength={12}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Passport Number
              </label>

              <input
                type="text"
                name="passport_number"
                value={formData.passport_number || ""}
                onChange={handleChange}
                placeholder="Enter Passport number"
                maxLength={12}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>

            {/* Driving License */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Driving License Number
              </label>

              <input
                type="text"
                name="driving_license_number"
                value={formData.driving_license_number || ""}
                onChange={handleChange}
                placeholder="Enter Driving License number"
                maxLength={30}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 uppercase focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              />
            </div>
          </div>
        </div>
        {/* Tab 5 : ADDRESS & EMERGENCY */}
        <div className={activeTab === 6 ? "block" : "hidden"}>

          {/* Main Address Container */}
          <div className="space-y-8">

            
            {/* ================= TEMPORARY ADDRESS ================= */}
            <section>
              <div className="flex items-center gap-2 mb-4">
                <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center">
                  <MapPin className="w-4 h-4 text-blue-600" />
                </div>

                <div>
                  <h3 className="text-sm font-bold text-gray-900">
                    Communication Address
                  </h3>
                  <p className="text-xs text-gray-500">
                    Employee&apos;s current or temporary residential address
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                {/* Temporary Address */}
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-gray-700 mb-2">
                    Address
                  </label>

                  <textarea
                    name="temporary_address"
                    value={formData.temporary_address || ""}
                    onChange={handleChange}
                    rows={3}
                    placeholder="Enter temporary address"
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent resize-none"
                  />
                </div>

                {/* Temporary City */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-2">
                    City
                  </label>

                  <input
                    type="text"
                    name="temporary_city"
                    value={formData.temporary_city || ""}
                    onChange={handleChange}
                    placeholder="Enter city"
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  />
                </div>

                {/* Temporary State */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-2">
                    State
                  </label>

                  <input
                    type="text"
                    name="temporary_state"
                    value={formData.temporary_state || ""}
                    onChange={handleChange}
                    placeholder="Enter state"
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  />
                </div>

                {/* Temporary Pincode */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-2">
                    Pincode
                  </label>

                  <input
                    type="text"
                    name="temporary_pincode"
                    value={formData.temporary_pincode || ""}
                    onChange={handleChange}
                    placeholder="Enter pincode"
                    maxLength={6}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  />
                </div>
                </div>
                </section>
                      {/* ================= SAME AS PERMANENT ================= */}
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => {
                  setFormData((prev) => ({
                    ...prev,
                    temporary_address: prev.permanent_address || "",
                    temporary_city: prev.permanent_city || "",
                    temporary_state: prev.permanent_state || "",
                    temporary_pincode: prev.permanent_pincode || "",
                  }));
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600 text-xs font-bold hover:bg-indigo-100 hover:border-indigo-300 transition-all"
              >
                <Copy className="w-4 h-4" />
                Same as Permanent Address
              </button>
            </div>
            {/* ================= PERMANENT ADDRESS ================= */}
            <section>
              <div className="flex items-center gap-2 mb-4">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 flex items-center justify-center">
                  <MapPin className="w-4 h-4 text-indigo-600" />
                </div>

                <div>
                  <h3 className="text-sm font-bold text-gray-900">
                    Permanent Address
                  </h3>
                  <p className="text-xs text-gray-500">
                    Employee&apos;s permanent residential address
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                {/* Permanent Address */}
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-gray-700 mb-2">
                    Address
                  </label>

                  <textarea
                    name="permanent_address"
                    value={formData.permanent_address || ""}
                    onChange={handleChange}
                    rows={3}
                    placeholder="Enter permanent address"
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent resize-none"
                  />
                </div>

                {/* Permanent City */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-2">
                    City
                  </label>

                  <input
                    type="text"
                    name="permanent_city"
                    value={formData.permanent_city || ""}
                    onChange={handleChange}
                    placeholder="Enter city"
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  />
                </div>

                {/* Permanent State */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-2">
                    State
                  </label>

                  <input
                    type="text"
                    name="permanent_state"
                    value={formData.permanent_state || ""}
                    onChange={handleChange}
                    placeholder="Enter state"
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  />
                </div>

                {/* Permanent Pincode */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-2">
                    Pincode
                  </label>

                  <input
                    type="text"
                    name="permanent_pincode"
                    value={formData.permanent_pincode || ""}
                    onChange={handleChange}
                    placeholder="Enter pincode"
                    maxLength={6}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  />
                </div>

              </div>
            </section>

            {/* ================= EMERGENCY CONTACT ================= */}
            <section>
              <div className="flex items-center gap-2 mb-4">
                <div className="w-8 h-8 rounded-lg bg-red-50 flex items-center justify-center">
                  <User className="w-4 h-4 text-red-600" />
                </div>

                <div>
                  <h3 className="text-sm font-bold text-gray-900">
                    Emergency Contacts
                  </h3>
                  <p className="text-xs text-gray-500">
                    People to contact in case of an emergency
                  </p>
                </div>
              </div>

              <div className="space-y-6">

                {/* ================= CONTACT 1 ================= */}
                <div className="rounded-xl border border-gray-200 p-5">
                  <h4 className="text-sm font-bold text-gray-900 mb-4">
                    Emergency Contact 1
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                    {/* Name */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-2">
                        Contact Name
                      </label>

                      <input
                        type="text"
                        name="emergency_contact_name"
                        value={formData.emergency_contact_name || ""}
                        onChange={handleChange}
                        placeholder="Enter contact name"
                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                      />
                    </div>

                    {/* Relationship */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-2">
                        Relationship
                      </label>

                      <select
                        name="emergency_contact_relation"
                        value={formData.emergency_contact_relation || ""}
                        onChange={handleChange}
                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                      >
                        <option value="">Select relationship</option>
                        <option value="Father">Father</option>
                        <option value="Mother">Mother</option>
                        <option value="Spouse">Spouse</option>
                        <option value="Brother">Brother</option>
                        <option value="Sister">Sister</option>
                        <option value="Son">Son</option>
                        <option value="Daughter">Daughter</option>
                        <option value="Guardian">Guardian</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>

                    {/* Phone */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-2">
                        Contact Phone
                      </label>

                      <input
                        type="tel"
                        name="emergency_contact_phone"
                        value={formData.emergency_contact_phone || ""}
                        onChange={handleChange}
                        placeholder="Enter emergency contact number"
                        maxLength={10}
                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                      />
                    </div>

                  </div>
                </div>


                {/* ================= CONTACT 2 ================= */}
                <div className="rounded-xl border border-gray-200 p-5">
                  <h4 className="text-sm font-bold text-gray-900 mb-4">
                    Emergency Contact 2
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                    {/* Name */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-2">
                        Contact Name
                      </label>

                      <input
                        type="text"
                        name="emergency_contact_name_2"
                        value={formData.emergency_contact_name_2 || ""}
                        onChange={handleChange}
                        placeholder="Enter contact name"
                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                      />
                    </div>

                    {/* Relationship */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-2">
                        Relationship
                      </label>

                      <select
                        name="emergency_contact_relation_2"
                        value={formData.emergency_contact_relation_2 || ""}
                        onChange={handleChange}
                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                      >
                        <option value="">Select relationship</option>
                        <option value="Father">Father</option>
                        <option value="Mother">Mother</option>
                        <option value="Spouse">Spouse</option>
                        <option value="Brother">Brother</option>
                        <option value="Sister">Sister</option>
                        <option value="Son">Son</option>
                        <option value="Daughter">Daughter</option>
                        <option value="Guardian">Guardian</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>

                    {/* Phone */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-2">
                        Contact Phone
                      </label>

                      <input
                        type="tel"
                        name="emergency_contact_phone_2"
                        value={formData.emergency_contact_phone_2 || ""}
                        onChange={handleChange}
                        placeholder="Enter emergency contact number"
                        maxLength={10}
                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                      />
                    </div>

                  </div>
                </div>


                {/* ================= CONTACT 3 ================= */}
                <div className="rounded-xl border border-gray-200 p-5">
                  <h4 className="text-sm font-bold text-gray-900 mb-4">
                    Emergency Contact 3
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                    {/* Name */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-2">
                        Contact Name
                      </label>

                      <input
                        type="text"
                        name="emergency_contact_name_3"
                        value={formData.emergency_contact_name_3 || ""}
                        onChange={handleChange}
                        placeholder="Enter contact name"
                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                      />
                    </div>

                    {/* Relationship */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-2">
                        Relationship
                      </label>

                      <select
                        name="emergency_contact_relation_3"
                        value={formData.emergency_contact_relation_3 || ""}
                        onChange={handleChange}
                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                      >
                        <option value="">Select relationship</option>
                        <option value="Father">Father</option>
                        <option value="Mother">Mother</option>
                        <option value="Spouse">Spouse</option>
                        <option value="Brother">Brother</option>
                        <option value="Sister">Sister</option>
                        <option value="Son">Son</option>
                        <option value="Daughter">Daughter</option>
                        <option value="Guardian">Guardian</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>

                    {/* Phone */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-2">
                        Contact Phone
                      </label>

                      <input
                        type="tel"
                        name="emergency_contact_phone_3"
                        value={formData.emergency_contact_phone_3 || ""}
                        onChange={handleChange}
                        placeholder="Enter emergency contact number"
                        maxLength={10}
                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                      />
                    </div>

                  </div>
                </div>

              </div>
            </section>
          </div>
        </div>
        {/* Tab 6: Documents */}
        {activeTab === 7 && (
          <div>
            <DocumentUpload
            documents={documents || []}
            employeeId={employee?.id}
            />
          </div>
        )}

        {/* Tab 3: Skills & Certification */}
        <div className={activeTab === 4 ? "block" : "hidden"}>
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
                  <input
                    type="text"
                    name="professional_certification_name"
                    value={formData.professional_certification_name || ""}
                    onChange={handleChange}
                    placeholder="Enter certification name"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    Organization
                  </label>
                  <input
                    type="text"
                    name="professional_certification_organization"
                    value={formData.professional_certification_organization || ""}
                    onChange={handleChange}
                    placeholder="Enter organization"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    Credential ID
                  </label>
                  <input
                    type="text"
                    name="professional_certification_credential_id"
                    value={formData.professional_certification_credential_id || ""}
                    onChange={handleChange}
                    placeholder="Enter credential ID"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    Issue Date
                  </label>
                  <input
                    type="date"
                    name="professional_certification_issue_date"
                    value={formData.professional_certification_issue_date || ""}
                    onChange={handleChange}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    Expiry Date
                  </label>
                  <input
                    type="date"
                    name="professional_certification_expiry_date"
                    value={formData.professional_certification_expiry_date || ""}
                    onChange={handleChange}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                  />
                </div>

              </div>
            </section>

            {/* Technical Skills */}
            <section className="rounded-xl border border-slate-200 p-5">
              <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-900">
                Technical Skills
              </h3>

              <div className="flex gap-3">
                <input
                  type="text"
                  value={skillInput}
                  onChange={(e) => setSkillInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();

                      const skill = skillInput.trim();
                      const currentSkills = Array.isArray(formData.technical_skills)
                        ? formData.technical_skills
                        : [];

                      if (
                        skill &&
                        !currentSkills.some(
                          (item) => item.toLowerCase() === skill.toLowerCase()
                        )
                      ) {
                        setFormData((prev) => ({
                          ...prev,
                          technical_skills: [
                            ...(Array.isArray(prev.technical_skills)
                              ? prev.technical_skills
                              : []),
                            skill,
                          ],
                        }));
                      }

                      setSkillInput("");
                    }
                  }}
                  placeholder="Enter a skill, e.g. React"
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                />

                <button
                  type="button"
                  onClick={() => {
                    const skill = skillInput.trim();
                    const currentSkills = Array.isArray(formData.technical_skills)
                      ? formData.technical_skills
                      : [];

                    if (!skill) return;

                    if (
                      currentSkills.some(
                        (item) => item.toLowerCase() === skill.toLowerCase()
                      )
                    ) {
                      toast.error("Skill already added");
                      return;
                    }

                    setFormData((prev) => ({
                      ...prev,
                      technical_skills: [
                        ...(Array.isArray(prev.technical_skills)
                          ? prev.technical_skills
                          : []),
                        skill,
                      ],
                    }));

                    setSkillInput("");
                  }}
                  className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-indigo-700"
                >
                  + Add
                </button>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {Array.isArray(formData.technical_skills) &&
                  formData.technical_skills.map((skill, index) => (
                    <span
                      key={`${skill}-${index}`}
                      className="inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-700"
                    >
                      {skill}

                      <button
                        type="button"
                        onClick={() =>
                          setFormData((prev) => ({
                            ...prev,
                            technical_skills: (
                              Array.isArray(prev.technical_skills)
                                ? prev.technical_skills
                                : []
                            ).filter((_, i) => i !== index),
                          }))
                        }
                        className="font-bold text-red-500"
                      >
                        ×
                      </button>
                    </span>
                  ))}
              </div>
            </section>

          </div>
        </div>

        {/* Tab 3: Education */}
        <div className={activeTab === 3 ? "block" : "hidden"}>
          <div className="space-y-6">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">
                Education Details
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Add the employee&aposs educational qualifications.
              </p>
            </div>

            {[
              { key: "10th", label: "10th / SSC" },
              { key: "12th", label: "Intermediate / 12th" },
              { key: "graduation", label: "Graduation" },
              { key: "post_graduation", label: "Post Graduation" },
              { key: "diploma", label: "Diploma" },
            ].map((education) => {
              const details = formData.educational_details || {};

              const updateEducation = (
                field: string,
                value: string
              ) => {
                setFormData((prev) => ({
                  ...prev,
                  educational_details: {
                    ...(prev.educational_details || {}),
                    [`education_${education.key}_${field}`]: value,
                  },
                }));
              };

              return (
                <section
                  key={education.key}
                  className="rounded-xl border border-slate-200 p-5 space-y-4"
                >
                  <h4 className="text-sm font-bold text-slate-900">
                    {education.label}
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Institution Name
                      </label>
                      <input
                        type="text"
                        value={
                          details[`education_${education.key}_institution`] || ""
                        }
                        onChange={(e) =>
                          updateEducation("institution", e.target.value)
                        }
                        placeholder="Enter institution name"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Board / University
                      </label>
                      <input
                        type="text"
                        value={details[`education_${education.key}_board`] || ""}
                        onChange={(e) =>
                          updateEducation("board", e.target.value)
                        }
                        placeholder="Enter board or university"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Passing Year
                      </label>
                      <input
                        type="text"
                        value={details[`education_${education.key}_year`] || ""}
                        onChange={(e) =>
                          updateEducation("year", e.target.value)
                        }
                        placeholder="e.g. 2022"
                        maxLength={4}
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Result Type
                      </label>
                      <select
                        value={
                          details[`education_${education.key}_result_type`] || ""
                        }
                        onChange={(e) =>
                          updateEducation("result_type", e.target.value)
                        }
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                      >
                        <option value="">Select Result Type</option>
                        <option value="Percentage">Percentage</option>
                        <option value="CGPA">CGPA</option>
                        <option value="Grade">Grade</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Result
                      </label>
                      <input
                        type="text"
                        value={details[`education_${education.key}_result`] || ""}
                        onChange={(e) =>
                          updateEducation("result", e.target.value)
                        }
                        placeholder="Enter percentage, CGPA or grade"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
        </div>

        {/* Tab 7: Accessory management*/}
        {activeTab === 8 && (
          <div className="space-y-6">

            {/* ================= ASSIGNED EQUIPMENT ================= */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Accessory Type
              </label>

              <select
                value={accessoryType}
                onChange={(e) => {
                  setAccessoryType(e.target.value);

                  if (e.target.value === "") {
                    setAccessorySerial("");
                  }
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
              >
                <option value="">No Main Accessory</option>
                <option value="Desktop">Desktop</option>
                <option value="Laptop">Laptop</option>
              </select>
            </div>

            {/* Desktop / Laptop Serial Number */}
            {(accessoryType === "Desktop" || accessoryType === "Laptop") && (
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  {accessoryType} S.No
                </label>

                <input
                  type="text"
                  value={accessorySerial}
                  onChange={(e) => setAccessorySerial(e.target.value)}
                  placeholder={`Enter ${accessoryType} S.No`}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                />
              </div>
            )}

            {/* ================= PERIPHERALS ================= */}
            <div className="border-t border-slate-200 pt-6 space-y-4">

              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Peripherals
                </h3>

                <p className="text-xs text-slate-500 mt-1">
                  Add peripherals assigned to this employee.
                </p>
              </div>

              {/* Add Peripheral */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Peripheral
                  </label>

                  <select
                    value={peripheralType}
                    onChange={(e) => setPeripheralType(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                  >
                    <option value="">Select Peripheral</option>
                    <option value="Mouse">Mouse</option>
                    <option value="Keyboard">Keyboard</option>
                    <option value="Monitor">Monitor</option>
                    <option value="Headset">Headset</option>
                    <option value="Webcam">Webcam</option>
                    <option value="Printer">Printer</option>
                    <option value="Other">Other</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    S.No
                  </label>

                  <input
                    type="text"
                    value={peripheralSerial}
                    onChange={(e) => setPeripheralSerial(e.target.value)}
                    placeholder="Enter S.No"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                  />
                </div>

              </div>

              <button
                type="button"
                onClick={() => {
                  if (!peripheralType || !peripheralSerial.trim()) return;

                  setPeripherals((prev) => [
                    ...prev,
                    {
                      type: peripheralType,
                      serial: peripheralSerial.trim(),
                    },
                  ]);

                  setPeripheralType("");
                  setPeripheralSerial("");
                }}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 transition-all"
              >
                + Add Peripheral
              </button>

              {/* ================= EXISTING PERIPHERALS ================= */}
              {peripherals.length > 0 && (
                <div className="space-y-2">

                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Assigned Peripherals
                  </h4>

                  {peripherals.map((item, index) => (
                    <div
                      key={`${item.type}-${item.serial}-${index}`}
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

                      <button
                        type="button"
                        onClick={() => {
                          setPeripherals((prev) =>
                            prev.filter((_, i) => i !== index)
                          );
                        }}
                        className="text-xs font-bold text-red-600 hover:text-red-700"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}

            </div>
          </div>
        )}

        {/* {tab 2: options to selct eligabilty of pt ,tds} */}
        <div className={activeTab === 2 ? "block" : "hidden"}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

            {/* ESI */}
            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={esiEligible}
                  onChange={(e) => {
                    const checked = e.target.checked;

                    setEsiEligible(checked);

                    if (!checked) {
                      setEsiNumber("");
                    }
                  }}
                />

                <span>Is he Eligible for ESI/Health Care</span>
              </label>

              {esiEligible && (
                <div className="mt-3">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    ESI Number
                  </label>

                  <input
                    type="text"
                    value={esiNumber}
                    onChange={(e) => setEsiNumber(e.target.value)}
                    required
                    placeholder="Enter ESI Number"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                  />
                </div>
              )}
            </div>

            {/* PF */}
            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={pfEligible}
                  onChange={(e) => {
                   const checked = e.target.checked;
                   setPfEligible(checked);

                   setFormData((prev) => ({
                    ...prev,
                    pf_eligible: checked,
                   }))
                  }}
                />
                <span>Is he Eligible for P.F</span>
              </label>
                {pfEligible && (
                  <div className="mt-4">
                    <label className="block text-xs font-bold text-gray-700 mb-2">
                      UAN Number
                    </label>

                    <input
                      type="text"
                      name="uan_number"
                      value={formData.uan_number || ""}
                      onChange={handleChange}
                      placeholder="Enter UAN number"
                      maxLength={12}
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                    />

                    <p className="text-xs text-gray-400 mt-1">
                      Enter the employee&apos;s 12-digit Universal Account Number.
                    </p>
                  </div>
                )}
            </div>

            {/* PT */}
            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={ptEligible}
                  onChange={(e) => { 
                    const checked = e.target.checked;
                    setPtEligible(checked);

                    if (!checked) {
                      setPtNumber("");
                    }
                   }}
                />

                <span>Is he Eligible for P.T</span>
              </label>

              {ptEligible && (
                <div className="mt-3">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    P.T Number
                  </label>

                  <input
                    type="text"
                    value={ptNumber}
                    onChange={(e) => setPtNumber(e.target.value)}
                    required
                    placeholder="Enter P.T Number"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all outline-none"
                  />
                </div>
              )}
            </div>

            {/* TDS */}
            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={tdsEligible}
                  onChange={(e) => {
                    setTdsEligible(e.target.checked);
                  }}
                />

                <span>Is he Eligible for T.D.S</span>
              </label>
            </div>

          </div>
        </div>

        {/* Footer Actions */}
      <div className="mt-8 flex justify-end items-center gap-3 border-t border-slate-100 pt-6">

        {/* Cancel - visible on all tabs */}
        <button
          type="button"
          onClick={() => router.back()}
          className="px-5 py-2.5 text-xs font-bold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-all"
        >
          Cancel
        </button>

        <button
          type="submit"
          disabled={isLoading}
          className="flex items-center gap-2 px-6 py-2.5 text-xs font-bold text-white bg-indigo-600 rounded-xl shadow-sm hover:bg-indigo-700 hover:shadow disabled:opacity-50 transition-all"
        >
          {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>Update Profile</span>
        </button>

      </div>
      </form>
    </div>
  );
}