export type UserRole = 'ceo' | 'hr' | 'employee';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface Department {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
}


export interface Holiday {
  id: string;
  calendar_id: string;
  holiday_date: string;
  title: string;
  is_optional?: boolean;
  is_working_day?: boolean;
}

export type HolidayDocumentStatus =
  | "not_uploaded"
  | "uploaded"
  | "extracted"
  | "under_review"
  | "approved"
  | "rejected"
  | "imported";

export interface HolidayCalendar {
  id: string;
  name: string;
  country_code: string;
  country_name: string;
  timezone: string;

  // Calendar identification
  calendar_year?: number;
  shift_type?: "general" | "night";

  // Imported holiday records
  holidays?: Holiday[];

  // Document upload metadata
  document_public_id?: string | null;
  document_file_name?: string | null;
  document_uploaded_by?: string | null;
  document_uploaded_at?: string | null;

  // Extraction and approval workflow
  extracted_holidays?: unknown[] | null;
  document_status?: HolidayDocumentStatus;
  approved_by?: string | null;
  approved_at?: string | null;
  approval_remarks?: string | null;

  // Import metadata
  imported_at?: string | null;
  imported_by?: string | null;
}

export interface HolidayCalendar {
  id: string;
  name: string;
  country_code: string;
  country_name: string;
  timezone: string;
  holidays?: Holiday[];
}

export interface EmergencyHoliday {
  id: string;
  holiday_date: string;
  title: string;
  reason: string | null;
  scope: "company" | "project";
  project_id: string | null;
  holiday_type: "emergency";
  status: "active" | "cancelled";
  created_at: string;
}

export interface Project {
  id: string;
  name: string;
  client_country: string;
  timezone: string;
  calendar_id: string;
  shift_start_time: string; // "09:00"
  shift_end_time: string;   // "18:00"
  grace_period_minutes: number; // e.g. 30
  half_day_cutoff_minutes: number; // e.g. 150 (2.5 hrs after start)
  calendar?: HolidayCalendar;
}

export type EmployeeShiftType = "general" | "night";

export interface AttendanceLog {
  id: string;
  employee_id: string;
  attendance_date: string;
  check_in_time: string | null;
  check_out_time: string | null;
  session_check_in_time?: string | null; // Add this
  total_hours: number | null;
  status: AttendanceStatus;
  is_late: boolean;
  is_regularized: boolean;
  created_at: string;
  work_mode: "WFO" | "WFH" | null;
}

export interface Employee {
  // ==============================
  // Basic Employee Information
  // ==============================
  id: string;
  user_id?: string | null;
  employee_id: string;

  first_name: string;
  last_name: string;
  email: string;
  phone?: string | null;
  phone_country_code?: string | null;

  date_of_birth?: string | null;
  gender?: "male" | "female" | "other" | null;
  blood_group?: string | null;
  marital_status?: "single" | "married" | "divorced" | "widowed" | null;

  mother_name?: string | null;
  father_name?: string | null;
  nominee_name?: string | null;

  //doc
  documents?: EmployeeDocument[];

  // Address Information
  permanent_address?: string | null;
  permanent_city?: string | null;
  permanent_state?: string | null;
  permanent_pincode?: string | null;
  grade?:string | null;

  temporary_address?: string | null;
  temporary_city?: string | null;
  temporary_state?: string | null;
  temporary_pincode?: string | null;

  // ==============================
  // Emergency Contact
  // ==============================
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
  emergency_contact_relation?: string | null;
  // Emergency Contact 2
  emergency_contact_name_2?: string | null;
  emergency_contact_phone_2?: string | null;
  emergency_contact_relation_2?: string | null;

  // Emergency Contact 3
  emergency_contact_name_3?: string | null;
  emergency_contact_phone_3?: string | null;
  emergency_contact_relation_3?: string | null;

  // ==============================
  // Employment Information
  // ==============================
  department_id?: string | null;
  project_id?: string | null;
  designation?: string | null;
  shift_type?: EmployeeShiftType;
  assigned_reporting_manager_name?: string;

  // Retained project settings for employees on bench.
  retained_project_id?: string | null;
  retained_calendar_id?: string | null;
  retained_shift_start_time?: string | null;
  retained_shift_end_time?: string | null;
  retained_grace_period_minutes?: number | null;
  retained_half_day_cutoff_minutes?: number | null;

  employment_type?:
    | "full-time"
    | "part-time"
    | "contract"
    | "intern"
    | null;

