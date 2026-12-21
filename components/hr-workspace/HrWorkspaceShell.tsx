"use client";

import { Suspense, useCallback, useState } from "react";
import Header from "@/components/Header";
import { EmployeeFilterProvider } from "@/components/dashboard/EmployeeFilterProvider";
import HrWorkspaceSidebar from "./HrWorkspaceSidebar";
import type { Profile } from "@/lib/types";

interface Props {
  children: React.ReactNode;
  profile: Profile;
  grantedPermissions: string[];
  scopeSummary: string;
}

export default function HrWorkspaceShell({
  children,
  profile,
  grantedPermissions,
  scopeSummary,
}: Props) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleMobileClose = useCallback(() => {
    setMobileMenuOpen(false);
  }, []);

  const handleMenuClick = useCallback(() => {
    setMobileMenuOpen(true);
  }, []);

  return (
    <EmployeeFilterProvider>
      <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-slate-50 md:flex-row">
        <Suspense fallback={<div className="hidden w-[256px] shrink-0 bg-slate-900 md:block" />}>
          <HrWorkspaceSidebar
            grantedPermissions={grantedPermissions}
            scopeSummary={scopeSummary}
            mobileOpen={mobileMenuOpen}
            onMobileClose={handleMobileClose}
          />
        </Suspense>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <Header profile={profile} onMenuClick={handleMenuClick} />

          <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="min-h-0">{children}</div>
          </main>
        </div>
      </div>
    </EmployeeFilterProvider>
  );
}
