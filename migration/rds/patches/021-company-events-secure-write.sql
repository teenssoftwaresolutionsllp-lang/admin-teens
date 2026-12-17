BEGIN;

-- ============================================================
-- 021: Company Events secure write and notification functions
-- Depends on patches 018, 019 and 020.
-- REVIEW ONLY: do not execute against RDS yet.
-- ============================================================

-- 1. Validate prerequisites and prevent accidental replacement.
DO $preflight$
BEGIN
    IF to_regclass('public.company_events') IS NULL
       OR to_regclass('public.company_event_media') IS NULL
       OR to_regclass('public.company_event_departments') IS NULL
       OR to_regclass('public.company_event_employees') IS NULL
       OR to_regclass('public.notifications') IS NULL
       OR to_regclass('public.departments') IS NULL
       OR to_regclass('public.employees') IS NULL
       OR to_regclass('public.profiles') IS NULL THEN
        RAISE EXCEPTION 'Company Events prerequisite tables are missing';
    END IF;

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
        RAISE EXCEPTION 'Patches 018 and 019 must be applied first';
    END IF;

    IF to_regprocedure('public.get_company_events_data()') IS NULL THEN
        RAISE EXCEPTION 'Patch 020 secure read function is missing';
    END IF;

    IF to_regprocedure('public.app_current_actor_id()') IS NULL THEN
        RAISE EXCEPTION 'Cognito actor identity function is missing';
    END IF;

    IF to_regprocedure('public.create_company_event_data(jsonb)') IS NOT NULL
       OR to_regprocedure('public.update_company_event_data(jsonb)') IS NOT NULL
       OR to_regprocedure('public.notify_company_event_data(uuid)') IS NOT NULL THEN
        RAISE EXCEPTION 'One or more patch 021 functions already exist; refusing replacement';
    END IF;
END;
$preflight$;

-- 2. Dedicated write-function owner. Keep separate from patch 020's
-- read-function owner.
DO $role$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
         WHERE rolname = 'hrms_company_events_write_fn_owner'
    ) THEN
        CREATE ROLE hrms_company_events_write_fn_owner
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOINHERIT NOBYPASSRLS;
    END IF;

    IF EXISTS (
        SELECT 1
          FROM pg_roles
         WHERE rolname = 'hrms_company_events_write_fn_owner'
           AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole
                OR rolinherit OR rolbypassrls)
    ) THEN
        RAISE EXCEPTION 'Company Events write-function owner has unsafe role attributes';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app_login')
       OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app') THEN
        RAISE EXCEPTION 'Required application roles are missing';
    END IF;

    IF pg_has_role('hrms_app_login', 'hrms_company_events_write_fn_owner', 'MEMBER')
       OR pg_has_role('hrms_app', 'hrms_company_events_write_fn_owner', 'MEMBER') THEN
        RAISE EXCEPTION 'Application roles must not be members of the function-owner role';
    END IF;
END;
$role$;

GRANT hrms_company_events_write_fn_owner TO postgres;
GRANT USAGE ON SCHEMA public TO hrms_company_events_write_fn_owner;
GRANT EXECUTE ON FUNCTION public.app_current_actor_id()
TO hrms_company_events_write_fn_owner;

-- 3. Narrow column privileges required by the SECURITY DEFINER functions.
GRANT SELECT (id, role)
ON public.profiles TO hrms_company_events_write_fn_owner;

GRANT SELECT (id, user_id, department_id, status)
ON public.employees TO hrms_company_events_write_fn_owner;

GRANT SELECT (id)
ON public.departments TO hrms_company_events_write_fn_owner;

GRANT SELECT (
    id, title, description, event_type, status, audience_scope,
    event_date, end_date, location, expires_at, created_by,
    published_at, created_at, updated_at
)
ON public.company_events TO hrms_company_events_write_fn_owner;

GRANT INSERT (
    title, description, event_type, audience_scope, status,
    event_date, end_date, location, expires_at, created_by, published_at
)
ON public.company_events TO hrms_company_events_write_fn_owner;

GRANT UPDATE (
    title, description, event_type, audience_scope, status,
    event_date, end_date, location, expires_at, published_at, updated_at
)
ON public.company_events TO hrms_company_events_write_fn_owner;

GRANT SELECT (event_id, department_id)
ON public.company_event_departments TO hrms_company_events_write_fn_owner;
GRANT INSERT (event_id, department_id)
ON public.company_event_departments TO hrms_company_events_write_fn_owner;
GRANT DELETE ON public.company_event_departments
TO hrms_company_events_write_fn_owner;