  joining_date?: string | null;
  probation_duration?: number;
  probation_end_date?: string | null;
  appointment_date?: string | null;
  confirmation_date?: string | null;
  experience_level?: "fresher" | "experienced" | null;
  total_experience_years?: number | null;
  total_experience_months?: number | null;
  educational_details?: Record<string, string>;

  // Workspace Permission Flags
  reporting_manager?: string | null;
  reporting_manager_id?: string | null;
  is_reporting_manager?: boolean | null;
  is_hr?: boolean | null;
  is_payroll_hr?: boolean | null;
  is_onboarding_hr?: boolean | null;
  is_recruitment_hr?: boolean | null;
  is_attendance_hr?: boolean | null;

  // ==============================
  // Client / Work Assignment
  // ==============================
  client_type?: "in-house" | "outsource" | null ;
  company_name?: string | null;

  work_location?: string | null;

  // ==============================
  // Salary Information
  // ==============================
  salary?: number | null;

  // ==============================
  // Bank & Identity Information
  // ==============================
  bank_name?: string | null;
  bank_account_number?: string | null;
  ifsc_code?: string | null;
  bank_account_holder_name?: string | null;

  pan_number?: string | null;
  aadhar_number?: string | null;
  passport_number?:string |null;
  driving_license_number?: string | null;
  payment_mode?:string | null;


    // ==============================
  // Skills & Certification
  // ==============================
  professional_certification_name?: string | null;
  professional_certification_organization?: string | null;
  professional_certification_credential_id?: string | null;
  professional_certification_issue_date?: string | null;
  professional_certification_expiry_date?: string | null;
  technical_skills?: string[] | null;

  // ==============================
  // Accessories Information
  // ==============================

  accessory_type ?:string | null;
  accessory_serial?: string | null;
  peripherals?:{type: string;
    serial: string;
  }[];
  // ==============================
  // Statutory Information
  // ==============================
  esi_healthcare_eligible?: boolean;
  esi_number?: string | null;

  pf_eligible?: boolean;
  uan_number?: string | null;

  pt_eligible?: boolean;
  pt_number?: string | null;

  tds_eligible?: boolean;

  // Profile & Status
  profile_photo_url?: string | null;

  status:
    | "active"
    | "inactive"
    | "terminated"
    | "resigned"
    | "on_notice"
    | "laid_off";

  // ==============================
  // Exit Information
  // ==============================
  exit_reason?: string | null;
  planned_last_working_date?: string | null;
  exit_document_url?: string | null;
  exit_document_name?: string | null;
  exit_date?: string | null;
  temporary_login_expires_at?: string | null;
  notice_period_days?: number | null;
  resignation_date?: string | null;
  notice_status?: string | null;
  early_release_date?: string | null;
  early_release_reason?: string | null;
  early_release_by?: string | null;
  early_release_recorded_at?: string | null;

  // ==============================
  // Timestamps
  // ==============================
  created_at: string;
  updated_at: string;

  // ==============================
  // Related Objects
  // ==============================
  department?: Department;
  project?: Project;
}


export interface EmployeeDocument {
  id: string;
  employee_id: string;
  document_type: string;
  document_name: string;
  document_url: string;
  cloudinary_public_id: string | null;
  cloudinary_resource_type?: string | null;

  aadhaar_number?: string | null;
  pan_number?: string | null;
  passport_number?: string | null;
  bank_name?: string | null;
  bank_account_number?: string | null;
  ifsc_code?: string | null;


  created_at?: string;
  updated_at?: string;
  uploaded_at?: string;
  
  [key: string]: unknown;
}

export interface ProfileChangeRequest {
  id: string;
  employee_id: string;
  requested_changes: Record<string, unknown>;
  previous_values?: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  rejection_reason?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at: string;
  employee?: Employee;
}

export type AttendanceStatus = 'present' | 'half_day' | 'absent' | 'on_leave' | 'holiday' | 'weekend';

export interface AttendanceLog {
  id: string;
  employee_id: string;
  attendance_date: string;
  check_in_time: string | null;
  session_check_in_time?: string | null;
  check_out_time: string | null;
  total_hours: number | null;
  status: AttendanceStatus;
  is_late: boolean;
  is_regularized: boolean;
  created_at: string;
  work_mode: "WFO" | "WFH" | null;
}

