-- Secure employee document review and profile change review functions.
-- Candidate patch only. Apply after:
-- 001-rds-schema-candidate.sql
-- 002-rds-roles-candidate.sql
-- 005 signed Cognito identity helper.
--
-- This patch does not modify Supabase or execute against RDS.

BEGIN;

-- ------------------------------------------------------------
-- 1. Validate security prerequisites
-- ------------------------------------------------------------

DO $$
DECLARE
    v_role record;
    v_table text;
BEGIN
    SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls
      INTO v_role
      FROM pg_roles
     WHERE rolname = 'hrms_review_fn_owner';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Required role hrms_review_fn_owner does not exist.';
    END IF;

    IF v_role.rolcanlogin OR v_role.rolsuper
       OR v_role.rolcreatedb OR v_role.rolcreaterole
       OR v_role.rolbypassrls THEN
        RAISE EXCEPTION 'hrms_review_fn_owner has unsafe role attributes.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app'
    ) THEN
        RAISE EXCEPTION 'Required role hrms_app does not exist.';
    END IF;


    IF pg_has_role(
        'hrms_app',
        'hrms_review_fn_owner',
        'MEMBER'
    ) THEN
        RAISE EXCEPTION
            'hrms_app must not be a member of hrms_review_fn_owner.';
    END IF;


    IF to_regprocedure(
        'public.review_employee_document(uuid,text,text)'
    ) IS NULL THEN
        RAISE EXCEPTION 'review_employee_document function is missing.';
    END IF;

    IF to_regprocedure(
        'public.review_profile_change_request_atomic(uuid,text,text)'
    ) IS NULL THEN
        RAISE EXCEPTION 'review_profile_change_request_atomic function is missing.';
    END IF;

    FOREACH v_table IN ARRAY ARRAY[
        'profiles',
        'employee_documents',
        'profile_change_requests',
        'employees'
    ]
    LOOP
        IF NOT EXISTS (
            SELECT 1
              FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public'
               AND c.relname = v_table
               AND c.relrowsecurity
               AND NOT c.relforcerowsecurity
        ) THEN
            RAISE EXCEPTION
                'Table public.% is missing, RLS is disabled, or FORCE RLS is enabled.',
                v_table;
        END IF;
    END LOOP;
END
$$;

-- ------------------------------------------------------------
-- 2. Grant minimum required table permissions
-- ------------------------------------------------------------

-- The functions read the signed-in actor's profile role.
GRANT SELECT (id, role)
ON TABLE public.profiles
TO hrms_review_fn_owner;

-- Both functions read complete document/request rows and lock them.
GRANT SELECT
ON TABLE public.employee_documents, public.profile_change_requests
TO hrms_review_fn_owner;

-- Only the columns changed by the review functions.
GRANT UPDATE (
    verification_status,
    profile_change_approved,
    reviewed_by,
    reviewed_at,
    review_notes
)
ON TABLE public.employee_documents
TO hrms_review_fn_owner;

GRANT UPDATE (
    status,
    reviewed_by,
    reviewed_at,
    rejection_reason
)
ON TABLE public.profile_change_requests
TO hrms_review_fn_owner;

-- Employee values read by the review logic.
GRANT SELECT (
    id,
    bank_name,
    bank_account_number,
    ifsc_code
)
ON TABLE public.employees
TO hrms_review_fn_owner;

-- Exact employee update allowlist used by the review functions.
GRANT UPDATE (
    bank_name,
    bank_account_number,
    ifsc_code,
    aadhar_number,
    pan_number,
    passport_number,
    phone,
    date_of_birth,
    gender,
    blood_group,
    marital_status,
    permanent_address,
    permanent_city,
    permanent_state,
    permanent_pincode,
    temporary_address,
    temporary_city,
    temporary_state,
    temporary_pincode,
    emergency_contact_name,
    emergency_contact_phone,
    emergency_contact_relation,
    emergency_contact_name_2,
    emergency_contact_phone_2,
    emergency_contact_relation_2,
    emergency_contact_name_3,
    emergency_contact_phone_3,
    emergency_contact_relation_3,
    department_id,
    designation,
    probation_end_date,
    confirmation_date,
    reporting_manager,
    work_location,
    accessory_type,
    accessory_serial,
    peripherals,
    professional_certification_name,
    professional_certification_organization,
    professional_certification_credential_id,
    professional_certification_issue_date,
    professional_certification_expiry_date,
    technical_skills,
    updated_at
)
ON TABLE public.employees
TO hrms_review_fn_owner;

