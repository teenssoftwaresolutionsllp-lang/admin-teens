BEGIN;

-- ============================================================
-- 020: Company Events secure read foundation
-- Depends on patches 018 and 019.
-- Review-only: do not execute against RDS yet.
-- ============================================================

-- 1. Validate prerequisites.
DO $validation$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'company_event_media'
          AND column_name = 's3_key'
    ) OR NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'company_event_media'
          AND column_name = 'upload_status'
    ) THEN
        RAISE EXCEPTION
            'Patches 018 and 019 must be applied before patch 020.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app_login'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app'
    ) THEN
        RAISE EXCEPTION
            'Expected HRMS application roles do not exist.';
    END IF;
END;
$validation$;

-- 2. Create a dedicated non-login function owner.
DO $role$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'hrms_company_events_fn_owner'
    ) THEN
        CREATE ROLE hrms_company_events_fn_owner
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOINHERIT NOBYPASSRLS;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'hrms_company_events_fn_owner'
          AND (
              rolcanlogin OR rolsuper OR rolcreatedb
              OR rolcreaterole OR rolinherit OR rolbypassrls
          )
    ) THEN
        RAISE EXCEPTION
            'Company Events function owner has unsafe role attributes.';
    END IF;

    IF pg_has_role(
        'hrms_app_login',
        'hrms_company_events_fn_owner',
        'MEMBER'
    ) OR pg_has_role(
        'hrms_app',
        'hrms_company_events_fn_owner',
        'MEMBER'
    ) THEN
        RAISE EXCEPTION
            'Application roles must not be members of the function-owner role.';
    END IF;
END;
$role$;

GRANT hrms_company_events_fn_owner TO postgres;
GRANT USAGE ON SCHEMA public TO hrms_company_events_fn_owner;
GRANT EXECUTE ON FUNCTION public.app_current_actor_id()
TO hrms_company_events_fn_owner;

-- 3. Narrow SELECT privileges required by the GET function.
GRANT SELECT (id, email, role)
ON public.profiles TO hrms_company_events_fn_owner;

GRANT SELECT (id, user_id, email, department_id, status)
ON public.employees TO hrms_company_events_fn_owner;

GRANT SELECT (
    id, title, description, event_type, status, audience_scope,
    event_date, end_date, location, expires_at, created_by,
    published_at, created_at, updated_at
)
ON public.company_events TO hrms_company_events_fn_owner;

GRANT SELECT (event_id, department_id)
ON public.company_event_departments TO hrms_company_events_fn_owner;

GRANT SELECT (event_id, employee_id)
ON public.company_event_employees TO hrms_company_events_fn_owner;

GRANT SELECT (
    id, event_id, image_url, cloudinary_public_id, alt_text,
    sort_order, created_at, s3_key, upload_status, uploaded_by
)
ON public.company_event_media TO hrms_company_events_fn_owner;

-- 4. Role-specific RLS policies.
DO $policies$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'profiles'
          AND policyname = 'company_events_fn_profiles_read'
    ) THEN
        CREATE POLICY company_events_fn_profiles_read
        ON public.profiles
        FOR SELECT TO hrms_company_events_fn_owner
        USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'employees'
          AND policyname = 'company_events_fn_employees_read'
    ) THEN
        CREATE POLICY company_events_fn_employees_read
        ON public.employees
        FOR SELECT TO hrms_company_events_fn_owner
        USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'company_events'
          AND policyname = 'company_events_fn_events_read'
    ) THEN
        CREATE POLICY company_events_fn_events_read
        ON public.company_events
        FOR SELECT TO hrms_company_events_fn_owner
        USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'company_event_departments'
          AND policyname = 'company_events_fn_departments_read'
    ) THEN
        CREATE POLICY company_events_fn_departments_read
        ON public.company_event_departments
        FOR SELECT TO hrms_company_events_fn_owner
        USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'company_event_employees'
          AND policyname = 'company_events_fn_employees_link_read'
    ) THEN
        CREATE POLICY company_events_fn_employees_link_read
        ON public.company_event_employees
        FOR SELECT TO hrms_company_events_fn_owner
        USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'company_event_media'
          AND policyname = 'company_events_fn_media_read'
    ) THEN
        CREATE POLICY company_events_fn_media_read
        ON public.company_event_media
        FOR SELECT TO hrms_company_events_fn_owner
        USING (true);
    END IF;
END;
$policies$;

-- 5. Secure GET function.
CREATE OR REPLACE FUNCTION public.get_company_events_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_actor_id uuid;
    v_email text;
    v_role text;
    v_employee_id uuid;
    v_department_id uuid;
    v_is_manager boolean;
    v_events jsonb;
