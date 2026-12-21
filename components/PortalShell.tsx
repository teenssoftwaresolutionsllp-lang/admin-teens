"use client";

import { useCallback, useState } from "react";
import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import PortalContentGuard from "@/components/portal/PortalContentGuard";
import type { Profile } from "@/lib/types";

interface PortalShellProps {
  children: React.ReactNode;
  profile: Profile;
  employeePhotoUrl: string | null;
  employeeDesignation: string | null;
  restrictedResignedAccess: boolean;
  isReportingManager?: boolean;
  isBenchManager?: boolean;
  isManager?: boolean;
  isHR?: boolean;
}

export default function PortalShell({
  children,
  profile,
  employeePhotoUrl,
  employeeDesignation,
  restrictedResignedAccess,
  isReportingManager = false,
  isBenchManager = false,
  isManager = false,
  isHR = false,
}: PortalShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleMobileClose = useCallback(() => {
    setMobileMenuOpen(false);
  }, []);

  const handleMenuClick = useCallback(() => {
    setMobileMenuOpen(true);
  }, []);

  const headerProfile: Profile = {
    ...profile,
    role: "employee",
    avatar_url: employeePhotoUrl ?? profile.avatar_url,
  };

  return (
    <div className="portal-shell flex h-dvh min-h-0 w-full min-w-0 flex-col overflow-hidden bg-slate-50 md:flex-row">
      <Sidebar
        role="employee"
        isReportingManager={isReportingManager}
        isBenchManager={isBenchManager}
        isManager={isManager}
        isHR={isHR}
        avatarUrl={employeePhotoUrl}
        designation={employeeDesignation}
        restrictedResignedAccess={restrictedResignedAccess}
        mobileOpen={mobileMenuOpen}
        onMobileClose={handleMobileClose}
      />

      <div className="portal-main-content flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="w-full min-w-0 shrink-0">
          <Header
            profile={headerProfile}
            onMenuClick={handleMenuClick}
          />
        </div>

        <main className="portal-page-content min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain">
          <div className="animate-fade-in min-h-full w-full min-w-0 p-3 sm:p-4 lg:p-6">
            <PortalContentGuard
              restrictedResignedAccess={restrictedResignedAccess}
            >
              {children}
            </PortalContentGuard>
          </div>
        </main>
      </div>
    </div>
  );
}
