-- HRMS secure Cognito-to-existing-profile mapping.
-- REVIEW CANDIDATE ONLY. DO NOT EXECUTE ON RDS YET.
--
-- Requires:
--   migration 005 signed identity bridge already applied
--   private.identity_hmac_key populated
--   private.identity_assertion_use available
--   private.cognito_profile_map available
--
-- Mapping assertions must be created server-side only, after verifying
-- a Cognito ID token and its email_verified/custom migration claims.

BEGIN;

-- Grant the identity owner access only to the email column needed
-- for matching an existing HRMS profile.
GRANT SELECT (email) ON public.profiles TO hrms_identity_owner;

-- Ensure the existing narrow profile-read policy is present.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'profiles'
          AND policyname = 'hrms_identity_owner_read_profile_id'
    ) THEN
        CREATE POLICY hrms_identity_owner_read_profile_id
            ON public.profiles
            FOR SELECT
            TO hrms_identity_owner
            USING (true);
    END IF;
END
$$;

-- Temporary membership and CREATE permission are required for
-- transferring function ownership to the dedicated NOLOGIN role.
GRANT hrms_identity_owner TO postgres;
GRANT CREATE ON SCHEMA public TO hrms_identity_owner;

CREATE OR REPLACE FUNCTION public.map_cognito_profile()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, extensions
AS $function$
DECLARE
    v_payload text;
    v_signature text;
    v_key_hex text;
    v_expected_signature text;
    v_claims jsonb;

    v_issuer text;
    v_audience text;
    v_cognito_sub text;
    v_email text;
    v_email_verified text;
    v_migrated text;

    v_issued_at bigint;
    v_expires_at bigint;
    v_txid bigint;
    v_current_txid bigint;
    v_jti uuid;
    v_key_id smallint;
    v_now bigint;

    v_profile_count bigint;
    v_profile_id uuid;
    v_existing_profile_id uuid;
    v_existing_enabled boolean;
    v_recorded_txid bigint;
