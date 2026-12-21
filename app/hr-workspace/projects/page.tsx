import { createAdminClient } from "@/lib/supabase-server";
import { DataStore } from "@/lib/data-store";
import CompanyEventsManager from "@/components/admin/CompanyEventsManager";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import {
  getAllowedDepartmentIds,
  getHrAccessContext,
  hasPermission,
} from "@/lib/hr-permissions";

export const dynamic = "force-dynamic";

export default async function HrProjectsPage() {
  const ctx = await getHrAccessContext();
  if (!ctx || !hasPermission(ctx, "events.calendar", "view")) {
    return (
      <AccessDeniedCard
        title="Company Events & Announcements Access Denied"
        message="You do not have active HR permissions to view Company Events & Announcements."
      />
    );
  }

  const allowedDepartmentIds = getAllowedDepartmentIds(
    ctx,
    "events.calendar",
    "view"
  );

  const admin = await createAdminClient();

  const [allEmployees, departmentsResult] = await Promise.all([
    DataStore.getEmployees(),
    admin.from("departments").select("id, name").order("name"),
  ]);

  const scopedEmployees =
    allowedDepartmentIds === null
      ? allEmployees
      : allEmployees.filter(
          (emp) =>
            emp.department_id && allowedDepartmentIds.includes(emp.department_id)
        );

  const scopedDepartments =
    allowedDepartmentIds === null
      ? (departmentsResult.data ?? [])
      : (departmentsResult.data ?? []).filter((d) =>
          allowedDepartmentIds.includes(d.id)
        );

  return (
    <CompanyEventsManager
      employees={scopedEmployees}
      departments={scopedDepartments}
    />
  );
}
