import { createClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";
import PromotionsTabsClient from "../../../components/admin/PromotionsTabsClient";
import { redirect } from "next/navigation";

export default async function PromotionsPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  const role = String(profile?.role ?? "").toLowerCase();

  if (role !== "hr" && role !== "ceo") {
    redirect("/dashboard");
  }

  const allEmployees = await DataStore.getEmployees(false);

  const employees = allEmployees
    .filter(
      (employee) =>
        String(employee.status ?? "").toLowerCase() === "active"
    )
    .map((employee) => ({
      id: employee.id,
      employee_id: employee.employee_id,
      first_name: employee.first_name,
      last_name: employee.last_name,
      email: employee.email ?? null,
      designation: employee.designation ?? null,
      department: employee.department?.name ?? null,
      salary: employee.salary ?? null,
    }));

  return (
    <PromotionsTabsClient
      role={role as "hr" | "ceo"}
      employees={employees}
    />
  );
}
