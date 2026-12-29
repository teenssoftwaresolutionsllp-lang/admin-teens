import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import BenchManagerWFHRequests from "@/components/manager/BenchManagerWFHRequests";
import { CalendarCheck } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function BenchWFHPage() {
  const token = (await cookies()).get("hrms_access_token")?.value;
  if (!token || !(await verifyCognitoAccessToken(token))) redirect("/login");

  const data = await withCognitoTransaction(token, async (client, actorId) => {
    const manager = await client.query(
      `SELECT is_bench_manager FROM public.employees
       WHERE user_id = $1 LIMIT 1`, [actorId]
    );
    if (manager.rows[0]?.is_bench_manager !== true) {
      return { denied: true as const, requests: [] };
    }
    const employees = await client.query(
      `SELECT id, first_name, last_name FROM public.employees
       WHERE reporting_manager_id IS NULL
         AND COALESCE(is_reporting_manager,FALSE)=FALSE
         AND COALESCE(is_manager,FALSE)=FALSE
         AND COALESCE(is_bench_manager,FALSE)=FALSE`
    );
    const ids = employees.rows.map((e: any) => e.id);
    if (!ids.length) return { denied: false as const, requests: [] };
    const result = await client.query(
      `SELECT w.id, w.employee_id, w.request_date::text, w.reason,
              w.status, w.created_at, e.first_name, e.last_name
       FROM public.wfh_requests w
       JOIN public.employees e ON e.id = w.employee_id
       WHERE w.employee_id = ANY($1::uuid[])
       ORDER BY w.created_at DESC LIMIT 50`, [ids]
    );
    return { denied: false as const, requests: result.rows.map((w: any) => ({
      ...w, employeeName: `${w.first_name ?? ""} ${w.last_name ?? ""}`.trim() || "Employee"
    })) };
  });

  if (data.denied) redirect("/workspace");
  return <div className="space-y-6">
    <div>
      <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
        <CalendarCheck className="h-6 w-6 text-indigo-600" /> Work From Home Requests
      </h1>
      <p className="text-sm text-slate-500">Review and manage Work From Home requests for your authorized bench roster.</p>
    </div>
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <BenchManagerWFHRequests requests={data.requests} />
    </div>
  </div>;
}
