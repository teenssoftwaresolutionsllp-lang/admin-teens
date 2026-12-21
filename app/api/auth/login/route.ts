import { randomUUID } from "node:crypto";
import { NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase-server';

export async function POST(request: Request) {
  try {
    const { email, password } = await request.json();

    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email and password are required' },
        { status: 400 }
      );
    }

    const supabase = await createClient();

    const { data: authData, error: authError } =
      await supabase.auth.signInWithPassword({
        email,
        password,
      });

    if (authError || !authData.user) {
      return NextResponse.json(
        { error: authError?.message || 'Invalid login credentials' },
        { status: 401 }
      );
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', authData.user.id)
      .maybeSingle();

    if (profileError) {
      await supabase.auth.signOut();

      return NextResponse.json(
        { error: 'Unable to verify your account. Please contact HR.' },
        { status: 500 }
      );
    }

    const temporaryLoginStatuses = [
      'pending',
      'probation',
      'resigned',
      'laid_off',
    ];

    const { data: employee, error: employeeError } = await supabase
      .from('employees')
      .select(
        'id, status, notice_status, user_id, temporary_login_expires_at, planned_last_working_date, is_reporting_manager, is_bench_manager, is_manager, is_hr, is_payroll_hr, is_onboarding_hr, is_recruitment_hr, is_attendance_hr, is_tl'
      )
      .eq('user_id', authData.user.id)
      .maybeSingle();

    if (employeeError) {
      console.error('Employee lookup error:', employeeError);

      await supabase.auth.signOut();

      return NextResponse.json(
        { error: 'Unable to verify employee login eligibility.' },
        { status: 500 }
      );
    }

    if (employee) {
      const employeeStatus = employee.status?.trim().toLowerCase();
      const noticeStatus = employee.notice_status?.trim().toLowerCase();

      // Active employees retain permanent login access.
      if (employeeStatus === 'active') {
        // No expiry check required.
      }

      // Employees serving their notice period can log in
      // until the end of their planned last working date.
      // Supports both legacy on_notice and new resigned + notice_period.
      else if (
        employeeStatus === 'on_notice' ||
        (
          employeeStatus === 'resigned' &&
          noticeStatus === 'notice_period'
        )
      ) {
        const lastWorkingDate = employee.planned_last_working_date;

        // Interpret the planned last working date in IST.
        const expiry = lastWorkingDate
          ? new Date(`${lastWorkingDate}T23:59:59.999+05:30`)
          : null;

        if (
          !expiry ||
          Number.isNaN(expiry.getTime()) ||
          new Date() > expiry
        ) {
          await supabase.auth.signOut();

          return NextResponse.json(
            {
              error:
                'Your notice-period login access has expired. Please contact HR.',
            },
            { status: 403 }
          );
        }
      }

      // Resigned employees who completed notice or were
      // released early must use temporary login expiry.
      else if (
        employeeStatus === 'resigned' &&
        ['notice_completed', 'early_release'].includes(noticeStatus ?? '')
      ) {
        const expiry = employee.temporary_login_expires_at
          ? new Date(employee.temporary_login_expires_at)
          : null;

        if (
          !expiry ||
          Number.isNaN(expiry.getTime()) ||
          new Date() > expiry
        ) {
          await supabase.auth.signOut();

          return NextResponse.json(
            {
              error:
                'Your temporary login credentials have expired. Please contact HR.',
            },
            { status: 403 }
          );
        }
      }

      // Existing temporary login statuses.
      // Also handles legacy resigned records without a recognized notice_status.
      else if (temporaryLoginStatuses.includes(employeeStatus ?? '')) {
        const expiry = employee.temporary_login_expires_at
          ? new Date(employee.temporary_login_expires_at)
          : null;

        if (
          !expiry ||
          Number.isNaN(expiry.getTime()) ||
          new Date() > expiry
        ) {
          await supabase.auth.signOut();

          return NextResponse.json(
            {
              error:
                'Your temporary login credentials have expired. Please contact HR.',
            },
            { status: 403 }
          );
        }
      }

      // Terminated, inactive, and unsupported statuses remain blocked.
      else {
        await supabase.auth.signOut();

        return NextResponse.json(
          {
            error:
              'Your account is not currently eligible for login. Please contact HR.',
          },
          { status: 403 }
        );
      }
    }

    // Preserve existing role detection.
    const role = String(
      profile?.role ||
      authData.user.user_metadata?.role ||
      "employee"
    ).toLowerCase();

    const isReportingManager =
      role === "employee" &&
      employee?.is_reporting_manager === true;

    const hrAdmin = await createAdminClient();
    let hasPromotedHrAssignment = false;

    if (role === "employee" && employee?.id) {
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());

      const [{ data: activeAssignments }, { data: approvedPromos }] =
        await Promise.all([
          hrAdmin
            .from("hr_role_assignments")
            .select("id")
            .eq("employee_id", employee.id)
            .eq("status", "active")
            .lte("effective_from", today)
            .or(`expires_at.is.null,expires_at.gte.${today}`)
            .limit(1),
          hrAdmin
            .from("employee_promotions")
            .select("id, hr_roles")
            .eq("employee_id", employee.id)
            .in("status", ["approved", "applied"])
            .lte("effective_date", today),
        ]);

      hasPromotedHrAssignment =
        (activeAssignments?.length ?? 0) > 0 ||
        (approvedPromos ?? []).some(
          (p) => Array.isArray(p.hr_roles) && p.hr_roles.length > 0
        );
    }

    const hasWorkspaceAccess =
      role === "employee" &&
      (
        employee?.is_reporting_manager === true ||
        employee?.is_bench_manager === true ||
        employee?.is_manager === true ||
        employee?.is_hr === true ||
        employee?.is_payroll_hr === true ||
        employee?.is_onboarding_hr === true ||
        employee?.is_recruitment_hr === true ||
        employee?.is_attendance_hr === true ||
        hasPromotedHrAssignment
      );

    const mustChangePassword =
      role === "employee" &&
      profile?.must_change_password === true;

    const redirectTo = mustChangePassword
      ? "/change-password"
      : role === "employee"
        ? hasWorkspaceAccess
          ? "/workspace"
          : "/portal"
        : "/dashboard";

    const sessionRecordId = randomUUID();
    const { error: sessionRecordError } = await hrAdmin
      .from("employee_sessions")
      .insert({
        id: sessionRecordId,
        user_id: authData.user.id,
        employee_id: employee?.id ?? null,
        source: "app",
      });

    if (sessionRecordError) {
      console.error("Login session history insert failed:", sessionRecordError);
      await supabase.auth.signOut();

      return NextResponse.json(
        { error: "Unable to record your login session. Please try again." },
        { status: 500 }
      );
    }

    const response = NextResponse.json({
      user: authData.user,
      profile: profile || null,
      role,
      isReportingManager,
      hasWorkspaceAccess,
      mustChangePassword,
      redirectTo,
    });

    response.cookies.set("hrms_session_record_id", sessionRecordId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    });

    return response;
  } catch (error) {
    console.error('Login error:', error);

    return NextResponse.json(
      { error: 'An unexpected error occurred during login' },
      { status: 500 }
    );
  }
}
