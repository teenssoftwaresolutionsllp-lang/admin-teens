BEGIN;

-- ------------------------------------------------------------
-- 1. Validate the existing restricted review-owner role.
-- ------------------------------------------------------------

DO $validation$
DECLARE
    v_role record;
    v_table record;
BEGIN
    SELECT
        rolcanlogin,
        rolsuper,
        rolcreatedb,
        rolcreaterole,
        rolbypassrls
    INTO v_role
    FROM pg_roles
    WHERE rolname = 'hrms_leave_fn_owner';

    IF NOT FOUND
       OR v_role.rolcanlogin
       OR v_role.rolsuper
       OR v_role.rolcreatedb
       OR v_role.rolcreaterole
       OR v_role.rolbypassrls THEN
        RAISE EXCEPTION
            'hrms_leave_fn_owner is missing or has unsafe role attributes.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app'
    ) THEN
        RAISE EXCEPTION 'hrms_app role does not exist.';
    END IF;

    IF pg_has_role(
        'hrms_app',
        'hrms_leave_fn_owner',
        'MEMBER'
    ) THEN
        RAISE EXCEPTION
            'hrms_app must not be a member of hrms_leave_fn_owner.';
    END IF;

    FOR v_table IN
        SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname IN (
              'leave_requests',
              'leave_types',
              'employee_leave_balances',
              'profiles'
          )
    LOOP
        IF NOT v_table.relrowsecurity THEN
            RAISE EXCEPTION
                'RLS is not enabled on public.%', v_table.relname;
        END IF;

        IF v_table.relforcerowsecurity THEN
            RAISE EXCEPTION
                'Unexpected FORCE RLS on public.%; review before proceeding.',
                v_table.relname;
        END IF;
    END LOOP;

    IF (
        SELECT count(*)
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname IN (
              'leave_requests',
              'leave_types',
              'employee_leave_balances',
              'profiles'
          )
    ) <> 4 THEN
        RAISE EXCEPTION 'One or more required leave-review tables are missing.';
    END IF;
END;
$validation$;

-- ------------------------------------------------------------
-- 2. Grant only the schema access required by the function.
-- ------------------------------------------------------------

GRANT USAGE ON SCHEMA public TO hrms_leave_fn_owner;

-- The identity function must remain callable by the restricted
-- function-owner role.
GRANT EXECUTE ON FUNCTION public.app_current_actor_id()
TO hrms_leave_fn_owner;

-- ------------------------------------------------------------
-- 3. Narrow column-level table privileges.
-- ------------------------------------------------------------

-- Reviewer identity and role.
GRANT SELECT (id, role)
ON public.profiles
TO hrms_leave_fn_owner;

-- Leave request: only fields read by the review function.
GRANT SELECT (
    id,
    status,
    start_date,
    end_date,
    total_days,
    is_half_day,
    leave_type_id,
    employee_id
)
ON public.leave_requests
TO hrms_leave_fn_owner;

-- Only review-result fields may be changed.
GRANT UPDATE (
    status,
    reviewed_by,
    reviewed_at,
    rejection_reason
)
ON public.leave_requests
TO hrms_leave_fn_owner;

-- Leave type lookup.
GRANT SELECT (id, name, code)
ON public.leave_types
TO hrms_leave_fn_owner;

-- Balance lookup and deduction.
GRANT SELECT (
    id,
    employee_id,
    leave_type_id,
    year,
    balance_days,
    used_days
)
ON public.employee_leave_balances
TO hrms_leave_fn_owner;

GRANT UPDATE (used_days, balance_days)
ON public.employee_leave_balances
TO hrms_leave_fn_owner;

-- ------------------------------------------------------------
-- 4. RLS policies for the non-login function-owner role.
-- ------------------------------------------------------------
-- The leave-review function may read only the authenticated
-- reviewer's own profile and role.
DROP POLICY IF EXISTS hrms_leave_fn_owner_read_profile
ON public.profiles;

CREATE POLICY hrms_leave_fn_owner_read_profile
ON public.profiles
FOR SELECT
TO hrms_leave_fn_owner
USING (id = public.app_current_actor_id());


DROP POLICY IF EXISTS hrms_leave_fn_owner_leave_requests_select
ON public.leave_requests;

CREATE POLICY hrms_leave_fn_owner_leave_requests_select
ON public.leave_requests
FOR SELECT
TO hrms_leave_fn_owner
USING (true);

DROP POLICY IF EXISTS hrms_leave_fn_owner_leave_requests_update
ON public.leave_requests;

