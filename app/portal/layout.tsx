import {
  createAdminClient,
  createClient,
} from "@/lib/supabase-server";

import { redirect } from "next/navigation";
import type { Profile, UserRole } from "@/lib/types";

import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import { EmployeeFilterProvider } from "@/components/dashboard/EmployeeFilterProvider";
import PortalContentGuard from "@/components/portal/PortalContentGuard";

export const dynamic = "force-dynamic";

// Get today's date using India timezone
function getIndiaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// Add calendar days to a date
function addDays(dateString: string, days: number): string {
  const date = new Date(`${dateString.slice(0, 10)}T00:00:00.000Z`);

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}

// Check resigned employee restricted access
function hasRestrictedResignedAccess(employee: {
  status?: string | null;
  notice_status?: string | null;
  exit_date?: string | null;
  early_release_date?: string | null;
} | null): boolean {
  if (!employee) return false;

  const status = employee.status?.trim().toLowerCase();
  const noticeStatus = employee.notice_status?.trim().toLowerCase();

  if (
    status !== "resigned" ||
    !["notice_completed", "early_release"].includes(noticeStatus || "")
  ) {
    return false;
  }

  const lastWorkingDate =
    noticeStatus === "early_release"
      ? employee.early_release_date || employee.exit_date
      : employee.exit_date;

  if (!lastWorkingDate) return false;

  const normalizedDate = lastWorkingDate.slice(0, 10);
  const today = getIndiaToday();
  const accessEndDate = addDays(normalizedDate, 45);

  return today >= normalizedDate && today <= accessEndDate;
}

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Authenticate user
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

  // Fetch profile
  const { data: dbProfile, error: profileError } =
    await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

  if (profileError) {
    throw new Error(
      `Unable to load employee profile: ${profileError.message}`
    );
  }

  const employeeRole: UserRole = "employee";

  const profile: Profile = {
    id: user.id,
    email: user.email || "",
    full_name:
      dbProfile?.full_name ||
      user.user_metadata?.full_name ||
      "Employee",
    role: employeeRole,
    avatar_url: dbProfile?.avatar_url ?? null,
    created_at: dbProfile?.created_at ?? user.created_at,
    updated_at: dbProfile?.updated_at ?? user.created_at,
  };

  // Create admin client
  const adminClient = await createAdminClient();

  // Fetch employee using authenticated user ID
  const { data: employeeByUserId, error: userLookupError } =
    await adminClient
      .from("employees")
      .select(`
        profile_photo_url,
        designation,
        status,
        notice_status,
        exit_date,
        early_release_date
      `)
      .eq("user_id", user.id)
      .maybeSingle();

  if (userLookupError) {
    throw new Error(
      `Unable to load employee details: ${userLookupError.message}`
    );
  }

  let employee = employeeByUserId;

  // Fallback to email lookup
  if (!employee && user.email) {
    const { data: employeeByEmail, error: emailLookupError } =
      await adminClient
        .from("employees")
        .select(`
          profile_photo_url,
          designation,
          status,
          notice_status,
          exit_date,
          early_release_date
        `)
        .eq("email", user.email)
        .maybeSingle();

    if (emailLookupError) {
      throw new Error(
        `Unable to load employee details by email: ${emailLookupError.message}`
      );
    }

    employee = employeeByEmail;
  }

  // Employee details
  const employeePhotoUrl = employee?.profile_photo_url ?? null;
  const employeeDesignation = employee?.designation ?? null;

  // Check restricted resigned access
  const restrictedResignedAccess =
    hasRestrictedResignedAccess(employee);

  return (
    <EmployeeFilterProvider>
      <div className="flex h-screen flex-col overflow-hidden bg-slate-50 md:flex-row">
        {/* Sidebar */}
        <div className="hidden md:block">
          <Sidebar
            role={employeeRole}
            avatarUrl={employeePhotoUrl}
            designation={employeeDesignation}
            restrictedResignedAccess={restrictedResignedAccess}
          />
        </div>

        {/* Main content */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <Header
            profile={{
              ...profile,
              role: employeeRole,
              avatar_url:
                employeePhotoUrl ?? profile.avatar_url,
            }}
          />

          <main className="flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="animate-fade-in h-full">
              <PortalContentGuard
                restrictedResignedAccess={restrictedResignedAccess}
              >
                {children}
              </PortalContentGuard>
            </div>
          </main>
        </div>
      </div>
    </EmployeeFilterProvider>
  );
}