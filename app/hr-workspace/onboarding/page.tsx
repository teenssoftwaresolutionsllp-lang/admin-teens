import JoiningCandidates from "@/components/admin/JoiningCandidates";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import {
  getGrantedPermissionKeys,
  getHrAccessContext,
  hasSpecializationAccess,
} from "@/lib/hr-permissions";
import Link from "next/link";
import { UserPlus } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function HrOnboardingPage() {
  const ctx = await getHrAccessContext();
  if (!ctx || !hasSpecializationAccess(ctx, "onboarding")) {
    return (
      <AccessDeniedCard
        title="Onboarding Access Denied"
        message="You do not have active Onboarding HR permissions."
      />
    );
  }

  const grantedPermissions = getGrantedPermissionKeys(ctx);
  const canAccessAddEmployee =
    grantedPermissions.includes("onboarding.candidates:submit") ||
    grantedPermissions.includes("onboarding.documents:view") ||
    grantedPermissions.includes("onboarding.joining:execute");

  return (
    <div className="space-y-4">
      {canAccessAddEmployee && (
        <div className="flex justify-end">
          <Link
            href="/hr-workspace/onboarding/add-employee"
            className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
          >
            <UserPlus className="h-4 w-4" />
            Add Candidate &amp; Verification Queue
          </Link>
        </div>
      )}
      <JoiningCandidates
        grantedPermissions={grantedPermissions}
        addEmployeeHref="/hr-workspace/onboarding/add-employee"
      />
    </div>
  );
}