BEGIN
    v_actor_id := public.app_current_actor_id();

    IF v_actor_id IS NULL THEN
        RETURN jsonb_build_object(
            'status', 401,
            'body', jsonb_build_object('error', 'Unauthorized')
        );
    END IF;

    SELECT p.email, lower(p.role)
      INTO v_email, v_role
      FROM public.profiles p
     WHERE p.id = v_actor_id
     LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'status', 401,
            'body', jsonb_build_object('error', 'User profile not found.')
        );
    END IF;

    v_is_manager := v_role IN ('hr', 'ceo');

    IF NOT v_is_manager THEN
        SELECT e.id, e.department_id
          INTO v_employee_id, v_department_id
          FROM public.employees e
         WHERE e.user_id = v_actor_id
         LIMIT 1;

        IF NOT FOUND AND v_email IS NOT NULL THEN
            SELECT e.id, e.department_id
              INTO v_employee_id, v_department_id
              FROM public.employees e
             WHERE lower(e.email) = lower(v_email)
             LIMIT 1;
        END IF;

        IF v_employee_id IS NULL THEN
            RETURN jsonb_build_object(
                'status', 404,
                'body', jsonb_build_object(
                    'error', 'Employee profile not found.',
                    'events', '[]'::jsonb
                )
            );
        END IF;
    END IF;

    IF v_is_manager THEN
        SELECT COALESCE(
            jsonb_agg(
                jsonb_build_object(
                'id', e.id,
                'title', e.title,
                'description', e.description,
                'event_type', e.event_type,
                'status', e.status,
                'audience_scope', e.audience_scope,
                'event_date', e.event_date,
                'end_date', e.end_date,
                'location', e.location,
                'expires_at', e.expires_at,
                'created_by', e.created_by,
                'published_at', e.published_at,
                'created_at', e.created_at,
                'updated_at', e.updated_at
            ) || jsonb_build_object(
                    'department_ids',
                    COALESCE((
                        SELECT jsonb_agg(d.department_id)
                          FROM public.company_event_departments d
                         WHERE d.event_id = e.id
                    ), '[]'::jsonb),
                    'employee_ids',
                    COALESCE((
                        SELECT jsonb_agg(x.employee_id)
                          FROM public.company_event_employees x
                         WHERE x.event_id = e.id
                    ), '[]'::jsonb),
                    'media',
                    COALESCE((
                        SELECT jsonb_agg(
                            jsonb_build_object(
                                'id', m.id,
                                'event_id', m.event_id,
                                'image_url', m.image_url,
                                'cloudinary_public_id', m.cloudinary_public_id,
                                'alt_text', m.alt_text,
                                'sort_order', m.sort_order,
                                'created_at', m.created_at,
                                's3_key', m.s3_key,
                                'upload_status', m.upload_status,
                                'uploaded_by', m.uploaded_by
                            )
                            ORDER BY m.sort_order ASC, m.created_at ASC
                        )
                          FROM public.company_event_media m
                         WHERE m.event_id = e.id
                           AND m.upload_status = 'ready'
                    ), '[]'::jsonb)
                )
                ORDER BY e.created_at DESC
            ),
            '[]'::jsonb
        )
          INTO v_events
          FROM public.company_events e;

        RETURN jsonb_build_object(
            'status', 200,
            'body', jsonb_build_object(
                'success', true,
                'events', v_events,
                'isManager', true
            )
        );
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', e.id,
                'title', e.title,
                'description', e.description,
                'event_type', e.event_type,
                'status', e.status,
                'audience_scope', e.audience_scope,
                'event_date', e.event_date,
                'end_date', e.end_date,
                'location', e.location,
                'expires_at', e.expires_at,
                'created_by', e.created_by,
                'published_at', e.published_at,
                'created_at', e.created_at,
                'updated_at', e.updated_at
            ) || jsonb_build_object(
                'media',
                COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                                'id', m.id,
                                'event_id', m.event_id,
                                'image_url', m.image_url,
                                'cloudinary_public_id', m.cloudinary_public_id,
                                'alt_text', m.alt_text,
                                'sort_order', m.sort_order,
                                'created_at', m.created_at,
                                's3_key', m.s3_key,
                                'upload_status', m.upload_status,
                                'uploaded_by', m.uploaded_by
                            )
                        ORDER BY m.sort_order ASC, m.created_at ASC
                    )
                      FROM public.company_event_media m
                     WHERE m.event_id = e.id
                       AND m.upload_status = 'ready'
                ), '[]'::jsonb)
            )
            ORDER BY e.created_at DESC
        ),
        '[]'::jsonb
    )
      INTO v_events
      FROM public.company_events e
     WHERE e.status = 'published'
       AND (e.expires_at IS NULL OR e.expires_at > NOW())
       AND (
           e.event_type = 'event'
           OR (
               e.event_type = 'emergency_announcement'
               AND (
                   e.audience_scope = 'company'
                   OR (
                       e.audience_scope = 'departments'
                       AND EXISTS (
                           SELECT 1
                             FROM public.company_event_departments d
                            WHERE d.event_id = e.id
                              AND d.department_id = v_department_id
                       )
                   )
                   OR (
                       e.audience_scope = 'individuals'
                       AND EXISTS (
                           SELECT 1
                             FROM public.company_event_employees x
                            WHERE x.event_id = e.id
                              AND x.employee_id = v_employee_id
                       )
                   )
               )
           )
       );

    RETURN jsonb_build_object(
        'status', 200,
        'body', jsonb_build_object(
            'success', true,
            'isManager', false,
            'events', v_events
        )
    );
END;
$function$;

-- 6. Transfer function ownership and restrict execution.
GRANT CREATE ON SCHEMA public TO hrms_company_events_fn_owner;

ALTER FUNCTION public.get_company_events_data()
OWNER TO hrms_company_events_fn_owner;

REVOKE CREATE ON SCHEMA public
FROM hrms_company_events_fn_owner;

REVOKE ALL ON FUNCTION public.get_company_events_data()
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_company_events_data()
TO hrms_app_login;

COMMIT;
