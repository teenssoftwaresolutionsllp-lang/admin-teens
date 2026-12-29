import { createClient, createAdminClient } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import BenchLeavesToggleView from "@/components/manager/BenchLeavesToggleView";
import BenchManagerWFHRequests from "@/components/manager/BenchManagerWFHRequests";
import { Plane, CalendarCheck } from "lucide-react";

export const dynamic = "force-dynamic";

function getTodayIndia() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function isPendingManagerLeave(
  l: {
    status?: string | null;
    manager_reviewed_at?: string | null;
    end_date?: string | null;
  },
  today: string
) {
  if (l.end_date && l.end_date < today) return false;
  return (
    !l.manager_reviewed_at &&
    ["pending", "pending_manager"].includes(
      String(l.status || "").trim().toLowerCase()
    )
  );
}

export default async function BenchLeavesAndWFHPage() {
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

  const [{ data: leaves }, { data: wfhData }] =
    empIds.length > 0
      ? await Promise.all([
          admin
            .from("leave_requests")
            .select(
              "id, employee_id, start_date, end_date, total_days, status, manager_reviewed_at, created_at"
            )
            .in("employee_id", empIds)
            .order("created_at", { ascending: false })
            .limit(50),
          admin
            .from("wfh_requests")
            .select("id, employee_id, request_date, reason, status, created_at")
            .in("employee_id", empIds)
            .order("created_at", { ascending: false })
            .limit(50),
        ])
      : [{ data: [] }, { data: [] }];

  const today = getTodayIndia();
  const allLeaves = (leaves || []).map((l) => {
    const isExpired =
      !l.manager_reviewed_at &&
      ["pending", "pending_manager"].includes(
        String(l.status || "").trim().toLowerCase()
      ) &&
      Boolean(l.end_date && l.end_date < today);
    return {
      ...l,
      status: isExpired ? "expired" : l.status,
      employeeName: nameMap.get(l.employee_id) || "Employee",
    };
  });
  const pendingLeaves = allLeaves.filter((l) => isPendingManagerLeave(l, today));
  const historyLeaves = allLeaves.filter((l) => !isPendingManagerLeave(l, today));

  const wfhRequests = (wfhData || []).map((w) => ({
    ...w,
    employeeName: nameMap.get(w.employee_id) || "Employee",
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <Plane className="h-6 w-6 text-indigo-600" />
          Leave & Work From Home
        </h1>
        <p className="text-sm text-slate-500">
          Review pending requests and track Leave & WFH history for your authorized bench roster.
        </p>
      </div>

      {/* Leave Requests with Pending / History Toggle */}
      <BenchLeavesToggleView
        pendingLeaves={pendingLeaves}
        historyLeaves={historyLeaves}
      />

      {/* Work From Home Requests & History */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center gap-2">
          <CalendarCheck className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-semibold text-slate-900">
            Work From Home Requests & History
          </h2>
        </div>
        <BenchManagerWFHRequests requests={wfhRequests} />
      </section>
    </div>
  );
}
