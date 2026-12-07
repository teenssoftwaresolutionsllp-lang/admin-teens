import { createClient, createAdminClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";
import EmployeeForm from "@/components/EmployeeForm";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { Department, Employee, UserRole, EmployeeDocument } from "@/lib/types";

export default async function EditEmployeePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { id } = params;

  const supabase = await createClient();
  let user = null;

  try {
    const { data } = await supabase.auth.getUser();
    user = data?.user || null;
  } catch {
    // ignore
  }

  if (!user) {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      user = session?.user || null;
    } catch {
      // ignore
    }
  }

  if (!user) {
    redirect("/login");
  }

  const adminClient = await createAdminClient();

  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    redirect("/dashboard");
  }

  const role = String(profile.role || "").toLowerCase() as UserRole;

  if (!["hr", "ceo"].includes(role)) {
    redirect(`/dashboard/employees/${id}`);
  }

  const employee = await DataStore.getEmployeeById(id);

  if (!employee) {
    notFound();
  }

  // Load employee education records
  let educationRecords: {
    source_qualification_key: string;
    qualification_type: string | null;
    institution_name: string | null;
    board: string | null;
    university: string | null;
    year_of_passing: string | null;
    result_type: string | null;
    result_value: string | null;
  }[] = [];

  try {
    const { data, error } = await adminClient
      .from("employee_education")
      .select(`
        source_qualification_key,
        qualification_type,
        institution_name,
        board,
        university,
        year_of_passing,
        result_type,
        result_value
      `)
      .eq("employee_id", id);

    if (error) {
      console.error("Error loading employee education:", error);
    } else {
      educationRecords = data || [];
    }
  } catch (error) {
    console.error("Failed to load employee education:", error);
  }

  // Load employee documents
  let documents: EmployeeDocument[] = [];

  try {
    const adminClient = await createAdminClient();

    const { data, error } = await adminClient
      .from("employee_documents")
      .select("*")
      .eq("employee_id", id)
      .order("uploaded_at", { ascending: false });

    if (error) {
      console.error("Error loading employee documents:", error);
    }

    documents = data || [];
  } catch (error) {
    console.error("Failed to load employee documents:", error);
  }

  // Attach documents to employee for edit form
  const employeeWithDocuments = {
    ...employee,
    documents,
  };

  const frozenStatuses = [
    "resigned",
    "laid_off",
    "terminated",
    "inactive",
  ];

  if (frozenStatuses.includes(employee.status?.toLowerCase())) {
    redirect(`/dashboard/employees/${id}`);
  }

  const projects = await DataStore.getProjects();

  let departments: Department[] = [];

  try {
    const adminClient = await createAdminClient();

    const { data, error } = await adminClient
      .from("departments")
      .select("id, name, description, created_at")
      .order("name", { ascending: true });

    if (error) {
      console.error("Failed to load departments:", error);
    } else {
      departments = (data as Department[]) ?? [];
    }
  } catch (error) {
    console.error("Department loading failed:", error);
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <nav className="flex items-center text-xs font-semibold text-slate-400 space-x-2">
        <Link href="/dashboard" className="hover:text-indigo-600 transition-colors">Dashboard</Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <Link href="/dashboard/employees" className="hover:text-indigo-600 transition-colors">Employees</Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <Link href={`/dashboard/employees/${id}`} className="hover:text-indigo-600 transition-colors">
          {employee.first_name} {employee.last_name}
        </Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <span className="text-slate-900 font-bold">Edit Profile</span>
      </nav>

      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Edit Employee</h1>
        <p className="text-xs text-slate-500 mt-1">Update profile details and compensation for {employee.first_name} {employee.last_name}</p>
      </div>

      <EmployeeForm 
        employee={employeeWithDocuments as Employee}
        employeeEducation={educationRecords}
        departments={departments} 
        projects={projects}
        role={role} 
      />
    </div>
  );
}