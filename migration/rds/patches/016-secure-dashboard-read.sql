BEGIN;

-- ------------------------------------------------------------
-- 1. Validate the restricted dashboard function-owner role.
-- ------------------------------------------------------------

DO $validation$
DECLARE
    v_role record;
    v_table text;
    v_required_tables text[] := ARRAY[
        'profiles',
        'employees',
        'departments',
        'holidays',
        'attendance_logs',
        'profile_change_requests',
        'leave_requests',
        'leave_types',
        'attendance_regularizations',
        'projects',
        'payslips'
    ];
BEGIN
    SELECT
        rolcanlogin,
        rolsuper,
        rolcreatedb,
        rolcreaterole,
        rolinherit,
        rolbypassrls
    INTO v_role
    FROM pg_roles
    WHERE rolname = 'hrms_dashboard_fn_owner';

    IF NOT FOUND
       OR v_role.rolcanlogin
       OR v_role.rolsuper
       OR v_role.rolcreatedb
       OR v_role.rolcreaterole
       OR v_role.rolinherit
       OR v_role.rolbypassrls THEN
        RAISE EXCEPTION
            'hrms_dashboard_fn_owner is missing or has unsafe role attributes.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app_login'
    ) THEN
        RAISE EXCEPTION 'hrms_app_login role does not exist.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app'
    ) THEN
        RAISE EXCEPTION 'hrms_app role does not exist.';
    END IF;

    IF pg_has_role(
        'hrms_app_login',
        'hrms_dashboard_fn_owner',
        'MEMBER'
    ) OR pg_has_role(
        'hrms_app',
        'hrms_dashboard_fn_owner',
        'MEMBER'
    ) THEN
        RAISE EXCEPTION
            'Application login roles must not inherit dashboard function-owner privileges.';
    END IF;

    FOREACH v_table IN ARRAY v_required_tables
    LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public'
              AND c.relname = v_table
              AND c.relkind IN ('r', 'p')
              AND c.relrowsecurity
              AND NOT c.relforcerowsecurity
        ) THEN
            RAISE EXCEPTION
                'Required dashboard table public.% is missing or has unexpected RLS settings.',
                v_table;
        END IF;
    END LOOP;
END;
$validation$;

-- ------------------------------------------------------------
-- 2. Grant schema and verified-identity function access.
-- ------------------------------------------------------------

-- Allow the database administrator to transfer function ownership
-- to this dedicated NOLOGIN role during migration installation.
GRANT hrms_dashboard_fn_owner TO postgres;

-- The function owner needs schema access and permission to resolve
-- the signed Cognito identity to the existing HRMS profile UUID.
GRANT USAGE ON SCHEMA public TO hrms_dashboard_fn_owner;

GRANT EXECUTE ON FUNCTION public.app_current_actor_id()
TO hrms_dashboard_fn_owner;

-- ------------------------------------------------------------
-- 3. Grant only the dashboard columns required for read access.
-- ------------------------------------------------------------

-- Current authenticated profile.
GRANT SELECT (id, role, full_name)
ON public.profiles
TO hrms_dashboard_fn_owner;

-- Employee dashboard cards, charts, and widgets.
GRANT SELECT (
    id,
    employee_id,
    first_name,
    last_name,
    department_id,
    designation,
    joining_date,
    probation_end_date,
    confirmation_date,
    profile_photo_url,
    status,
    created_at,
    notice_status
)
ON public.employees
TO hrms_dashboard_fn_owner;

-- Department names and IDs.
GRANT SELECT (id, name)
ON public.departments
TO hrms_dashboard_fn_owner;

-- Holiday calendar display.
GRANT SELECT (
    id,
    calendar_id,
    holiday_date,
    title,
    is_optional,
    is_working_day,
    holiday_type,
    scope,
    project_id,
    reason,
    status
)
ON public.holidays
TO hrms_dashboard_fn_owner;

-- Attendance summary.
GRANT SELECT (employee_id, attendance_date, work_mode, status)
ON public.attendance_logs
TO hrms_dashboard_fn_owner;

-- HR pending-action counts.
GRANT SELECT (status)
ON public.profile_change_requests
TO hrms_dashboard_fn_owner;

GRANT SELECT (
    id,
    employee_id,
    leave_type_id,
    start_date,
    end_date,
    total_days,
    is_half_day,
    status,
    created_at
)
ON public.leave_requests
TO hrms_dashboard_fn_owner;

GRANT SELECT (id, name, code)
ON public.leave_types
TO hrms_dashboard_fn_owner;

GRANT SELECT (status)
ON public.attendance_regularizations
TO hrms_dashboard_fn_owner;

-- CEO-only dashboard summaries.
GRANT SELECT (id)
ON public.projects
TO hrms_dashboard_fn_owner;

GRANT SELECT (payroll_month, payroll_year, net_salary)
ON public.payslips
TO hrms_dashboard_fn_owner;

-- 4 Dedicated SELECT policies for the dashboard function owner.
-- The function owner can read only the rows permitted by the
-- signed Cognito identity's mapped HRMS profile role.

