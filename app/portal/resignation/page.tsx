import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import ResignationForm from "@/components/portal/ResignationForm";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function ResignationPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken) {
    redirect("/login");
  }

  const claims = await verifyCognitoAccessToken(accessToken);

  if (!claims) {
    redirect("/login");
  }

  const employee = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const result = await client.query(
        `
          SELECT id
          FROM public.employees
          WHERE user_id = $1
          LIMIT 1
        `,
        [actorId]
      );

      return result.rows[0] as { id: string } | undefined;
    }
  );

  if (!employee) {
    return (
      <div className="p-6">
        <h1 className="text-xl font-semibold">My Resignation</h1>
        <p className="mt-2 text-sm text-gray-600">
          No employee record is linked to your account. Please contact HR.
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6">
      <h1 className="mb-2 text-2xl font-bold">My Resignation</h1>
      <p className="mb-6 text-sm text-gray-600">
        Submit your resignation and track its approval status.
      </p>

      <ResignationForm employeeId={employee.id} />
    </div>
  );
}
