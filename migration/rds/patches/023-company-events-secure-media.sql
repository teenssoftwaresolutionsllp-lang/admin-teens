BEGIN;

-- ============================================================
-- 023: Company Events secure S3 media operations.
-- Depends on 018, 019 and 020.
-- Additive review patch. Do not execute against RDS yet.
-- ============================================================

DO $preflight$
BEGIN
    IF to_regclass('public.company_events') IS NULL
       OR to_regclass('public.company_event_media') IS NULL
       OR to_regclass('public.profiles') IS NULL THEN
        RAISE EXCEPTION 'Company Events media prerequisite tables are missing';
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
    ) OR NOT EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'company_event_media'
           AND column_name = 'uploaded_by'
    ) THEN
        RAISE EXCEPTION 'Patches 018 and 019 must be applied first';
    END IF;

    IF to_regprocedure('public.app_current_actor_id()') IS NULL THEN
        RAISE EXCEPTION 'Cognito actor identity function is missing';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app_login')
       OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app') THEN
        RAISE EXCEPTION 'Required HRMS application roles are missing';
    END IF;

    IF to_regprocedure('public.authorize_company_event_media_upload(uuid)') IS NOT NULL
       OR to_regprocedure('public.insert_company_event_media_data(jsonb)') IS NOT NULL
       OR to_regprocedure('public.get_company_event_media_object_data(uuid)') IS NOT NULL THEN
        RAISE EXCEPTION 'One or more patch 023 functions already exist; refusing replacement';
    END IF;
END;
$preflight$;

-- 1. Dedicated isolated function owner.
DO $role$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
         WHERE rolname = 'hrms_company_events_media_fn_owner'
    ) THEN
        CREATE ROLE hrms_company_events_media_fn_owner
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOINHERIT NOBYPASSRLS;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_roles
         WHERE rolname = 'hrms_company_events_media_fn_owner'
           AND (rolcanlogin OR rolsuper OR rolcreatedb
                OR rolcreaterole OR rolinherit OR rolbypassrls)
    ) THEN
        RAISE EXCEPTION 'Company Events media function owner has unsafe role attributes';
    END IF;

    IF pg_has_role('hrms_app_login', 'hrms_company_events_media_fn_owner', 'MEMBER')
       OR pg_has_role('hrms_app', 'hrms_company_events_media_fn_owner', 'MEMBER') THEN
        RAISE EXCEPTION 'Application roles must not be members of the media function-owner role';
    END IF;
END;
$role$;

GRANT hrms_company_events_media_fn_owner TO postgres;
GRANT USAGE ON SCHEMA public TO hrms_company_events_media_fn_owner;
GRANT EXECUTE ON FUNCTION public.app_current_actor_id()
TO hrms_company_events_media_fn_owner;

-- 2. Minimal column privileges.
GRANT SELECT (id, role)
ON public.profiles TO hrms_company_events_media_fn_owner;

GRANT SELECT (id, event_type, status, expires_at)
ON public.company_events TO hrms_company_events_media_fn_owner;

GRANT SELECT (
    id, event_id, image_url, s3_key, cloudinary_public_id,
    alt_text, sort_order, created_at, upload_status, uploaded_by
)
ON public.company_event_media TO hrms_company_events_media_fn_owner;

GRANT INSERT (
    id, event_id, image_url, s3_key, cloudinary_public_id,
    alt_text, upload_status, uploaded_by
)
ON public.company_event_media TO hrms_company_events_media_fn_owner;

-- 3. RLS policies for this function owner only.
DO $policies$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = 'profiles'
           AND policyname = 'company_events_media_owner_profiles'
    ) THEN
        CREATE POLICY company_events_media_owner_profiles
        ON public.profiles FOR SELECT
        TO hrms_company_events_media_fn_owner
        USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = 'company_events'
           AND policyname = 'company_events_media_owner_events'
    ) THEN
        CREATE POLICY company_events_media_owner_events
        ON public.company_events FOR SELECT
        TO hrms_company_events_media_fn_owner
        USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = 'company_event_media'
           AND policyname = 'company_events_media_owner_read'
    ) THEN
        CREATE POLICY company_events_media_owner_read
        ON public.company_event_media FOR SELECT
        TO hrms_company_events_media_fn_owner
        USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = 'company_event_media'
           AND policyname = 'company_events_media_owner_insert'
    ) THEN
        CREATE POLICY company_events_media_owner_insert
        ON public.company_event_media FOR INSERT
        TO hrms_company_events_media_fn_owner
        WITH CHECK (true);
    END IF;