-- ------------------------------------------------------------
-- 3. Add RLS policies for the dedicated function owner
-- ------------------------------------------------------------

-- The owner can read only the profile of the signed-in actor.
DROP POLICY IF EXISTS hrms_review_fn_owner_select_profiles
ON public.profiles;

CREATE POLICY hrms_review_fn_owner_select_profiles
ON public.profiles
FOR SELECT
TO hrms_review_fn_owner
USING (id = public.app_current_actor_id());

-- Document review needs access to the target and linked documents.
DROP POLICY IF EXISTS hrms_review_fn_owner_select_documents
ON public.employee_documents;

CREATE POLICY hrms_review_fn_owner_select_documents
ON public.employee_documents
FOR SELECT
TO hrms_review_fn_owner
USING (true);

DROP POLICY IF EXISTS hrms_review_fn_owner_update_documents
ON public.employee_documents;

CREATE POLICY hrms_review_fn_owner_update_documents
ON public.employee_documents
FOR UPDATE
TO hrms_review_fn_owner
USING (true)
WITH CHECK (true);

-- Profile-change review needs access to request rows.
DROP POLICY IF EXISTS hrms_review_fn_owner_select_change_requests
ON public.profile_change_requests;

CREATE POLICY hrms_review_fn_owner_select_change_requests
ON public.profile_change_requests
FOR SELECT
TO hrms_review_fn_owner
USING (true);

DROP POLICY IF EXISTS hrms_review_fn_owner_update_change_requests
ON public.profile_change_requests;

CREATE POLICY hrms_review_fn_owner_update_change_requests
ON public.profile_change_requests
FOR UPDATE
TO hrms_review_fn_owner
USING (true)
WITH CHECK (true);

-- The review functions validate the actor as HR or CEO internally.
DROP POLICY IF EXISTS hrms_review_fn_owner_select_employees
ON public.employees;

CREATE POLICY hrms_review_fn_owner_select_employees
ON public.employees
FOR SELECT
TO hrms_review_fn_owner
USING (true);

DROP POLICY IF EXISTS hrms_review_fn_owner_update_employees
ON public.employees;

CREATE POLICY hrms_review_fn_owner_update_employees
ON public.employees
FOR UPDATE
TO hrms_review_fn_owner
USING (true)
WITH CHECK (true);

-- ------------------------------------------------------------
-- 4. Transfer function ownership to the dedicated NOLOGIN role
-- ------------------------------------------------------------

-- PostgreSQL requires CREATE on the schema for ownership transfer.
-- Grant it temporarily and revoke it immediately afterwards.
GRANT CREATE ON SCHEMA public TO hrms_review_fn_owner;

ALTER FUNCTION public.review_employee_document(uuid, text, text)
OWNER TO hrms_review_fn_owner;

ALTER FUNCTION public.review_profile_change_request_atomic(uuid, text, text)
OWNER TO hrms_review_fn_owner;

REVOKE CREATE ON SCHEMA public FROM hrms_review_fn_owner;

-- ------------------------------------------------------------
-- 5. Restrict function execution
-- ------------------------------------------------------------

REVOKE ALL ON FUNCTION
    public.review_employee_document(uuid, text, text)
FROM PUBLIC;

REVOKE ALL ON FUNCTION
    public.review_profile_change_request_atomic(uuid, text, text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
    public.review_employee_document(uuid, text, text)
TO hrms_app;

GRANT EXECUTE ON FUNCTION
    public.review_profile_change_request_atomic(uuid, text, text)
TO hrms_app;

COMMENT ON FUNCTION
    public.review_employee_document(uuid, text, text)
IS 'Reviews employee documents using signed Cognito identity and a dedicated restricted function owner.';

COMMENT ON FUNCTION
    public.review_profile_change_request_atomic(uuid, text, text)
IS 'Reviews employee profile changes using signed Cognito identity and a dedicated restricted function owner.';

COMMIT;