CREATE POLICY hrms_dashboard_read_own_profile
ON public.profiles
FOR SELECT
TO hrms_dashboard_fn_owner
USING (id = public.app_current_actor_id());

CREATE POLICY hrms_dashboard_read_employees
ON public.employees
FOR SELECT
TO hrms_dashboard_fn_owner
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = public.app_current_actor_id()
          AND p.role IN ('hr', 'ceo')
    )
);

CREATE POLICY hrms_dashboard_read_departments
ON public.departments
FOR SELECT
TO hrms_dashboard_fn_owner
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = public.app_current_actor_id()
          AND p.role IN ('hr', 'ceo')
    )
);

CREATE POLICY hrms_dashboard_read_holidays
ON public.holidays
FOR SELECT
TO hrms_dashboard_fn_owner
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = public.app_current_actor_id()
          AND p.role IN ('hr', 'ceo')
    )
);

CREATE POLICY hrms_dashboard_read_attendance
ON public.attendance_logs
FOR SELECT
TO hrms_dashboard_fn_owner
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = public.app_current_actor_id()
          AND p.role IN ('hr', 'ceo')
    )
);

CREATE POLICY hrms_dashboard_read_profile_changes
ON public.profile_change_requests
FOR SELECT
TO hrms_dashboard_fn_owner
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = public.app_current_actor_id()
          AND p.role = 'hr'
    )
);

CREATE POLICY hrms_dashboard_read_leave_requests
ON public.leave_requests
FOR SELECT
TO hrms_dashboard_fn_owner
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = public.app_current_actor_id()
          AND p.role = 'hr'
    )
);

CREATE POLICY hrms_dashboard_read_leave_types
ON public.leave_types
FOR SELECT
TO hrms_dashboard_fn_owner
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = public.app_current_actor_id()
          AND p.role IN ('hr', 'ceo')
    )
);

CREATE POLICY hrms_dashboard_read_attendance_regularizations
ON public.attendance_regularizations
FOR SELECT
TO hrms_dashboard_fn_owner
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = public.app_current_actor_id()
          AND p.role = 'hr'
    )
);

CREATE POLICY hrms_dashboard_read_projects
ON public.projects
FOR SELECT
TO hrms_dashboard_fn_owner
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = public.app_current_actor_id()
          AND p.role = 'ceo'
    )
);

CREATE POLICY hrms_dashboard_read_payslips
ON public.payslips
FOR SELECT
TO hrms_dashboard_fn_owner
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = public.app_current_actor_id()
          AND p.role = 'ceo'
    )
);



-- ------------------------------------------------------------
-- 5. Secure, read-only dashboard data function.
-- ------------------------------------------------------------

