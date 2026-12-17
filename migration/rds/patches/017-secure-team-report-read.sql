BEGIN;

-- ------------------------------------------------------------
-- 1. Create and validate a dedicated, non-login function owner.
-- ------------------------------------------------------------

DO $role$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'hrms_team_report_fn_owner'
    ) THEN
        CREATE ROLE hrms_team_report_fn_owner
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOINHERIT NOBYPASSRLS;
    END IF;
END;
$role$;

DO $validation$
DECLARE
    v_role record;
    v_table record;
BEGIN
    SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole,
           rolinherit, rolbypassrls
    INTO v_role
    FROM pg_roles
    WHERE rolname = 'hrms_team_report_fn_owner';

    IF NOT FOUND
       OR v_role.rolcanlogin
       OR v_role.rolsuper
       OR v_role.rolcreatedb
       OR v_role.rolcreaterole
       OR v_role.rolinherit
       OR v_role.rolbypassrls THEN
        RAISE EXCEPTION 'Team Report function-owner role is unsafe.';
    END IF;

    IF pg_has_role('hrms_app_login', 'hrms_team_report_fn_owner', 'MEMBER')
       OR pg_has_role('hrms_app', 'hrms_team_report_fn_owner', 'MEMBER') THEN
        RAISE EXCEPTION 'Application roles must not inherit function-owner privileges.';
    END IF;

    FOR v_table IN
        SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname IN ('employees', 'attendance_logs', 'leave_requests')
    LOOP
        IF NOT v_table.relrowsecurity OR v_table.relforcerowsecurity THEN
            RAISE EXCEPTION
                'Unexpected RLS configuration on public.%',
                v_table.relname;
        END IF;
    END LOOP;

    IF (
        SELECT count(*)
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname IN ('employees', 'attendance_logs', 'leave_requests')
          AND c.relkind IN ('r', 'p')
    ) <> 3 THEN
        RAISE EXCEPTION 'A required Team Report table is missing.';
    END IF;
END;
$validation$;

GRANT hrms_team_report_fn_owner TO postgres;
GRANT USAGE ON SCHEMA public TO hrms_team_report_fn_owner;
GRANT EXECUTE ON FUNCTION public.app_current_actor_id()
TO hrms_team_report_fn_owner;

-- ------------------------------------------------------------
-- 2. Grant only the columns used by Team Report.
-- ------------------------------------------------------------

GRANT SELECT (
    id, user_id, employee_id, first_name, last_name,
    designation, status, reporting_manager
)
ON public.employees
TO hrms_team_report_fn_owner;

GRANT SELECT (
    employee_id, attendance_date, status, check_in_time,
    check_out_time, total_hours, work_mode
)
ON public.attendance_logs
TO hrms_team_report_fn_owner;

GRANT SELECT (
    id, employee_id, start_date, end_date,
    total_days, reason, created_at, status
)
ON public.leave_requests
TO hrms_team_report_fn_owner;

-- ------------------------------------------------------------
-- 3. RLS policies for this restricted function owner.
--    The function itself enforces the authenticated team scope.
-- ------------------------------------------------------------

DROP POLICY IF EXISTS hrms_team_report_employees_read
ON public.employees;

CREATE POLICY hrms_team_report_employees_read
ON public.employees
FOR SELECT
TO hrms_team_report_fn_owner
USING (true);

DROP POLICY IF EXISTS hrms_team_report_attendance_read
ON public.attendance_logs;

CREATE POLICY hrms_team_report_attendance_read
ON public.attendance_logs
FOR SELECT
TO hrms_team_report_fn_owner
USING (true);

DROP POLICY IF EXISTS hrms_team_report_leaves_read
ON public.leave_requests;

CREATE POLICY hrms_team_report_leaves_read
ON public.leave_requests
FOR SELECT
TO hrms_team_report_fn_owner
USING (true);

