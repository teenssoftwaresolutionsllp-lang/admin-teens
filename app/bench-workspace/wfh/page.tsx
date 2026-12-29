import { createClient, createAdminClient } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import BenchManagerWFHRequests from "@/components/manager/BenchManagerWFHRequests";
import { CalendarCheck } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function BenchWFHPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const admin = await createAdminClient();
  const { data: manager } = await admin
    .from("employees")
    .select("id, is_bench_manager")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!manager || manager.is_bench_manager !== true) redirect("/portal");

  const { data: employees } = await admin
    .from("employees")
    .select("id, first_name, last_name")
    .or(
      `reporting_manager_id.is.null,reporting_manager_id.eq.${manager.id}`
    )
    .or("is_reporting_manager.is.null,is_reporting_manager.eq.false")
    .or("is_manager.is.null,is_manager.eq.false")
    .or("is_bench_manager.is.null,is_bench_manager.eq.false");

  const empIds = (employees || []).map((e) => e.id);
  const nameMap = new Map(
    (employees || []).map((e) => [
      e.id,
      `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() || "Employee",
    ])
  );

  const { data: wfhData } =
    empIds.length > 0
      ? await admin
          .from("wfh_requests")
          .select("id, employee_id, request_date, reason, status, created_at")
          .in("employee_id", empIds)
          .order("created_at", { ascending: false })
          .limit(50)
      : { data: [] };

  const wfhRequests = (wfhData || []).map((w) => ({
    ...w,
    employeeName: nameMap.get(w.employee_id) || "Employee",
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <CalendarCheck className="h-6 w-6 text-indigo-600" />
          Work From Home Requests
        </h1>
        <p className="text-sm text-slate-500">
          Review and manage Work From Home requests for your authorized bench roster.
        </p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <BenchManagerWFHRequests requests={wfhRequests} />
      </div>
    </div>
  );
}