BEGIN
    v_payload := pg_catalog.current_setting(
        'app.mapping_payload', true
    );

    v_signature := pg_catalog.lower(
        pg_catalog.current_setting('app.mapping_signature', true)
    );

    IF v_payload IS NULL
       OR v_signature IS NULL
       OR pg_catalog.length(v_payload) > 4096 THEN
        RAISE EXCEPTION 'HRMS mapping assertion is missing or invalid';
    END IF;

    IF v_signature !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'Invalid HRMS mapping assertion signature';
    END IF;

    BEGIN
        v_claims := v_payload::jsonb;

        IF pg_catalog.jsonb_typeof(v_claims)
            IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'Invalid mapping assertion JSON';
        END IF;

        v_issuer := v_claims ->> 'iss';
        v_audience := v_claims ->> 'aud';
        v_cognito_sub := v_claims ->> 'sub';
        v_email := v_claims ->> 'email';
        v_email_verified := v_claims ->> 'email_verified';
        v_migrated := v_claims ->> 'migrated';

        v_issued_at := (v_claims ->> 'iat')::bigint;
        v_expires_at := (v_claims ->> 'exp')::bigint;
        v_txid := (v_claims ->> 'txid')::bigint;
        v_jti := (v_claims ->> 'jti')::uuid;
        v_key_id := (v_claims ->> 'kid')::smallint;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Invalid HRMS mapping assertion claims';
    END;

    IF v_issuer IS DISTINCT FROM 'hrms-api'
       OR v_audience IS DISTINCT FROM 'hrms-mapping-db'
       OR v_cognito_sub IS NULL
       OR v_cognito_sub = ''
       OR pg_catalog.length(v_cognito_sub) > 256
       OR v_email IS NULL
       OR pg_catalog.length(v_email) > 320
       OR pg_catalog.btrim(v_email) = ''
       OR v_email_verified IS DISTINCT FROM 'true'
       OR v_migrated IS DISTINCT FROM 'true'
       OR v_issued_at IS NULL
       OR v_expires_at IS NULL
       OR v_txid IS NULL
       OR v_jti IS NULL
       OR v_key_id IS NULL THEN
        RAISE EXCEPTION 'Required HRMS mapping claims are missing or invalid';
    END IF;

    -- Bind the assertion to this exact PostgreSQL transaction.
    v_current_txid := pg_catalog.txid_current();

    IF v_txid <> v_current_txid THEN
        RAISE EXCEPTION
            'HRMS mapping assertion belongs to another transaction';
    END IF;

    v_now := pg_catalog.floor(
        pg_catalog.date_part(
            'epoch', pg_catalog.clock_timestamp()
        )
    )::bigint;

    IF v_issued_at > v_now + 30
       OR v_issued_at < v_now - 180
       OR v_expires_at <= v_now
       OR v_expires_at <= v_issued_at
       OR v_expires_at - v_issued_at > 120 THEN
        RAISE EXCEPTION
            'HRMS mapping assertion is expired or outside its validity window';
    END IF;

    SELECT key_hex
      INTO v_key_hex
      FROM private.identity_hmac_key
     WHERE key_id = v_key_id
       AND enabled = true;

    IF v_key_hex IS NULL THEN
        RAISE EXCEPTION 'HRMS mapping signing key is unavailable';
    END IF;

    v_expected_signature := pg_catalog.encode(
        extensions.hmac(
            pg_catalog.convert_to(v_payload, 'UTF8'),
            pg_catalog.decode(v_key_hex, 'hex'),
            'sha256'
        ),
        'hex'
    );

    IF v_signature <> v_expected_signature THEN
        RAISE EXCEPTION 'Invalid HRMS mapping assertion signature';
    END IF;

    -- Reuse the existing one-time assertion table.
    INSERT INTO private.identity_assertion_use (
        jti, txid, expires_at
    )
    VALUES (
        v_jti,
        v_current_txid,
        pg_catalog.to_timestamp(v_expires_at)
    )
    ON CONFLICT (jti) DO NOTHING;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'HRMS mapping assertion has already been used';
    END IF;

    -- Resolve the original HRMS UUID by verified, normalized email.
    WITH matched_profiles AS (
        SELECT id
          FROM public.profiles
         WHERE pg_catalog.lower(pg_catalog.btrim(email))
               = pg_catalog.lower(pg_catalog.btrim(v_email))
         ORDER BY id
    )
    SELECT
        pg_catalog.count(*),
        (pg_catalog.array_agg(id ORDER BY id))[1]
      INTO v_profile_count, v_profile_id
      FROM matched_profiles;

    IF v_profile_count <> 1 OR v_profile_id IS NULL THEN
        RAISE EXCEPTION
            'Verified Cognito email does not match exactly one HRMS profile';
    END IF;

    -- Existing mappings are never silently changed or re-enabled.
    SELECT profile_id, enabled
      INTO v_existing_profile_id, v_existing_enabled
      FROM private.cognito_profile_map
     WHERE cognito_sub = v_cognito_sub;

    IF FOUND THEN
        IF v_existing_profile_id = v_profile_id
           AND v_existing_enabled = true THEN
            RETURN v_profile_id;
        END IF;

        RAISE EXCEPTION
            'Cognito subject already has a different or disabled HRMS mapping';
    END IF;

    -- The unique profile_id constraint prevents two Cognito subjects
    -- from claiming the same HRMS profile.
    BEGIN
        INSERT INTO private.cognito_profile_map (
            cognito_sub,
            profile_id,
            enabled
        )
        VALUES (
            v_cognito_sub,
            v_profile_id,
            true
        );
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION
            'HRMS profile is already mapped to another Cognito subject';
    END;

    RETURN v_profile_id;
END;
$function$;

ALTER FUNCTION public.map_cognito_profile()
    OWNER TO hrms_identity_owner;

REVOKE ALL ON FUNCTION public.map_cognito_profile() FROM PUBLIC;

-- The application can invoke the function but cannot directly access
-- the private mapping or assertion tables.
GRANT USAGE ON SCHEMA public TO hrms_app;
GRANT EXECUTE ON FUNCTION public.map_cognito_profile() TO hrms_app;

REVOKE CREATE ON SCHEMA public FROM hrms_identity_owner;
REVOKE hrms_identity_owner FROM postgres;

COMMENT ON FUNCTION public.map_cognito_profile() IS
'Creates an existing-profile mapping only after validating a short-lived, transaction-bound HMAC-signed Cognito migration assertion.';

COMMIT;