-- ------------------------------------------------------------
-- 4. Secure Team Report read function.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_team_report_read_data(
    p_today_india date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $team_report$
DECLARE
    v_actor_id uuid;
    v_employee record;
    v_designation text;
    v_is_manager boolean;
    v_manager_names text[];
    v_team_ids uuid[];
    v_team jsonb := '[]'::jsonb;
    v_attendance jsonb := '[]'::jsonb;
    v_pending_leaves jsonb := '[]'::jsonb;
    v_approved_leaves jsonb := '[]'::jsonb;
BEGIN
    IF session_user <> 'hrms_app_login' THEN
        RAISE EXCEPTION 'Team Report requires the dedicated application login.';
    END IF;

    IF p_today_india IS NULL
       OR p_today_india IS DISTINCT FROM
          timezone('Asia/Kolkata', statement_timestamp())::date THEN
        RAISE EXCEPTION 'Invalid Team Report date.';
    END IF;

    -- Resolve the existing HRMS profile UUID from the signed assertion.
    v_actor_id := public.app_current_actor_id();

    SELECT
        e.id,
        e.employee_id,
        e.first_name,
        e.last_name,
        e.designation,
        e.status,
        e.reporting_manager,
        e.user_id
    INTO v_employee
    FROM public.employees AS e
    WHERE e.user_id = v_actor_id
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('authorized', false);
    END IF;

    v_designation := lower(btrim(coalesce(v_employee.designation, '')));

    -- Match the application's existing authorization helper.
    IF NOT (
        v_designation ~ '\m(manager|manger|ceo|cto)\M'
        OR position('chief executive officer' IN v_designation) > 0
        OR position('chief technology officer' IN v_designation) > 0
    ) THEN
        RETURN jsonb_build_object('authorized', false);
    END IF;

    -- Preserve the existing manager/manger team matching behavior.
    v_is_manager :=
        position('manager' IN v_designation) > 0
        OR position('manger' IN v_designation) > 0;

    v_manager_names := ARRAY[
        lower(btrim(
            coalesce(v_employee.first_name, '') || ' ' ||
            coalesce(v_employee.last_name, '')
        )),
        lower(btrim(coalesce(v_employee.employee_id, '')))
    ];

    SELECT coalesce(
        array_agg(e.id ORDER BY e.first_name ASC),
        ARRAY[]::uuid[]
    )
    INTO v_team_ids
    FROM public.employees AS e
    WHERE e.status = 'active'
      AND e.id <> v_employee.id
      AND (
          NOT v_is_manager
          OR lower(btrim(coalesce(e.reporting_manager, '')))
             = ANY(v_manager_names)
      );

    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', e.id,
                'employee_id', e.employee_id,
                'first_name', e.first_name,
                'last_name', e.last_name,
                'designation', e.designation,
                'status', e.status,
                'reporting_manager', e.reporting_manager
            )
            ORDER BY e.first_name ASC
        ),
        '[]'::jsonb
    )
    INTO v_team
    FROM public.employees AS e
    WHERE e.id = ANY(v_team_ids);

    IF cardinality(v_team_ids) > 0 THEN
        SELECT coalesce(
            jsonb_agg(
                jsonb_build_object(
                    'employee_id', a.employee_id,
                    'status', a.status,
                    'check_in_time', a.check_in_time,
                    'check_out_time', a.check_out_time,
                    'total_hours', a.total_hours,
                    'work_mode', a.work_mode
                )
            ),
            '[]'::jsonb
        )
        INTO v_attendance
        FROM public.attendance_logs AS a
        WHERE a.employee_id = ANY(v_team_ids)
          AND a.attendance_date = p_today_india;

        SELECT coalesce(
            jsonb_agg(
                jsonb_build_object(
                    'id', l.id,
                    'employee_id', l.employee_id,
                    'start_date', l.start_date,
                    'end_date', l.end_date,
                    'total_days', l.total_days,
                    'reason', l.reason,
                    'created_at', l.created_at
                )
                ORDER BY l.created_at DESC
            ),
            '[]'::jsonb
        )
        INTO v_pending_leaves
        FROM (
            SELECT id, employee_id, start_date, end_date,
                   total_days, reason, created_at
            FROM public.leave_requests
            WHERE employee_id = ANY(v_team_ids)
              AND status = 'pending'
            ORDER BY created_at DESC
            LIMIT 100
        ) AS l;

        SELECT coalesce(
            jsonb_agg(
                jsonb_build_object(
                    'id', l.id,
                    'employee_id', l.employee_id,
                    'start_date', l.start_date,
                    'end_date', l.end_date,
                    'total_days', l.total_days,
                    'reason', l.reason,
                    'created_at', l.created_at
                )
            ),
            '[]'::jsonb
        )
        INTO v_approved_leaves
        FROM public.leave_requests AS l
        WHERE l.employee_id = ANY(v_team_ids)
          AND l.status = 'approved'
          AND l.start_date <= p_today_india
          AND l.end_date >= p_today_india;
    END IF;

    RETURN jsonb_build_object(
        'authorized', true,
        'employee', jsonb_build_object(
            'id', v_employee.id,
            'employee_id', v_employee.employee_id,
            'first_name', v_employee.first_name,
            'last_name', v_employee.last_name,
            'designation', v_employee.designation,
            'status', v_employee.status,
            'reporting_manager', v_employee.reporting_manager
        ),
        'team', v_team,
        'attendanceRows', v_attendance,
        'pendingLeaves', v_pending_leaves,
        'approvedLeavesToday', v_approved_leaves
    );
END;
$team_report$;

-- Transfer ownership using temporary CREATE permission.
GRANT CREATE ON SCHEMA public TO hrms_team_report_fn_owner;

ALTER FUNCTION public.get_team_report_read_data(date)
OWNER TO hrms_team_report_fn_owner;

REVOKE CREATE ON SCHEMA public FROM hrms_team_report_fn_owner;

REVOKE ALL ON FUNCTION public.get_team_report_read_data(date)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_team_report_read_data(date)
TO hrms_app_login;

COMMIT;