export interface AttendanceRegularization {
  id: string;
  attendance_log_id?: string | null;
  employee_id: string;
  attendance_date: string;
  proposed_check_in: string;
  proposed_check_out: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  rejection_reason?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at: string;
  employee?: Employee;
  submitted_by?: string | null;
  submitted_by_employee?: Employee | null;
}

export type WfhRequestStatus = "pending" | "approved" | "rejected";

export interface WfhRequest {
  id: string;
  employee_id: string;
  request_date: string;
  reason: string;
  status: WfhRequestStatus;
  rejection_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;

  employee?: Employee;
  reviewer?: {
    id: string;
    full_name: string;
  } | null;
}


export interface LeaveType {
  id: string;
  name: string;
  code: string; // CL, SL, EL, ML, PL
  annual_quota: number;
  is_paid: boolean;
  is_active: boolean;
  description?: string;
}

export interface EmployeeLeaveBalance {
  id: string;
  employee_id: string;
  leave_type_id: string;
  year: number;
  allocated_days: number;
  used_days: number;
  balance_days: number;
  leave_type?: LeaveType;
}

export interface LeaveRequest {
  id: string;
  employee_id: string;
  leave_type_id: string;
  start_date: string;
  end_date: string;
  total_days: number;
  is_half_day?: boolean;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  rejection_reason?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at: string;
  leave_type?: LeaveType;
  employee?: Employee;
  leave_duration?: "first_half" | "second_half" | null;
}
export interface ResignationRevertRequest {
  id: string;
  resignation_request_id: string;
  employee_id: string;
  reason: string | null;
  status: "pending" | "approved" | "rejected";
  rejection_reason: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at: string;
}

export interface ResignationRequest {
  id: string;
  employee_id: string;
  resignation_date: string;
  notice_period_days: number| null;
  planned_last_working_date: string | null;
  reason: string;
  document_url: string;
  document_name: string;
  status: "pending" | "approved" | "rejected" |"withdrawn" | "reverted";
  rejection_reason?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  submitted_by?: string | null;
  created_at: string;
  updated_at?: string;
  employee?: Employee | null;
  revert_requests?: ResignationRevertRequest[];
}

export type SalaryComponentType =  "earning" | "deduction" | "employer_contribution";

export type CalculationType = "fixed" | "percentage_of_basic" | "percentage_of_gross" | "percentage_of_ctc" | "balance_of_ctc";

export interface SalaryComponent {
  id: string;
  name: string;
  code: string;
  type: SalaryComponentType;
  calculation_type: CalculationType;
  value: number; 
  affects_lop: boolean;
  is_active: boolean;
  is_statutory: boolean;
  description: string;
  employee_component_id?: string;
}

export interface EmployeeSalaryComponent {
  id: string;
  employee_id: string;
  salary_component_id: string;
  calculation_type: CalculationType;
  value: number;
  is_active: boolean;
  affects_lop: boolean;
  gratuity_5_year_taken: boolean;
  gratuity_5_year_taken_date?: string | null;
  gratuity_5_year_amount: number;
  gratuity_10_year_taken: boolean;
  gratuity_10_year_taken_date?: string | null;
  gratuity_10_year_amount: number;
  created_at: string;
  updated_at: string;
}

export interface PayslipBreakupItem {
  component_id: string;
  name: string;
  code: string;
  type: SalaryComponentType;
  amount: number;
}

export interface Payslip {
  id: string;
  employee_id: string;
  payroll_month: number;
  payroll_year: number;
  month_name: string;

  working_days: number;
  present_days: number;
  paid_leaves: number;
  lop_days: number;

  gross_salary: number;
  lop_deduction: number;
  total_earnings: number;
  total_deductions: number;
  net_salary: number;

  employer_pf: number;
  gratuity_provision: number;
  employer_esi: number;
  pf_admin: number;

  incentive: number;
  bonus: number;
  compensation: number;

  pf_eligible_amount: number;
  pf_deducted_amount: number;
  pf_pending_amount: number;

  esi_eligible_amount: number;
  esi_deducted_amount: number;
  esi_pending_amount: number;

  earnings_breakup: PayslipBreakupItem[];
  deductions_breakup: PayslipBreakupItem[];

  payment_status: "draft" | "processed" | "paid";
  created_at: string;

  employee?: Employee;
}

export interface DashboardStats {
  totalEmployees: number;
  activeEmployees: number;
  departmentCount: number;
  newHiresThisMonth: number;
  onNoticeCount: number;
  recentEmployees: Employee[];
}
