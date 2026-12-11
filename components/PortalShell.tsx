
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
}

export default function PortalShell({
  children,
  profile,
  employeePhotoUrl,
  employeeDesignation,
  restrictedResignedAccess,
  isReportingManager = false,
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
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-slate-50 md:flex-row">
      {/* Sidebar */}
      <Sidebar
        role="employee"
        isReportingManager={isReportingManager}
        avatarUrl={employeePhotoUrl}
        designation={employeeDesignation}
        restrictedResignedAccess={restrictedResignedAccess}
        mobileOpen={mobileMenuOpen}
        onMobileClose={handleMobileClose}
      />

      {/* Main content */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Common Employee / Reporting Manager Header */}
        <Header
          profile={headerProfile}
          onMenuClick={handleMenuClick}
          // title="Reporting Manager Dashboard"
        />

        {/* Page content */}
        <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="animate-fade-in min-h-0">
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
