-- Secure HR-declared candidate experience update.
-- Apply after 009-secure-cognito-candidate-review.sql.
-- Additive patch; does not execute against RDS.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hrms_review_fn_owner') THEN
    RAISE EXCEPTION 'Required role hrms_review_fn_owner is missing.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app') THEN
    RAISE EXCEPTION 'Required role hrms_app is missing.';
  END IF;

  IF to_regprocedure('public.app_current_actor_id()') IS NULL THEN
    RAISE EXCEPTION 'Signed Cognito identity helper is missing.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'joining_candidates'
      AND c.relrowsecurity
      AND NOT c.relforcerowsecurity
  ) THEN
    RAISE EXCEPTION 'joining_candidates RLS configuration is missing or unexpected.';
  END IF;
END;
$$;

-- Restrict the existing review function owner to the two experience columns.
GRANT SELECT (id, experience_level, total_experience_years, total_experience_months)
ON public.joining_candidates TO hrms_review_fn_owner;

GRANT UPDATE (total_experience_years, total_experience_months)
ON public.joining_candidates TO hrms_review_fn_owner;

CREATE OR REPLACE FUNCTION public.update_candidate_declared_experience(
  p_candidate_id uuid,
  p_actor_user_id uuid,
  p_years integer,
  p_months integer
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_actor_id uuid;
  v_actor_role text;
  v_candidate public.joining_candidates%ROWTYPE;
BEGIN
  v_actor_id := public.app_current_actor_id();

  SELECT lower(p.role)
    INTO v_actor_role
    FROM public.profiles p
   WHERE p.id = v_actor_id;

  IF v_actor_id IS NULL OR coalesce(v_actor_role, '') NOT IN ('hr', 'ceo') THEN
    RAISE EXCEPTION 'HR or CEO access required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_actor_user_id IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH'
      USING ERRCODE = '42501';
  END IF;

  IF p_years IS NULL OR p_years < 0 OR p_years > 50
     OR p_months IS NULL OR p_months < 0 OR p_months > 11 THEN
    RAISE EXCEPTION 'Invalid experience values.'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
    INTO v_candidate
    FROM public.joining_candidates
   WHERE id = p_candidate_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Joining candidate not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF lower(coalesce(v_candidate.experience_level, '')) = 'fresher'
     AND (p_years <> 0 OR p_months <> 0) THEN
    RAISE EXCEPTION 'A fresher must have zero years and zero months of experience.'
      USING ERRCODE = '22023';
  END IF;

  IF lower(coalesce(v_candidate.experience_level, '')) = 'experienced'
     AND p_years = 0 AND p_months = 0 THEN
    RAISE EXCEPTION 'An experienced candidate must have experience greater than zero.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.joining_candidates
     SET total_experience_years = p_years,
         total_experience_months = p_months
   WHERE id = p_candidate_id;

  RETURN jsonb_build_object(
    'id', p_candidate_id,
    'total_experience_years', p_years,
    'total_experience_months', p_months
  );
END;
$function$;

GRANT CREATE ON SCHEMA public TO hrms_review_fn_owner;

ALTER FUNCTION public.update_candidate_declared_experience(uuid, uuid, integer, integer)
  OWNER TO hrms_review_fn_owner;
REVOKE CREATE ON SCHEMA public FROM hrms_review_fn_owner;

REVOKE ALL ON FUNCTION public.update_candidate_declared_experience(uuid, uuid, integer, integer)
  FROM PUBLIC, hrms_candidate_service, hrms_candidate_login;

GRANT EXECUTE ON FUNCTION public.update_candidate_declared_experience(uuid, uuid, integer, integer)
  TO hrms_app;

COMMIT;
