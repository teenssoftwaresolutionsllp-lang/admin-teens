"use client";

import { useState } from "react";
import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import PortalContentGuard from "@/components/portal/PortalContentGuard";
import type { Profile } from "@/lib/types";

export default function PortalShell({
  children,
  profile,
  employeePhotoUrl,
  employeeDesignation,
  restrictedResignedAccess = false,
  isReportingManager = false,
  isBenchManager = false,
  isProjectManager = false,
  dashboardMode = false,
}: {
  children: React.ReactNode;
  profile: Profile;
  employeePhotoUrl: string | null;
  employeeDesignation: string | null;
  restrictedResignedAccess?: boolean;
  isReportingManager?: boolean;
  isBenchManager?: boolean;
  isProjectManager?: boolean;
  dashboardMode?: boolean;
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const shellRole = dashboardMode ? profile.role : "employee";

  const headerProfile: Profile = {
    ...profile,
    role: shellRole,
    avatar_url: employeePhotoUrl ?? profile.avatar_url,
  };

  const content = (
    <div className="animate-fade-in min-h-0">{children}</div>
  );

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-slate-50 md:flex-row">
      <Sidebar
        role={shellRole}
        isReportingManager={isReportingManager}
        isBenchManager={isBenchManager}
        isProjectManager={isProjectManager}
        avatarUrl={employeePhotoUrl}
        designation={employeeDesignation}
        mobileOpen={mobileMenuOpen}
        onMobileClose={() => setMobileMenuOpen(false)}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <Header
          profile={headerProfile}
          isReportingManager={isReportingManager}
          isBenchManager={isBenchManager}
          isProjectManager={isProjectManager}
          onMenuClick={() => setMobileMenuOpen(true)}
        />
        <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {dashboardMode ? content : (
            <PortalContentGuard restrictedResignedAccess={restrictedResignedAccess}>
              {content}
            </PortalContentGuard>
          )}
        </main>
      </div>
    </div>
  );
}
