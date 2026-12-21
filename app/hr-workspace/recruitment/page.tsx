import {
  getGrantedPermissionKeys,
  getHrAccessContext,
  hasSpecializationAccess,
} from "@/lib/hr-permissions";
import AccessDeniedCard from "@/components/hr-workspace/AccessDeniedCard";
import RecruitmentWorkspaceClient from "@/components/hr-workspace/RecruitmentWorkspaceClient";

export const dynamic = "force-dynamic";

export default async function HrRecruitmentPage() {
  const ctx = await getHrAccessContext();
  if (!ctx || !hasSpecializationAccess(ctx, "recruitment")) {
    return (
      <AccessDeniedCard
        title="Recruitment Access Denied"
        message="You do not have active Recruitment HR permissions."
      />
    );
  }

  return (
    <RecruitmentWorkspaceClient
      grantedPermissions={getGrantedPermissionKeys(ctx)}
    />
  );
}
