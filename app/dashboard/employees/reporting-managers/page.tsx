import { redirect } from "next/navigation";
import { createAdminClient, createClient } from "@/lib/supabase-server";
import ReportingManagerAssignments, {
  type AssignmentEmployee,
  type AssignmentOption,
} from "@/components/admin/ReportingManagerAssignments";

export const dynamic = "force-dynamic";

export default async function ReportingManagersPage() {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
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

  const role = String(profile.role || "").toLowerCase();

  if (!["hr", "ceo"].includes(role)) {
    redirect("/dashboard");
  }

  const [employeesRes, departmentsRes, projectsRes] = await Promise.all([
    adminClient
      .from("employees")
      .select(
        "id, user_id, employee_id, first_name, last_name, email, designation, status, department_id, project_id, reporting_manager_id, reporting_manager, is_reporting_manager, is_bench_manager, is_manager, profile_photo_url"
      )
      .order("first_name", { ascending: true }),
    adminClient
      .from("departments")
      .select("id, name")
      .order("name", { ascending: true }),
    adminClient
      .from("projects")
      .select("id, name")
      .order("name", { ascending: true }),
  ]);

  if (employeesRes.error) {
    throw new Error(
      `Failed to load employees for reporting manager assignment: ${employeesRes.error.message}`
    );
  }

  if (departmentsRes.error) {
    throw new Error(
      `Failed to load departments: ${departmentsRes.error.message}`
    );
  }

  if (projectsRes.error) {
    throw new Error(
      `Failed to load projects: ${projectsRes.error.message}`
    );
  }

  return (
    <div className="flex-1 p-2 sm:p-4">
      <ReportingManagerAssignments
        initialEmployees={(employeesRes.data ?? []) as AssignmentEmployee[]}
        departments={(departmentsRes.data ?? []) as AssignmentOption[]}
        projects={(projectsRes.data ?? []) as AssignmentOption[]}
      />
    </div>
  );
}