CREATE POLICY hrms_leave_fn_owner_leave_requests_update
ON public.leave_requests
FOR UPDATE
TO hrms_leave_fn_owner
USING (true)
WITH CHECK (true);

DROP POLICY IF EXISTS hrms_leave_fn_owner_leave_types_select
ON public.leave_types;

CREATE POLICY hrms_leave_fn_owner_leave_types_select
ON public.leave_types
FOR SELECT
TO hrms_leave_fn_owner
USING (true);

DROP POLICY IF EXISTS hrms_leave_fn_owner_leave_balances_select
ON public.employee_leave_balances;

CREATE POLICY hrms_leave_fn_owner_leave_balances_select
ON public.employee_leave_balances
FOR SELECT
TO hrms_leave_fn_owner
USING (true);

DROP POLICY IF EXISTS hrms_leave_fn_owner_leave_balances_update
ON public.employee_leave_balances;

CREATE POLICY hrms_leave_fn_owner_leave_balances_update
ON public.employee_leave_balances
FOR UPDATE
TO hrms_leave_fn_owner
USING (true)
WITH CHECK (true);

-- ------------------------------------------------------------
-- 5. Replace the review function with explicit column access.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.review_leave_request_atomic(
    p_request_id uuid,
    p_status text,
    p_reviewer_id uuid,
    p_rejection_reason text DEFAULT NULL::text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_req RECORD;
    v_leave_type RECORD;
    v_balance RECORD;

    v_actor_id uuid;
    v_actor_role text;

    v_start_date date;
    v_end_date date;
    v_year integer;

    v_total_calendar_days integer;
    v_working_days integer;
    v_overlapping_days integer;

    v_requested_days numeric;
    v_days_for_year numeric;

    v_leave_code text;
    v_leave_name text;

    v_is_lop boolean;
    v_is_special boolean;
BEGIN
    -- Resolve the verified profile UUID from the signed assertion.
    v_actor_id := public.app_current_actor_id();

    -- Only HR profiles may review leave requests.
    SELECT p.role
      INTO v_actor_role
      FROM public.profiles AS p
     WHERE p.id = v_actor_id;

    IF NOT FOUND
       OR v_actor_role IS NULL
       OR v_actor_role <> 'hr' THEN
        RAISE EXCEPTION 'Only HR users can review leave requests.';
    END IF;

    -- Do not trust the caller-supplied reviewer ID.
    IF p_reviewer_id IS DISTINCT FROM v_actor_id THEN
        RAISE EXCEPTION 'Reviewer does not match authenticated identity.';
    END IF;

    IF p_status IS NULL OR p_status NOT IN ('approved', 'rejected') THEN
        RAISE EXCEPTION 'Invalid leave review status.';
    END IF;

    -- Lock only the request fields required by this function.
    SELECT
        id,
        status,
        start_date,
        end_date,
        total_days,
        is_half_day,
        leave_type_id,
        employee_id
      INTO v_req
      FROM public.leave_requests
     WHERE id = p_request_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Leave request not found.';
    END IF;

    IF v_req.status <> 'pending' THEN
        RAISE EXCEPTION
            'Leave request has already been reviewed. Current status: %',
            v_req.status;
    END IF;

    v_start_date := v_req.start_date;
    v_end_date := v_req.end_date;
    v_requested_days := COALESCE(v_req.total_days, 0);

    IF v_start_date IS NULL
       OR v_end_date IS NULL
       OR v_end_date < v_start_date THEN
        RAISE EXCEPTION 'Invalid leave request dates.';
    END IF;

    v_total_calendar_days := (v_end_date - v_start_date) + 1;

    IF v_total_calendar_days <= 0 OR v_requested_days <= 0 THEN
        RAISE EXCEPTION 'Invalid leave duration.';
    END IF;

    IF p_status = 'approved' THEN

        SELECT id, name, code
          INTO v_leave_type
          FROM public.leave_types
         WHERE id = v_req.leave_type_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Leave type not found.';
        END IF;

        v_leave_code := upper(COALESCE(v_leave_type.code, ''));
        v_leave_name := lower(COALESCE(v_leave_type.name, ''));

        v_is_lop :=
            v_leave_code = 'LOP'
            OR v_leave_name LIKE '%loss of pay%';

        v_is_special :=
            v_leave_code IN ('ML', 'PL')
            OR v_leave_name LIKE '%maternity%'
            OR v_leave_name LIKE '%paternity%';

        IF COALESCE(v_req.is_half_day, false) THEN
            IF v_start_date <> v_end_date
               OR v_requested_days <> 0.5
               OR v_is_special THEN
                RAISE EXCEPTION 'Invalid half-day leave duration.';
            END IF;
        ELSE
            IF v_is_lop THEN
                SELECT COUNT(*)::integer
                  INTO v_working_days
                  FROM generate_series(
                      v_start_date::timestamp,
                      v_end_date::timestamp,
                      interval '1 day'
                  ) AS day_series(day)
                 WHERE EXTRACT(ISODOW FROM day_series.day) BETWEEN 1 AND 5;

                IF v_requested_days <> v_working_days THEN
                    RAISE EXCEPTION
                        'Invalid LOP duration. Expected % working days, but request contains %.',
                        v_working_days,
                        v_requested_days;
                END IF;
            ELSE
                IF v_requested_days <> v_total_calendar_days THEN
                    RAISE EXCEPTION
                        'Invalid leave duration. Expected % calendar days, but request contains %.',
                        v_total_calendar_days,
                        v_requested_days;
                END IF;
            END IF;
        END IF;

        -- LOP, ML and PL do not deduct normal leave balances.
        IF NOT v_is_lop AND NOT v_is_special THEN

            FOR v_year IN
                SELECT generate_series(
                    EXTRACT(YEAR FROM v_start_date)::integer,
                    EXTRACT(YEAR FROM v_end_date)::integer
                )
            LOOP
                v_overlapping_days :=
                    (
                        LEAST(v_end_date, make_date(v_year, 12, 31))
                        -
                        GREATEST(v_start_date, make_date(v_year, 1, 1))
                    ) + 1;

                v_days_for_year := ROUND(
                    (v_requested_days * v_overlapping_days)
                    / v_total_calendar_days,
                    2
                );

                IF v_days_for_year <= 0 THEN
                    CONTINUE;
                END IF;

                SELECT id, balance_days, used_days
                  INTO v_balance
                  FROM public.employee_leave_balances
                 WHERE employee_id = v_req.employee_id
                   AND leave_type_id = v_req.leave_type_id
                   AND year = v_year
                 FOR UPDATE;

                IF NOT FOUND THEN
                    RAISE EXCEPTION
                        'Leave balance not found for %, year %.',
                        v_leave_type.name,
                        v_year;
                END IF;

                IF COALESCE(v_balance.balance_days, 0) < v_days_for_year THEN
                    RAISE EXCEPTION
                        'Insufficient leave balance for %. Available: %, Requested: %.',
                        v_year,
                        COALESCE(v_balance.balance_days, 0),
                        v_days_for_year;
                END IF;

                UPDATE public.employee_leave_balances
                   SET used_days = ROUND(
                           COALESCE(used_days, 0) + v_days_for_year,
                           2
                       ),
                       balance_days = ROUND(
                           COALESCE(balance_days, 0) - v_days_for_year,
                           2
                       )
                 WHERE id = v_balance.id;

            END LOOP;
        END IF;
    END IF;

    UPDATE public.leave_requests
       SET status = p_status,
           reviewed_by = v_actor_id,
           reviewed_at = NOW(),
           rejection_reason = CASE
               WHEN p_status = 'rejected'
               THEN NULLIF(TRIM(p_rejection_reason), '')
               ELSE NULL
           END
     WHERE id = p_request_id
       AND status = 'pending';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Leave request was already reviewed.';
    END IF;

    RETURN TRUE;
END;
$function$;

-- ------------------------------------------------------------
-- 6. Transfer ownership to the restricted NOLOGIN role.
-- ------------------------------------------------------------

-- PostgreSQL requires CREATE on the schema for ownership transfer.
GRANT CREATE ON SCHEMA public TO hrms_leave_fn_owner;

ALTER FUNCTION public.review_leave_request_atomic(
    uuid,
    text,
    uuid,
    text
)
OWNER TO hrms_leave_fn_owner;

-- Remove temporary schema CREATE permission.
REVOKE CREATE ON SCHEMA public FROM hrms_leave_fn_owner;

-- ------------------------------------------------------------
-- 7. Restrict function execution.
-- ------------------------------------------------------------

REVOKE ALL ON FUNCTION public.review_leave_request_atomic(
    uuid,
    text,
    uuid,
    text
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.review_leave_request_atomic(
    uuid,
    text,
    uuid,
    text
) TO hrms_app;

COMMIT;
