-- Secure leave review using the signed Cognito identity.
-- Apply only after the base schema and signed identity migration.
-- This patch changes the candidate migration file only when executed
-- against a database; creating this file does not change RDS.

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
    v_overlapping_days integer;

    v_requested_days numeric;
    v_days_for_year numeric;

    v_leave_code text;
    v_leave_name text;

    v_is_lop boolean;
    v_is_special boolean;
BEGIN
    -- Derive identity from the signed Cognito assertion.
    v_actor_id := public.app_current_actor_id();

    -- Only HR and CEO profiles may review leave requests.
    SELECT p.role
      INTO v_actor_role
      FROM public.profiles AS p
     WHERE p.id = v_actor_id;

    IF NOT FOUND
       OR v_actor_role IS NULL
       OR v_actor_role NOT IN ('hr', 'ceo') THEN
        RAISE EXCEPTION 'Only HR or CEO users can review leave requests.';
    END IF;

    -- Retain the existing RPC argument for compatibility,
    -- but do not trust it as the source of reviewer identity.
    IF p_reviewer_id IS DISTINCT FROM v_actor_id THEN
        RAISE EXCEPTION 'Reviewer does not match authenticated identity.';
    END IF;

    -- Validate requested status.
    IF p_status IS NULL OR p_status NOT IN ('approved', 'rejected') THEN
        RAISE EXCEPTION 'Invalid leave review status.';
    END IF;

    -- Lock the leave request to prevent concurrent reviews.
    SELECT *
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

    -- Balance deduction happens only for approval.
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

        -- Validate half-day requests.
        IF COALESCE(v_req.is_half_day, false) THEN
            IF v_start_date <> v_end_date
               OR v_requested_days <> 0.5
               OR v_is_special THEN
                RAISE EXCEPTION 'Invalid half-day leave duration.';
            END IF;
        ELSE
            IF v_requested_days <> v_total_calendar_days THEN
                RAISE EXCEPTION
                    'Invalid leave duration. Expected % calendar days, but request contains %.',
                    v_total_calendar_days,
                    v_requested_days;
            END IF;
        END IF;

        -- LOP, ML and PL do not deduct normal leave balances.
        IF NOT v_is_lop AND NOT v_is_special THEN

            -- Process each calendar year separately.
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

                -- Lock the employee's balance row.
                SELECT *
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

                -- Deduct balance and update used days.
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

    -- Update the request using the verified profile UUID.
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

-- Do not leave this SECURITY DEFINER function executable by PUBLIC.
-- Grant to the approved application role only after the role design
-- and function permission audit are complete.
REVOKE ALL ON FUNCTION
    public.review_leave_request_atomic(uuid, text, uuid, text)
FROM PUBLIC;

COMMENT ON FUNCTION
    public.review_leave_request_atomic(uuid, text, uuid, text)
IS 'Reviews a leave request only for a verified signed Cognito identity mapped to an HR or CEO profile.';