GRANT SELECT (event_id, employee_id)
ON public.company_event_employees TO hrms_company_events_write_fn_owner;
GRANT INSERT (event_id, employee_id)
ON public.company_event_employees TO hrms_company_events_write_fn_owner;
GRANT DELETE ON public.company_event_employees
TO hrms_company_events_write_fn_owner;

GRANT SELECT (id, event_id, employee_id, is_read, created_at)
ON public.notifications TO hrms_company_events_write_fn_owner;
GRANT INSERT (
    event_id, employee_id, recipient_user_id, title, message, type, is_read
)
ON public.notifications TO hrms_company_events_write_fn_owner;
GRANT UPDATE (title, message, type)
ON public.notifications TO hrms_company_events_write_fn_owner;

-- 4. RLS policies for the isolated function owner.
DO $policies$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = 'profiles'
           AND policyname = 'company_events_write_owner_profiles'
    ) THEN
        CREATE POLICY company_events_write_owner_profiles
        ON public.profiles FOR SELECT
        TO hrms_company_events_write_fn_owner
        USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = 'employees'
           AND policyname = 'company_events_write_owner_employees'
    ) THEN
        CREATE POLICY company_events_write_owner_employees
        ON public.employees FOR SELECT
        TO hrms_company_events_write_fn_owner
        USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = 'departments'
           AND policyname = 'company_events_write_owner_departments'
    ) THEN
        CREATE POLICY company_events_write_owner_departments
        ON public.departments FOR SELECT
        TO hrms_company_events_write_fn_owner
        USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = 'company_events'
           AND policyname = 'company_events_write_owner_events'
    ) THEN
        CREATE POLICY company_events_write_owner_events
        ON public.company_events FOR ALL
        TO hrms_company_events_write_fn_owner
        USING (true) WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = 'company_event_departments'
           AND policyname = 'company_events_write_owner_event_departments'
    ) THEN
        CREATE POLICY company_events_write_owner_event_departments
        ON public.company_event_departments FOR ALL
        TO hrms_company_events_write_fn_owner
        USING (true) WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = 'company_event_employees'
           AND policyname = 'company_events_write_owner_event_employees'
    ) THEN
        CREATE POLICY company_events_write_owner_event_employees
        ON public.company_event_employees FOR ALL
        TO hrms_company_events_write_fn_owner
        USING (true) WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = 'notifications'
           AND policyname = 'company_events_write_owner_notifications'
    ) THEN
        CREATE POLICY company_events_write_owner_notifications
        ON public.notifications FOR ALL
        TO hrms_company_events_write_fn_owner
        USING (true) WITH CHECK (true);
    END IF;
END;
$policies$;

