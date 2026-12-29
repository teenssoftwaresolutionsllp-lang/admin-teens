import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import BenchLeavesToggleView from "../../../components/manager/BenchLeavesToggleView";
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

function isPendingManagerLeave(l: {
  status?: string | null;
  manager_reviewed_at?: string | null;
  end_date?: string | null;
}, today: string) {
  if (l.end_date && l.end_date < today) return false;
  return !l.manager_reviewed_at &&
    ["pending", "pending_manager"].includes(String(l.status || "").trim().toLowerCase());
}

export default async function BenchLeavesAndWFHPage() {
  const token = (await cookies()).get("hrms_access_token")?.value;
  if (!token || !(await verifyCognitoAccessToken(token))) redirect("/login");

  const data = await withCognitoTransaction(token, async (client, actorId) => {
    const manager = await client.query(
      `SELECT id, is_bench_manager FROM public.employees
       WHERE user_id = $1 LIMIT 1`, [actorId]
    );
    if (manager.rows[0]?.is_bench_manager !== true) {
      return { denied: true as const, employees: [], leaves: [], wfh: [] };
    }

    const employees = await client.query(
      `SELECT id, first_name, last_name FROM public.employees
       WHERE reporting_manager_id IS NULL
         AND COALESCE(is_reporting_manager,FALSE)=FALSE
         AND COALESCE(is_manager,FALSE)=FALSE
         AND COALESCE(is_bench_manager,FALSE)=FALSE`
    );
    const ids = employees.rows.map((e: any) => e.id);
    if (!ids.length) return { denied: false as const, employees: employees.rows, leaves: [], wfh: [] };

    const [leaveResult, wfhResult] = await Promise.all([
      client.query(
        `SELECT id, employee_id, start_date::text, end_date::text,
                total_days, status, manager_reviewed_at, created_at
         FROM public.leave_requests WHERE employee_id = ANY($1::uuid[])
         ORDER BY created_at DESC LIMIT 50`, [ids]
      ),
      client.query(
        `SELECT id, employee_id, request_date::text, reason, status, created_at
         FROM public.wfh_requests WHERE employee_id = ANY($1::uuid[])
         ORDER BY created_at DESC LIMIT 50`, [ids]
      )
    ]);
    return { denied: false as const, employees: employees.rows,
      leaves: leaveResult.rows, wfh: wfhResult.rows };
  });

  if (data.denied) redirect("/workspace");

  const names = new Map(data.employees.map((e: any) => [
    e.id, `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() || "Employee"
  ]));
  const today = getTodayIndia();
  const allLeaves = data.leaves.map((l: any) => ({
    ...l,
    status: !l.manager_reviewed_at &&
      ["pending", "pending_manager"].includes(String(l.status || "").toLowerCase()) &&
      l.end_date && l.end_date < today ? "expired" : l.status,
    employeeName: names.get(l.employee_id) || "Employee"
  }));
  const pendingLeaves = allLeaves.filter((l: any) => isPendingManagerLeave(l, today));
  const historyLeaves = allLeaves.filter((l: any) => !isPendingManagerLeave(l, today));
  const wfhRequests = data.wfh.map((w: any) => ({
    ...w, employeeName: names.get(w.employee_id) || "Employee"
  }));

  return <div className="space-y-6">
    <div>
      <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
        <Plane className="h-6 w-6 text-indigo-600" /> Leave & Work From Home
      </h1>
      <p className="text-sm text-slate-500">Review pending requests and track leave and WFH history for your authorized bench roster.</p>
    </div>
    <BenchLeavesToggleView pendingLeaves={pendingLeaves} historyLeaves={historyLeaves} />
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <CalendarCheck className="h-4 w-4 text-indigo-600" />
        <h2 className="text-sm font-semibold text-slate-900">Work From Home Requests & History</h2>
      </div>
      <BenchManagerWFHRequests requests={wfhRequests} />
    </section>
  </div>;
}