END;
$policies$;

-- 4. Preflight authorization before the application uploads to S3.
CREATE FUNCTION public.authorize_company_event_media_upload(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_count bigint;
BEGIN
    v_actor := public.app_current_actor_id();

    IF v_actor IS NULL THEN
        RETURN jsonb_build_object(
            'status', 401,
            'body', jsonb_build_object('error', 'Unauthorized.')
        );
    END IF;

    SELECT lower(role)
      INTO v_role
      FROM public.profiles
     WHERE id = v_actor;

    IF coalesce(v_role, '') NOT IN ('hr', 'ceo') THEN
        RETURN jsonb_build_object(
            'status', 403,
            'body', jsonb_build_object(
                'error', 'You are not authorized to upload event images.'
            )
        );
    END IF;

    IF p_event_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.company_events WHERE id = p_event_id
    ) THEN
        RETURN jsonb_build_object(
            'status', 404,
            'body', jsonb_build_object('error', 'Event not found.')
        );
    END IF;

    SELECT count(*)
      INTO v_count
      FROM public.company_event_media
     WHERE event_id = p_event_id;

    IF v_count >= 10 THEN
        RETURN jsonb_build_object(
            'status', 400,
            'body', jsonb_build_object(
                'error', 'An event can have a maximum of 10 images.'
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'status', 200,
        'body', jsonb_build_object('authorized', true)
    );
END;
$function$;

-- 5. Insert media after S3 upload. The advisory transaction lock
-- serializes concurrent uploads for the same event. The limit is
-- rechecked here and is authoritative.
CREATE FUNCTION public.insert_company_event_media_data(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_event_id uuid;
    v_media_id uuid;
    v_image_url text;
    v_s3_key text;
    v_alt_text text;
    v_count bigint;
    v_media public.company_event_media%ROWTYPE;
BEGIN
    v_actor := public.app_current_actor_id();

    IF v_actor IS NULL THEN
        RETURN jsonb_build_object(
            'status', 401,
            'body', jsonb_build_object('error', 'Unauthorized.')
        );
    END IF;

    SELECT lower(role)
      INTO v_role
      FROM public.profiles
     WHERE id = v_actor;

    IF coalesce(v_role, '') NOT IN ('hr', 'ceo') THEN
        RETURN jsonb_build_object(
            'status', 403,
            'body', jsonb_build_object(
                'error', 'You are not authorized to upload event images.'
            )
        );
    END IF;

    IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object'
       OR coalesce(p_payload->>'event_id', '') !~*
          '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR coalesce(p_payload->>'id', '') !~*
          '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN jsonb_build_object(
            'status', 400,
            'body', jsonb_build_object('error', 'Invalid event or media ID.')
        );
    END IF;

    v_event_id := (p_payload->>'event_id')::uuid;
    v_media_id := (p_payload->>'id')::uuid;
    v_image_url := p_payload->>'image_url';
    v_s3_key := p_payload->>'s3_key';
    v_alt_text := nullif(btrim(p_payload->>'alt_text'), '');

    IF v_image_url IS DISTINCT FROM
       '/api/company-events/media/' || v_media_id::text
       OR v_s3_key IS NULL
       OR v_s3_key !~ (
           '^company-events/' || v_event_id::text ||
           '/' || v_media_id::text || '\.(jpg|png|webp)$'
       )
       OR (v_alt_text IS NOT NULL AND char_length(v_alt_text) > 250) THEN
        RETURN jsonb_build_object(
            'status', 400,
            'body', jsonb_build_object('error', 'Invalid event image metadata.')
        );
    END IF;

    -- One lock namespace per event. Hash collisions only serialize
    -- unrelated uploads; they do not weaken the image-count limit.
    PERFORM pg_advisory_xact_lock(
        hashtextextended('company-event-media:' || v_event_id::text, 0)
    );

    IF NOT EXISTS (
        SELECT 1 FROM public.company_events WHERE id = v_event_id
    ) THEN
        RETURN jsonb_build_object(
            'status', 404,
            'body', jsonb_build_object('error', 'Event not found.')
        );
    END IF;

    SELECT count(*)
      INTO v_count
      FROM public.company_event_media
     WHERE event_id = v_event_id;

    IF v_count >= 10 THEN
        RETURN jsonb_build_object(
            'status', 400,
            'body', jsonb_build_object(
                'error', 'An event can have a maximum of 10 images.'
            )
        );
    END IF;

    INSERT INTO public.company_event_media (
        id, event_id, image_url, s3_key, cloudinary_public_id,
        alt_text, upload_status, uploaded_by
    )
    VALUES (
        v_media_id, v_event_id, v_image_url, v_s3_key, '',
        v_alt_text, 'ready', v_actor
    )
    RETURNING * INTO v_media;

    RETURN jsonb_build_object(
        'status', 201,
        'body', jsonb_build_object(
            'message', 'Event image uploaded successfully.',
            'media', jsonb_build_object(
                'id', v_media.id,
                'event_id', v_media.event_id,
                'image_url', v_media.image_url,
                'cloudinary_public_id', v_media.cloudinary_public_id,
                's3_key', v_media.s3_key,
                'alt_text', v_media.alt_text,
                'sort_order', v_media.sort_order,
                'created_at', v_media.created_at
            )
        )
    );
END;
$function$;

-- 6. Retrieve only ready media belonging to a published, unexpired
-- normal event. This preserves the existing media GET visibility rule.
CREATE FUNCTION public.get_company_event_media_object_data(p_media_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_s3_key text;
BEGIN
    IF public.app_current_actor_id() IS NULL THEN
        RETURN jsonb_build_object(
            'status', 401,
            'body', jsonb_build_object('error', 'Unauthorized.')
        );
    END IF;

    SELECT m.s3_key
      INTO v_s3_key
      FROM public.company_event_media m
      JOIN public.company_events e ON e.id = m.event_id
     WHERE m.id = p_media_id
       AND m.upload_status = 'ready'
       AND m.s3_key IS NOT NULL
       AND e.event_type = 'event'
       AND e.status = 'published'
       AND (e.expires_at IS NULL OR e.expires_at > now());

    IF v_s3_key IS NULL THEN
        RETURN jsonb_build_object(
            'status', 404,
            'body', jsonb_build_object(
                'error', 'Event image is not available.'
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'status', 200,
        's3_key', v_s3_key
    );
END;
$function$;

-- 7. Transfer ownership and restrict execution to the application login.
GRANT CREATE ON SCHEMA public TO hrms_company_events_media_fn_owner;

ALTER FUNCTION public.authorize_company_event_media_upload(uuid)
OWNER TO hrms_company_events_media_fn_owner;

ALTER FUNCTION public.insert_company_event_media_data(jsonb)
OWNER TO hrms_company_events_media_fn_owner;

ALTER FUNCTION public.get_company_event_media_object_data(uuid)
OWNER TO hrms_company_events_media_fn_owner;

REVOKE CREATE ON SCHEMA public
FROM hrms_company_events_media_fn_owner;

REVOKE ALL ON FUNCTION public.authorize_company_event_media_upload(uuid)
FROM PUBLIC;

REVOKE ALL ON FUNCTION public.insert_company_event_media_data(jsonb)
FROM PUBLIC;

REVOKE ALL ON FUNCTION public.get_company_event_media_object_data(uuid)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.authorize_company_event_media_upload(uuid)
TO hrms_app_login;

GRANT EXECUTE ON FUNCTION public.insert_company_event_media_data(jsonb)
TO hrms_app_login;

GRANT EXECUTE ON FUNCTION public.get_company_event_media_object_data(uuid)
TO hrms_app_login;

COMMIT;