-- 5. Create event. Actor identity and HR/CEO authorization are derived
-- inside the database function, never from caller-supplied identity data.
CREATE FUNCTION public.create_company_event_data(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_title text;
    v_description text;
    v_event_type text;
    v_scope text;
    v_status text;
    v_location text;
    v_event_date timestamptz;
    v_end_date timestamptz;
    v_expires_at timestamptz;
    v_department_ids uuid[] := ARRAY[]::uuid[];
    v_employee_ids uuid[] := ARRAY[]::uuid[];
    v_count bigint;
    v_event record;
    v_event_json jsonb;
BEGIN
    IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Invalid event payload.'));
    END IF;

    v_actor := public.app_current_actor_id();
    IF v_actor IS NULL THEN
        RETURN jsonb_build_object('status', 401, 'body',
            jsonb_build_object('error', 'Unauthorized.'));
    END IF;

    SELECT lower(role) INTO v_role
      FROM public.profiles
     WHERE id = v_actor
     LIMIT 1;

    IF v_role IS NULL OR v_role NOT IN ('hr', 'ceo') THEN
        RETURN jsonb_build_object('status', 403, 'body',
            jsonb_build_object('error', 'Only HR and CEO can create events.'));
    END IF;

    v_title := btrim(p_payload->>'title');
    v_event_type := p_payload->>'event_type';
    v_scope := p_payload->>'audience_scope';
    v_status := p_payload->>'status';
    v_description := NULLIF(btrim(p_payload->>'description'), '');
    v_location := NULLIF(btrim(p_payload->>'location'), '');

    IF v_title IS NULL OR v_title = '' OR char_length(v_title) > 200 THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Title is required and must be under 200 characters.'));
    END IF;

    IF v_event_type IS NULL OR v_event_type NOT IN ('event', 'emergency_announcement') THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Invalid event type.'));
    END IF;

    IF v_scope IS NULL OR v_scope NOT IN ('company', 'departments', 'individuals') THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Invalid audience scope.'));
    END IF;

    IF v_event_type = 'event' AND v_scope <> 'company' THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Company events must use company audience scope.'));
    END IF;

    IF v_status IS NULL OR v_status NOT IN ('draft', 'published') THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Invalid event status.'));
    END IF;

    IF p_payload ? 'department_ids' THEN
        IF jsonb_typeof(p_payload->'department_ids') IS DISTINCT FROM 'array' THEN
            RETURN jsonb_build_object('status', 400, 'body',
                jsonb_build_object('error', 'Invalid department or employee selection.'));
        END IF;
        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(p_payload->'department_ids') x
             WHERE jsonb_typeof(x) IS DISTINCT FROM 'string'
                OR (x #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        ) THEN
            RETURN jsonb_build_object('status', 400, 'body',
                jsonb_build_object('error', 'Invalid department or employee selection.'));
        END IF;
        SELECT COALESCE(array_agg(DISTINCT value::uuid), ARRAY[]::uuid[])
          INTO v_department_ids
          FROM jsonb_array_elements_text(p_payload->'department_ids') AS a(value);
    END IF;

    IF p_payload ? 'employee_ids' THEN
        IF jsonb_typeof(p_payload->'employee_ids') IS DISTINCT FROM 'array' THEN
            RETURN jsonb_build_object('status', 400, 'body',
                jsonb_build_object('error', 'Invalid department or employee selection.'));
        END IF;
        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(p_payload->'employee_ids') x
             WHERE jsonb_typeof(x) IS DISTINCT FROM 'string'
                OR (x #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        ) THEN
            RETURN jsonb_build_object('status', 400, 'body',
                jsonb_build_object('error', 'Invalid department or employee selection.'));
        END IF;
        SELECT COALESCE(array_agg(DISTINCT value::uuid), ARRAY[]::uuid[])
          INTO v_employee_ids
          FROM jsonb_array_elements_text(p_payload->'employee_ids') AS a(value);
    END IF;

    IF v_scope = 'departments' AND cardinality(v_department_ids) = 0 THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Select at least one department.'));
    END IF;
    IF v_scope = 'individuals' AND cardinality(v_employee_ids) = 0 THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Select at least one employee.'));
    END IF;
    IF v_scope <> 'departments' AND cardinality(v_department_ids) > 0 THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Department IDs are not allowed for this audience scope.'));
    END IF;
    IF v_scope <> 'individuals' AND cardinality(v_employee_ids) > 0 THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Employee IDs are not allowed for this audience scope.'));
    END IF;

    BEGIN
        v_event_date := NULLIF(p_payload->>'event_date', '')::timestamptz;
        v_end_date := NULLIF(p_payload->>'end_date', '')::timestamptz;
        v_expires_at := NULLIF(p_payload->>'expires_at', '')::timestamptz;
    EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_text_representation THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Invalid event date.'));
    END;

    IF v_event_date IS NOT NULL AND v_end_date IS NOT NULL
       AND v_end_date < v_event_date THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'End date cannot be before event date.'));
    END IF;

    IF cardinality(v_department_ids) > 0 THEN
        SELECT count(*) INTO v_count
          FROM public.departments
         WHERE id = ANY(v_department_ids);
        IF v_count <> cardinality(v_department_ids) THEN
            RETURN jsonb_build_object('status', 400, 'body',
                jsonb_build_object('error', 'One or more departments are invalid.'));
        END IF;
    END IF;

    IF cardinality(v_employee_ids) > 0 THEN
        SELECT count(*) INTO v_count
          FROM public.employees
         WHERE id = ANY(v_employee_ids)
           AND status IN ('active', 'on_notice');
        IF v_count <> cardinality(v_employee_ids) THEN
            RETURN jsonb_build_object('status', 400, 'body',
                jsonb_build_object('error', 'One or more selected employees are invalid or inactive.'));
        END IF;
    END IF;

    INSERT INTO public.company_events
        (title, description, event_type, audience_scope, status,
         event_date, end_date, location, expires_at, created_by, published_at)
    VALUES
        (v_title, v_description, v_event_type, v_scope, v_status,
         v_event_date, v_end_date, v_location, v_expires_at, v_actor,
         CASE WHEN v_status = 'published' THEN now() ELSE NULL END)
    RETURNING id, title, description, event_type, status, audience_scope,
              event_date, end_date, location, expires_at, created_by,
              published_at, created_at, updated_at
         INTO v_event;

    IF cardinality(v_department_ids) > 0 THEN
        INSERT INTO public.company_event_departments (event_id, department_id)
        SELECT v_event.id, x FROM unnest(v_department_ids) AS x;
    END IF;

    IF cardinality(v_employee_ids) > 0 THEN
        INSERT INTO public.company_event_employees (event_id, employee_id)
        SELECT v_event.id, x FROM unnest(v_employee_ids) AS x;
    END IF;

    v_event_json := jsonb_build_object(
        'id', v_event.id, 'title', v_event.title,
        'description', v_event.description, 'event_type', v_event.event_type,
        'status', v_event.status, 'audience_scope', v_event.audience_scope,
        'event_date', v_event.event_date, 'end_date', v_event.end_date,
        'location', v_event.location, 'expires_at', v_event.expires_at,
        'created_by', v_event.created_by, 'published_at', v_event.published_at,
        'created_at', v_event.created_at, 'updated_at', v_event.updated_at
    );

    RETURN jsonb_build_object(
        'status', 201,
        'body', jsonb_build_object('success', true, 'event', v_event_json),
        'event', v_event_json
    );
END;
$function$;

-- 6. Update event while preserving the existing audience semantics.
CREATE FUNCTION public.update_company_event_data(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_event_id uuid;
    v_existing record;
    v_event record;
    v_title text;
    v_description text;
    v_event_type text;
    v_scope text;
    v_status text;
    v_location text;
    v_event_date timestamptz;
    v_end_date timestamptz;
    v_expires_at timestamptz;
    v_department_ids uuid[] := ARRAY[]::uuid[];
    v_employee_ids uuid[] := ARRAY[]::uuid[];
    v_count bigint;
    v_event_json jsonb;
BEGIN
    IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object'
       OR COALESCE(p_payload->>'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'A valid event ID is required.'));
    END IF;

    v_actor := public.app_current_actor_id();
    IF v_actor IS NULL THEN
        RETURN jsonb_build_object('status', 401, 'body',
            jsonb_build_object('error', 'Unauthorized.'));
    END IF;

    SELECT lower(role) INTO v_role
      FROM public.profiles
     WHERE id = v_actor
     LIMIT 1;

    IF v_role IS NULL OR v_role NOT IN ('hr', 'ceo') THEN
        RETURN jsonb_build_object('status', 403, 'body',
            jsonb_build_object('error', 'Only HR and CEO can edit or publish events.'));
    END IF;

    v_event_id := (p_payload->>'id')::uuid;

    SELECT id, title, description, event_type, status, audience_scope,
           event_date, end_date, location, expires_at, created_by,
           published_at, created_at, updated_at
      INTO v_existing
      FROM public.company_events
     WHERE id = v_event_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 404, 'body',
            jsonb_build_object('error', 'Company event not found.'));
    END IF;

    v_title := CASE WHEN p_payload ? 'title'
                    THEN btrim(p_payload->>'title') ELSE v_existing.title END;
    v_description := CASE WHEN p_payload ? 'description'
                          THEN COALESCE(NULLIF(btrim(p_payload->>'description'), ''), '')
                          ELSE COALESCE(v_existing.description, '') END;
    v_event_type := COALESCE(p_payload->>'event_type', v_existing.event_type);
    v_scope := COALESCE(p_payload->>'audience_scope', v_existing.audience_scope);
    v_status := COALESCE(p_payload->>'status', v_existing.status);
    v_location := CASE WHEN p_payload ? 'location'
                       THEN NULLIF(btrim(p_payload->>'location'), '')
                       ELSE v_existing.location END;

    IF v_title IS NULL OR v_title = '' OR char_length(v_title) > 200 THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Title is required and must be under 200 characters.'));
    END IF;
    IF v_event_type IS NULL OR v_event_type NOT IN ('event', 'emergency_announcement') THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Invalid event type.'));
    END IF;
    IF v_scope IS NULL OR v_scope NOT IN ('company', 'departments', 'individuals') THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Invalid audience scope.'));
    END IF;
    IF v_event_type = 'event' AND v_scope <> 'company' THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Company events must use company audience scope.'));
    END IF;
    IF v_status IS NULL OR v_status NOT IN ('draft', 'published') THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Invalid event status.'));
    END IF;

    IF p_payload ? 'department_ids' THEN
        IF jsonb_typeof(p_payload->'department_ids') IS DISTINCT FROM 'array'
           OR EXISTS (
               SELECT 1 FROM jsonb_array_elements(p_payload->'department_ids') x
                WHERE jsonb_typeof(x) IS DISTINCT FROM 'string'
                   OR (x #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           ) THEN
            RETURN jsonb_build_object('status', 400, 'body',
                jsonb_build_object('error', 'Invalid department or employee selection.'));
        END IF;
        SELECT COALESCE(array_agg(DISTINCT value::uuid), ARRAY[]::uuid[])
          INTO v_department_ids
          FROM jsonb_array_elements_text(p_payload->'department_ids') AS a(value);
    ELSIF v_scope = v_existing.audience_scope THEN
        SELECT COALESCE(array_agg(department_id), ARRAY[]::uuid[])
          INTO v_department_ids
          FROM public.company_event_departments
         WHERE event_id = v_event_id;
    END IF;

    IF p_payload ? 'employee_ids' THEN
        IF jsonb_typeof(p_payload->'employee_ids') IS DISTINCT FROM 'array'
           OR EXISTS (
               SELECT 1 FROM jsonb_array_elements(p_payload->'employee_ids') x
                WHERE jsonb_typeof(x) IS DISTINCT FROM 'string'
                   OR (x #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           ) THEN
            RETURN jsonb_build_object('status', 400, 'body',
                jsonb_build_object('error', 'Invalid department or employee selection.'));
        END IF;
        SELECT COALESCE(array_agg(DISTINCT value::uuid), ARRAY[]::uuid[])
          INTO v_employee_ids
          FROM jsonb_array_elements_text(p_payload->'employee_ids') AS a(value);
    ELSIF v_scope = v_existing.audience_scope THEN
        SELECT COALESCE(array_agg(employee_id), ARRAY[]::uuid[])
          INTO v_employee_ids
          FROM public.company_event_employees
         WHERE event_id = v_event_id;
    END IF;

    IF v_scope = 'departments' AND cardinality(v_department_ids) = 0 THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Select at least one department.'));
    END IF;
    IF v_scope = 'individuals' AND cardinality(v_employee_ids) = 0 THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Select at least one employee.'));
    END IF;
    IF v_scope <> 'departments' AND cardinality(v_department_ids) > 0 THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Department IDs are not allowed for this audience scope.'));
    END IF;
    IF v_scope <> 'individuals' AND cardinality(v_employee_ids) > 0 THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Employee IDs are not allowed for this audience scope.'));
    END IF;

    BEGIN
        v_event_date := CASE WHEN p_payload ? 'event_date'
                             THEN NULLIF(p_payload->>'event_date', '')::timestamptz
                             ELSE v_existing.event_date END;
        v_end_date := CASE WHEN p_payload ? 'end_date'
                           THEN NULLIF(p_payload->>'end_date', '')::timestamptz
                           ELSE v_existing.end_date END;
        v_expires_at := CASE WHEN p_payload ? 'expires_at'
                             THEN NULLIF(p_payload->>'expires_at', '')::timestamptz
                             ELSE v_existing.expires_at END;
    EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_text_representation THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'Invalid event date.'));
    END;

    IF v_event_date IS NOT NULL AND v_end_date IS NOT NULL
       AND v_end_date < v_event_date THEN
        RETURN jsonb_build_object('status', 400, 'body',
            jsonb_build_object('error', 'End date cannot be before event date.'));
    END IF;

    IF cardinality(v_department_ids) > 0 THEN
        SELECT count(*) INTO v_count
          FROM public.departments
         WHERE id = ANY(v_department_ids);
        IF v_count <> cardinality(v_department_ids) THEN
            RETURN jsonb_build_object('status', 400, 'body',
                jsonb_build_object('error', 'One or more departments are invalid.'));
        END IF;
    END IF;

    IF cardinality(v_employee_ids) > 0 THEN
        SELECT count(*) INTO v_count
          FROM public.employees
         WHERE id = ANY(v_employee_ids)
           AND status IN ('active', 'on_notice');
        IF v_count <> cardinality(v_employee_ids) THEN
            RETURN jsonb_build_object('status', 400, 'body',
                jsonb_build_object('error', 'One or more selected employees are invalid or inactive.'));
        END IF;
    END IF;

    DELETE FROM public.company_event_departments WHERE event_id = v_event_id;
    DELETE FROM public.company_event_employees WHERE event_id = v_event_id;

    IF cardinality(v_department_ids) > 0 THEN
        INSERT INTO public.company_event_departments (event_id, department_id)
        SELECT v_event_id, x FROM unnest(v_department_ids) AS x;
    END IF;
    IF cardinality(v_employee_ids) > 0 THEN
        INSERT INTO public.company_event_employees (event_id, employee_id)
        SELECT v_event_id, x FROM unnest(v_employee_ids) AS x;
    END IF;

    UPDATE public.company_events
       SET title = v_title,
           description = v_description,
           event_type = v_event_type,
           audience_scope = v_scope,
           status = v_status,
           event_date = v_event_date,
           end_date = v_end_date,
           location = v_location,
           expires_at = v_expires_at,
           published_at = CASE
               WHEN v_status = 'draft' THEN NULL
               WHEN published_at IS NULL THEN now()
               ELSE published_at
           END,
           updated_at = now()
     WHERE id = v_event_id
    RETURNING id, title, description, event_type, status, audience_scope,
              event_date, end_date, location, expires_at, created_by,
              published_at, created_at, updated_at
         INTO v_event;

    v_event_json := jsonb_build_object(
        'id', v_event.id, 'title', v_event.title,
        'description', v_event.description, 'event_type', v_event.event_type,
        'status', v_event.status, 'audience_scope', v_event.audience_scope,
        'event_date', v_event.event_date, 'end_date', v_event.end_date,
        'location', v_event.location, 'expires_at', v_event.expires_at,
        'created_by', v_event.created_by, 'published_at', v_event.published_at,
        'created_at', v_event.created_at, 'updated_at', v_event.updated_at
    );

    RETURN jsonb_build_object(
        'status', 200,
        'body', jsonb_build_object('success', true, 'event', v_event_json),
        'event', v_event_json
    );
END;
$function$;

-- 7. Deliver notifications in a separate transaction after the event
-- write has committed. Per-recipient errors are isolated.
CREATE FUNCTION public.notify_company_event_data(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_event record;
    v_employee record;
    v_existing_notification uuid;
    v_title text;
    v_message text;
    v_parts text[] := ARRAY[]::text[];
    v_total integer := 0;
    v_sent integer := 0;
    v_failed integer := 0;
BEGIN
    v_actor := public.app_current_actor_id();
    IF v_actor IS NULL THEN
        RETURN jsonb_build_object('status', 401,
            'body', jsonb_build_object('error', 'Unauthorized.'));
    END IF;

    SELECT lower(role) INTO v_role
      FROM public.profiles
     WHERE id = v_actor
     LIMIT 1;

    IF v_role IS NULL OR v_role NOT IN ('hr', 'ceo') THEN
        RETURN jsonb_build_object('status', 403,
            'body', jsonb_build_object('error', 'Only HR and CEO can send event notifications.'));
    END IF;

    SELECT id, title, description, event_type, status, audience_scope,
           event_date, end_date, location
      INTO v_event
      FROM public.company_events
     WHERE id = p_event_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 404,
            'body', jsonb_build_object('error', 'Company event not found.'));
    END IF;

    IF v_event.status <> 'published' THEN
        RETURN jsonb_build_object('status', 200,
            'body', jsonb_build_object('sent', 0, 'failed', 0));
    END IF;

    v_title := CASE WHEN v_event.event_type = 'event'
        THEN 'New Company Event: ' || v_event.title
        ELSE 'Emergency Announcement: ' || v_event.title
    END;

    IF NULLIF(btrim(v_event.description), '') IS NOT NULL THEN
        v_parts := array_append(v_parts, btrim(v_event.description));
    END IF;
    IF v_event.event_date IS NOT NULL THEN
        v_parts := array_append(v_parts,
            'Date: ' || to_char(v_event.event_date AT TIME ZONE 'Asia/Kolkata',
                                'DD FMMonth YYYY, HH12:MI AM'));
    END IF;
    IF v_event.end_date IS NOT NULL THEN
        v_parts := array_append(v_parts,
            'End: ' || to_char(v_event.end_date AT TIME ZONE 'Asia/Kolkata',
                               'DD FMMonth YYYY, HH12:MI AM'));
    END IF;
    IF v_event.location IS NOT NULL THEN
        v_parts := array_append(v_parts, 'Location: ' || v_event.location);
    END IF;

    v_message := COALESCE(array_to_string(v_parts, E'\n\n'), v_event.title);

    IF v_event.audience_scope = 'company' THEN
        SELECT count(*) INTO v_total
          FROM public.employees
         WHERE status IN ('active', 'on_notice');
    ELSIF v_event.audience_scope = 'departments' THEN
        SELECT count(*) INTO v_total
          FROM public.employees e
         WHERE e.status IN ('active', 'on_notice')
           AND e.department_id IN (
               SELECT department_id
                 FROM public.company_event_departments
                WHERE event_id = p_event_id
           );
    ELSE
        SELECT count(*) INTO v_total
          FROM public.employees e
         WHERE e.status IN ('active', 'on_notice')
           AND e.id IN (
               SELECT employee_id
                 FROM public.company_event_employees
                WHERE event_id = p_event_id
           );
    END IF;

    BEGIN
        FOR v_employee IN
            SELECT DISTINCT e.id, e.user_id
              FROM public.employees e
             WHERE e.status IN ('active', 'on_notice')
               AND (
                   v_event.audience_scope = 'company'
                   OR (v_event.audience_scope = 'departments'
                       AND e.department_id IN (
                           SELECT department_id
                             FROM public.company_event_departments
                            WHERE event_id = p_event_id
                       ))
                   OR (v_event.audience_scope = 'individuals'
                       AND e.id IN (
                           SELECT employee_id
                             FROM public.company_event_employees
                            WHERE event_id = p_event_id
                       ))
               )
        LOOP
            BEGIN
                SELECT id INTO v_existing_notification
                  FROM public.notifications
                 WHERE event_id = p_event_id
                   AND employee_id = v_employee.id
                   AND is_read = false
                 ORDER BY created_at DESC
                 LIMIT 1;

                IF v_existing_notification IS NOT NULL THEN
                    UPDATE public.notifications
                       SET title = v_title,
                           message = v_message,
                           type = 'announcement'
                     WHERE id = v_existing_notification
                       AND is_read = false
                    RETURNING id INTO v_existing_notification;
                END IF;

                IF v_existing_notification IS NULL THEN
                    INSERT INTO public.notifications
                        (event_id, employee_id, recipient_user_id,
                         title, message, type, is_read)
                    VALUES
                        (p_event_id, v_employee.id, v_employee.user_id,
                         v_title, v_message, 'announcement', false);
                END IF;

                v_sent := v_sent + 1;
                v_existing_notification := NULL;
            EXCEPTION WHEN OTHERS THEN
                v_failed := v_failed + 1;
                v_existing_notification := NULL;
            END;
        END LOOP;
    EXCEPTION WHEN OTHERS THEN
        RETURN jsonb_build_object(
            'status', 200,
            'body', jsonb_build_object('sent', 0, 'failed', v_total)
        );
    END;

    RETURN jsonb_build_object(
        'status', 200,
        'body', jsonb_build_object('sent', v_sent, 'failed', v_failed)
    );
END;
$function$;

-- 8. Transfer ownership, revoke public access and expose only execution
-- through the authenticated application login role.
GRANT CREATE ON SCHEMA public TO hrms_company_events_write_fn_owner;

ALTER FUNCTION public.create_company_event_data(jsonb)
OWNER TO hrms_company_events_write_fn_owner;
ALTER FUNCTION public.update_company_event_data(jsonb)
OWNER TO hrms_company_events_write_fn_owner;
ALTER FUNCTION public.notify_company_event_data(uuid)
OWNER TO hrms_company_events_write_fn_owner;

REVOKE CREATE ON SCHEMA public
FROM hrms_company_events_write_fn_owner;

REVOKE ALL ON FUNCTION public.create_company_event_data(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_company_event_data(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.notify_company_event_data(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_company_event_data(jsonb)
TO hrms_app_login;
GRANT EXECUTE ON FUNCTION public.update_company_event_data(jsonb)
TO hrms_app_login;
GRANT EXECUTE ON FUNCTION public.notify_company_event_data(uuid)
TO hrms_app_login;

COMMIT;
