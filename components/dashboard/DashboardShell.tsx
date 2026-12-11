"use client";

import { useCallback,useState } from "react";
import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import { EmployeeFilterProvider } from "@/components/dashboard/EmployeeFilterProvider";
import type { Profile } from "@/lib/types";

interface DashboardShellProps {
  children: React.ReactNode;
  profile: Profile;
  employeeDesignation: string | null;
}

export default function DashboardShell({
  children,
  profile,
  employeeDesignation,
}: DashboardShellProps) {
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
        <Sidebar
          role={profile.role}
          designation={employeeDesignation}
          mobileOpen={mobileMenuOpen}
          onMobileClose={handleMobileClose}
        />

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <Header
            profile={profile}
            onMenuClick={handleMenuClick}
          />

          <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="animate-fade-in min-h-0">{children}</div>
          </main>
        </div>
      </div>
    </EmployeeFilterProvider>
  );
}
