import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import { EmployeeFilterProvider } from "@/components/dashboard/EmployeeFilterProvider";
import { Profile, UserRole } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (
    !accessToken ||
    !(await verifyCognitoAccessToken(accessToken))
  ) {
    redirect("/login");
  }

  const result = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query<{
        id: string;
        email: string | null;
        full_name: string | null;
        role: string | null;
        avatar_url: string | null;
        created_at: Date | string;
        updated_at: Date | string;
      }>(
        `SELECT
           id::text,
           email,
           full_name,
           role,
           avatar_url,
           created_at,
           updated_at
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId]
      );

      const row = profileResult.rows[0];

      if (!row) {
        throw new Error(
          "Authenticated Cognito user has no matching HRMS profile."
        );
      }

      const normalizedRole = String(row.role || "").toLowerCase();

      if (!["ceo", "hr", "employee"].includes(normalizedRole)) {
        throw new Error("HRMS profile has an invalid or missing role.");
      }

      const profile: Profile = {
        id: row.id,
        email: row.email || "",
        full_name:
          row.full_name ||
          row.email?.split("@")[0] ||
          "User",
        role: normalizedRole as UserRole,
        avatar_url: row.avatar_url,
        created_at:
          row.created_at instanceof Date
            ? row.created_at.toISOString()
            : String(row.created_at),
        updated_at:
          row.updated_at instanceof Date
            ? row.updated_at.toISOString()
            : String(row.updated_at),
      };

      const employeeResult = await client.query<{
        designation: string | null;
      }>(
        `SELECT designation
         FROM public.employees
         WHERE user_id = $1
         LIMIT 1`,
        [actorId]
      );

      let employeeDesignation =
        employeeResult.rows[0]?.designation ?? null;

      if (!employeeDesignation && profile.email) {
        const employeeEmailResult = await client.query<{
          designation: string | null;
        }>(
          `SELECT designation
           FROM public.employees
           WHERE email = $1
           LIMIT 1`,
          [profile.email]
        );

        employeeDesignation =
          employeeEmailResult.rows[0]?.designation ?? null;
      }

      return {
        profile,
        employeeDesignation,
      };
    }
  );

  if (result.profile.role === "employee") {
    redirect("/portal");
  }

  return (
    <EmployeeFilterProvider>
      <div className="flex h-screen min-h-0 flex-col overflow-hidden bg-slate-50 md:flex-row">
        <div className="hidden md:block">
          <Sidebar
            role={result.profile.role}
            designation={result.employeeDesignation}
          />
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <Header profile={result.profile} />

          <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="animate-fade-in min-h-0">
              {children}
            </div>
          </main>
        </div>
      </div>
    </EmployeeFilterProvider>
  );
}