CREATE FUNCTION public.get_dashboard_read_data(
    p_attendance_date date,
    p_today_india date,
    p_payroll_month integer,
    p_payroll_year integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $dashboard$
DECLARE
    v_actor_id uuid;
    v_role text;
    v_profile jsonb;
    v_employees jsonb;
    v_attendance jsonb;
    v_holidays jsonb;
    v_profile_requests jsonb := '[]'::jsonb;
    v_leave_requests jsonb := '[]'::jsonb;
    v_regularizations jsonb := '[]'::jsonb;
    v_projects jsonb := '[]'::jsonb;
    v_monthly_payroll_total numeric := 0;
BEGIN
    -- The dedicated dashboard login is mandatory.
    IF session_user <> 'hrms_app_login' THEN
        RAISE EXCEPTION 'Dashboard function may only be called by the dashboard login.';
    END IF;

    IF p_attendance_date IS NULL
       OR p_today_india IS NULL
       OR p_payroll_month NOT BETWEEN 1 AND 12
       OR p_payroll_year NOT BETWEEN 2000 AND 2100 THEN
        RAISE EXCEPTION 'Invalid dashboard date or payroll period.';
    END IF;

    -- Resolve the signed Cognito identity to its existing HRMS profile.
    v_actor_id := public.app_current_actor_id();

    SELECT p.role
    INTO v_role
    FROM public.profiles AS p
    WHERE p.id = v_actor_id;

    IF v_role IS NULL OR v_role NOT IN ('hr', 'ceo') THEN
        RAISE EXCEPTION 'This profile is not authorized for the HR dashboard.';
    END IF;

    SELECT jsonb_build_object(
        'role', p.role,
        'full_name', p.full_name
    )
    INTO v_profile
    FROM public.profiles AS p
    WHERE p.id = v_actor_id;

    -- Shared dashboard employee data. Do not select sensitive columns.
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', e.id,
                'employee_id', e.employee_id,
                'first_name', e.first_name,
                'last_name', e.last_name,
                'department_id', e.department_id,
                'designation', e.designation,
                'joining_date', e.joining_date,
                'probation_end_date', e.probation_end_date,
                'confirmation_date', e.confirmation_date,
                'profile_photo_url', e.profile_photo_url,
                'status', e.status,
                'notice_status', e.notice_status,
                'department',
                    CASE
                        WHEN d.id IS NULL THEN NULL
                        ELSE jsonb_build_object('id', d.id, 'name', d.name)
                    END
            )
            ORDER BY e.created_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_employees
    FROM public.employees AS e
    LEFT JOIN public.departments AS d ON d.id = e.department_id;

    -- Attendance rows for the selected date; the page retains its
    -- existing employee deduplication and WFH-precedence calculations.
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'employee_id', a.employee_id,
                'work_mode', a.work_mode,
                'status', a.status
            )
        ),
        '[]'::jsonb
    )
    INTO v_attendance
    FROM public.attendance_logs AS a
    WHERE a.attendance_date = p_attendance_date;

    -- Upcoming active non-working holidays.
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', h.id,
                'holiday_date', h.holiday_date,
                'title', h.title,
                'holiday_type', h.holiday_type,
                'scope', h.scope,
                'reason', h.reason,
                'project_id', h.project_id,
                'status', h.status,
                'is_working_day', h.is_working_day,
                'is_optional', h.is_optional
            )
            ORDER BY h.holiday_date ASC
        ),
        '[]'::jsonb
    )
    INTO v_holidays
    FROM (
        SELECT
            id, calendar_id, holiday_date, title, is_optional,
            is_working_day, holiday_type, scope, project_id, reason, status
        FROM public.holidays
        WHERE holiday_date >= p_today_india
          AND status = 'active'
          AND is_working_day = false
        ORDER BY holiday_date ASC
        LIMIT 100
    ) AS h;

    IF v_role = 'hr' THEN
        SELECT COALESCE(
            jsonb_agg(jsonb_build_object('status', r.status)),
            '[]'::jsonb
        )
        INTO v_profile_requests
        FROM public.profile_change_requests AS r;

        SELECT COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'id', lr.id,
                    'employee_id', lr.employee_id,
                    'leave_type_id', lr.leave_type_id,
                    'start_date', lr.start_date,
                    'end_date', lr.end_date,
                    'total_days', lr.total_days,
                    'is_half_day', lr.is_half_day,
                    'status', lr.status,
                    'created_at', lr.created_at,
                    'employee',
                        CASE
                            WHEN e.id IS NULL THEN NULL
                            ELSE jsonb_build_object(
                                'id', e.id,
                                'employee_id', e.employee_id,
                                'first_name', e.first_name,
                                'last_name', e.last_name,
                                'profile_photo_url', e.profile_photo_url,
                                'department_id', e.department_id,
                                'department',
                                    CASE
                                        WHEN d.id IS NULL THEN NULL
                                        ELSE jsonb_build_object('id', d.id, 'name', d.name)
                                    END
                            )
                        END,
                    'leave_type',
                        CASE
                            WHEN lt.id IS NULL THEN NULL
                            ELSE jsonb_build_object('id', lt.id, 'name', lt.name, 'code', lt.code)
                        END
                )
                ORDER BY lr.created_at DESC
            ),
            '[]'::jsonb
        )
        INTO v_leave_requests
        FROM public.leave_requests AS lr
        LEFT JOIN public.employees AS e ON e.id = lr.employee_id
        LEFT JOIN public.departments AS d ON d.id = e.department_id
        LEFT JOIN public.leave_types AS lt ON lt.id = lr.leave_type_id;

        SELECT COALESCE(
            jsonb_agg(jsonb_build_object('status', r.status)),
            '[]'::jsonb
        )
        INTO v_regularizations
        FROM public.attendance_regularizations AS r;
    END IF;

    IF v_role = 'ceo' THEN
        SELECT COALESCE(
            jsonb_agg(jsonb_build_object('id', p.id)),
            '[]'::jsonb
        )
        INTO v_projects
        FROM public.projects AS p;

        SELECT COALESCE(SUM(ps.net_salary), 0)
        INTO v_monthly_payroll_total
        FROM public.payslips AS ps
        WHERE ps.payroll_month = p_payroll_month
          AND ps.payroll_year = p_payroll_year;
    END IF;

    RETURN jsonb_build_object(
        'profile', v_profile,
        'employees', v_employees,
        'attendance', v_attendance,
        'holidays', v_holidays,
        'profileRequests', v_profile_requests,
        'leaveRequests', v_leave_requests,
        'regularizations', v_regularizations,
        'projects', v_projects,
        'monthlyPayrollTotal', v_monthly_payroll_total
    );
END;
$dashboard$;

-- Transfer the function to the dedicated restricted owner.
GRANT CREATE ON SCHEMA public TO hrms_dashboard_fn_owner;

ALTER FUNCTION public.get_dashboard_read_data(date, date, integer, integer)
OWNER TO hrms_dashboard_fn_owner;

REVOKE CREATE ON SCHEMA public FROM hrms_dashboard_fn_owner;

-- The application login gets function execution only, not table access.
REVOKE ALL ON FUNCTION public.get_dashboard_read_data(date, date, integer, integer)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_dashboard_read_data(date, date, integer, integer)
TO hrms_app_login;

COMMIT;
