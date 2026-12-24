BEGIN;

-- Secure root joining API: GET, POST and PATCH.
-- Additive only. Does not modify existing offer/onboarding functions.

GRANT USAGE ON SCHEMA public TO hrms_app;
GRANT CREATE ON SCHEMA public TO hrms_review_fn_owner;

-- Minimum privileges for the SECURITY DEFINER owner.
GRANT SELECT (id, role) ON public.profiles TO hrms_review_fn_owner;

GRANT SELECT ON public.joining_candidates
TO hrms_review_fn_owner;

REVOKE INSERT, UPDATE ON public.joining_candidates
FROM hrms_review_fn_owner;

GRANT INSERT (
  first_name, last_name, personal_email, mobile_number,
  designation, joining_date, probation_period_months,
  annual_ctc, gender, department, employment_type,
  work_location, experience_level, total_experience_years,
  total_experience_months, pf_eligible, esi_eligible,
  pt_eligible, tds_eligible, created_by, status
) ON public.joining_candidates TO hrms_review_fn_owner;

GRANT UPDATE (
  first_name, last_name, mobile_number, gender, designation,
  department, employment_type, work_location, annual_ctc,
  experience_level, total_experience_years,
  total_experience_months, pf_eligible, esi_eligible,
  pt_eligible, tds_eligible
) ON public.joining_candidates TO hrms_review_fn_owner;

GRANT SELECT ON public.departments TO hrms_review_fn_owner;
GRANT SELECT ON public.joining_documents TO hrms_review_fn_owner;
GRANT SELECT ON public.joining_action_tokens TO hrms_review_fn_owner;
GRANT SELECT ON public.joining_onboarding_submissions
TO hrms_review_fn_owner;

-- Function-owner-only RLS policies.
DROP POLICY IF EXISTS hrms_review_joining_root_departments
ON public.departments;
CREATE POLICY hrms_review_joining_root_departments
ON public.departments
FOR SELECT TO hrms_review_fn_owner
USING (true);

DROP POLICY IF EXISTS hrms_review_joining_root_documents
ON public.joining_documents;
CREATE POLICY hrms_review_joining_root_documents
ON public.joining_documents
FOR SELECT TO hrms_review_fn_owner
USING (true);

DROP POLICY IF EXISTS hrms_review_joining_root_action_tokens
ON public.joining_action_tokens;
CREATE POLICY hrms_review_joining_root_action_tokens
ON public.joining_action_tokens
FOR SELECT TO hrms_review_fn_owner
USING (true);

-- GET: candidates, documents and timeline.
CREATE OR REPLACE FUNCTION public.get_joining_candidates(
  p_exclude_moved boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_actor_id uuid;
  v_role text;
  v_candidates jsonb;
BEGIN
  v_actor_id := public.app_current_actor_id();

  SELECT role INTO v_role
  FROM public.profiles
  WHERE id = v_actor_id;

  IF v_role IS DISTINCT FROM 'hr' THEN
    RETURN jsonb_build_object(
      'ok', false, 'status', 403, 'error', 'HR access required'
    );
  END IF;

  SELECT COALESCE(jsonb_agg(q.candidate_json ORDER BY q.created_at DESC), '[]'::jsonb)
  INTO v_candidates
  FROM (
    SELECT
      c.created_at,
      to_jsonb(c) || jsonb_build_object(
        'joining_documents',
        COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', d.id,
              'candidate_id', d.candidate_id,
              'document_type', d.document_type,
              'version', d.version,
              'created_at', d.created_at,
              'sent_at', d.sent_at,
              'file_name', d.file_name,
              'mime_type', d.mime_type
            ) ORDER BY d.version DESC
          )
          FROM public.joining_documents d
          WHERE d.candidate_id = c.id
            AND d.document_type IN (
              'offer_letter', 'joining_letter', 'resume',
              'experience_document'
            )
        ), '[]'::jsonb),
        'timeline_history',
        jsonb_build_object(
          'offer_sent_at', (
            SELECT d.sent_at
            FROM public.joining_documents d
            WHERE d.candidate_id = c.id
              AND d.document_type = 'offer_letter'
              AND d.sent_at IS NOT NULL
            ORDER BY d.version DESC
            LIMIT 1
          ),
          'offer_accepted_at', COALESCE(
            (
              SELECT t.used_at
              FROM public.joining_action_tokens t
              WHERE t.candidate_id = c.id
                AND t.action = 'accept_offer'
                AND t.used_at IS NOT NULL
              ORDER BY t.used_at DESC
              LIMIT 1
            ),
            CASE
              WHEN c.status = 'offer_accepted'
                OR c.add_employee_moved_at IS NOT NULL
              THEN COALESCE(c.add_employee_moved_at, c.updated_at)
              ELSE NULL
            END
          ),
          'onboarding_submitted_at', COALESCE(
            (
              SELECT s.created_at
              FROM public.joining_onboarding_submissions s
              WHERE s.candidate_id = c.id
              ORDER BY s.created_at DESC
              LIMIT 1
            ),
            CASE
              WHEN c.onboarding_status IN ('submitted', 'verified')
              THEN COALESCE(c.onboarding_verified_at, c.updated_at)
              ELSE NULL
            END
          ),
          'onboarding_verified_at', c.onboarding_verified_at,
          'joining_letter_sent_at', COALESCE(
            c.joining_letter_sent_at,
            (
              SELECT d.sent_at
              FROM public.joining_documents d
              WHERE d.candidate_id = c.id
                AND d.document_type = 'joining_letter'
                AND d.sent_at IS NOT NULL
              ORDER BY d.version DESC
              LIMIT 1
            )
          )
        )
      ) AS candidate_json
    FROM public.joining_candidates c
    WHERE NOT COALESCE(p_exclude_moved, false)
       OR c.add_employee_moved_at IS NULL
  ) q;

  RETURN jsonb_build_object('ok', true, 'candidates', v_candidates);
END;
$function$;

-- POST: create candidate. CTC is already converted to rupees by the API.
CREATE OR REPLACE FUNCTION public.create_joining_candidate(p_data jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_actor_id uuid;
  v_role text;
  v_department text;
  v_department_count integer;
  v_candidate public.joining_candidates%ROWTYPE;
BEGIN
  v_actor_id := public.app_current_actor_id();

  SELECT role INTO v_role
  FROM public.profiles
  WHERE id = v_actor_id;

  IF v_role IS DISTINCT FROM 'hr' THEN
    RETURN jsonb_build_object(
      'ok', false, 'status', 403, 'error', 'HR access required'
    );
  END IF;

  SELECT count(*), min(name)
  INTO v_department_count, v_department
  FROM public.departments
  WHERE lower(btrim(name)) =
    CASE
      WHEN lower(btrim(p_data->>'department')) = 'human resources'
      THEN 'hr'
      ELSE lower(btrim(p_data->>'department'))
    END;

  IF v_department_count <> 1 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'error', format(
        'Department "%s" is not available. Please select a valid department.',
        p_data->>'department'
      )
    );
  END IF;

  INSERT INTO public.joining_candidates (
    first_name, last_name, personal_email, mobile_number,
    designation, joining_date, probation_period_months,
    annual_ctc, gender, department, employment_type,
    work_location, experience_level, total_experience_years,
    total_experience_months, pf_eligible, esi_eligible,
    pt_eligible, tds_eligible, created_by, status
  )
  VALUES (
    p_data->>'first_name',
    p_data->>'last_name',
    p_data->>'personal_email',
    p_data->>'mobile_number',
    p_data->>'designation',
    NULL,
    NULL,
    (p_data->>'annual_ctc')::numeric,
    p_data->>'gender',
    v_department,
    p_data->>'employment_type',
    p_data->>'work_location',
    p_data->>'experience_level',
    (p_data->>'total_experience_years')::numeric,
    (p_data->>'total_experience_months')::integer,
    (p_data->>'pf_eligible')::boolean,
    (p_data->>'esi_eligible')::boolean,
    (p_data->>'pt_eligible')::boolean,
    (p_data->>'tds_eligible')::boolean,
    v_actor_id,
    'selected'
  )
  RETURNING * INTO v_candidate;

  RETURN jsonb_build_object('ok', true, 'candidate', to_jsonb(v_candidate));
END;
$function$;

-- PATCH: lock candidate row and enforce editable status atomically.
-- Missing experience values preserve the stored values.
CREATE OR REPLACE FUNCTION public.update_joining_candidate_offer_details(
  p_candidate_id uuid,
  p_data jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_actor_id uuid;
  v_role text;
  v_department text;
  v_department_count integer;
  v_candidate public.joining_candidates%ROWTYPE;
  v_level text;
  v_years numeric;
  v_months integer;
BEGIN
  v_actor_id := public.app_current_actor_id();

  SELECT role INTO v_role
  FROM public.profiles
  WHERE id = v_actor_id;

  IF v_role IS DISTINCT FROM 'hr' THEN
    RETURN jsonb_build_object(
      'ok', false, 'status', 403, 'error', 'HR access required'
    );
  END IF;

  SELECT * INTO v_candidate
  FROM public.joining_candidates
  WHERE id = p_candidate_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false, 'status', 404, 'error', 'Joining candidate not found.'
    );
  END IF;

  IF v_candidate.status NOT IN ('selected', 'offer_sent') THEN
    RETURN jsonb_build_object(
      'ok', false, 'status', 409,
      'error', 'This candidate can no longer be edited.'
    );
  END IF;

  SELECT count(*), min(name)
  INTO v_department_count, v_department
  FROM public.departments
  WHERE lower(btrim(name)) =
    CASE
      WHEN lower(btrim(p_data->>'department')) = 'human resources'
      THEN 'hr'
      ELSE lower(btrim(p_data->>'department'))
    END;

  IF v_department_count <> 1 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'error', format(
        'Department "%s" is not available. Please select a valid department.',
        p_data->>'department'
      )
    );
  END IF;

  v_level := COALESCE(
    NULLIF(lower(btrim(p_data->>'experience_level')), ''),
    v_candidate.experience_level,
    'fresher'
  );

  IF v_level NOT IN ('fresher', 'experienced') THEN
    RETURN jsonb_build_object(
      'ok', false, 'status', 400,
      'error', 'Select a valid experience level: Fresher or Experienced.'
    );
  END IF;

  BEGIN
    v_years := COALESCE(
      NULLIF(p_data->>'total_experience_years', '')::numeric,
      v_candidate.total_experience_years,
      0
    );
    v_months := COALESCE(
      NULLIF(p_data->>'total_experience_months', '')::integer,
      v_candidate.total_experience_months,
      0
    );
  EXCEPTION
    WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RETURN jsonb_build_object(
        'ok', false, 'status', 400,
        'error', 'Enter valid experience. Years must be 0–50 and months 0–11.'
      );
  END;

  IF v_years <> trunc(v_years)
     OR v_years < 0 OR v_years > 50
     OR v_months < 0 OR v_months > 11
  THEN
    RETURN jsonb_build_object(
      'ok', false, 'status', 400,
      'error', 'Enter valid experience. Years must be 0–50 and months 0–11.'
    );
  END IF;

  IF v_level = 'fresher' AND (v_years <> 0 OR v_months <> 0) THEN
    RETURN jsonb_build_object(
      'ok', false, 'status', 400,
      'error', 'Fresher candidates must have 0 years and 0 months of experience.'
    );
  END IF;

  IF v_level = 'experienced' AND v_years = 0 AND v_months = 0 THEN
    RETURN jsonb_build_object(
      'ok', false, 'status', 400,
      'error', 'Experienced candidates must have at least 1 month of experience.'
    );
  END IF;

  UPDATE public.joining_candidates
  SET
    first_name = p_data->>'first_name',
    last_name = p_data->>'last_name',
    mobile_number = p_data->>'mobile_number',
    gender = p_data->>'gender',
    designation = p_data->>'designation',
    department = v_department,
    employment_type = p_data->>'employment_type',
    work_location = p_data->>'work_location',
    annual_ctc = (p_data->>'annual_ctc')::numeric,
    experience_level = v_level,
    total_experience_years = v_years,
    total_experience_months = v_months,
    pf_eligible = (p_data->>'pf_eligible')::boolean,
    esi_eligible = (p_data->>'esi_eligible')::boolean,
    pt_eligible = (p_data->>'pt_eligible')::boolean,
    tds_eligible = (p_data->>'tds_eligible')::boolean
  WHERE id = p_candidate_id
    AND status IN ('selected', 'offer_sent')
  RETURNING * INTO v_candidate;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false, 'status', 409,
      'error', 'This candidate can no longer be edited.'
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'message', 'Candidate offer details updated successfully.',
    'candidate', to_jsonb(v_candidate)
  );
END;
$function$;

-- Transfer ownership and restrict execution.
ALTER FUNCTION public.get_joining_candidates(boolean)
  OWNER TO hrms_review_fn_owner;
ALTER FUNCTION public.create_joining_candidate(jsonb)
  OWNER TO hrms_review_fn_owner;
ALTER FUNCTION public.update_joining_candidate_offer_details(uuid, jsonb)
  OWNER TO hrms_review_fn_owner;

ALTER FUNCTION public.get_joining_candidates(boolean)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.create_joining_candidate(jsonb)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.update_joining_candidate_offer_details(uuid, jsonb)
  SET search_path = pg_catalog, public;

REVOKE ALL ON FUNCTION public.get_joining_candidates(boolean)
  FROM PUBLIC, hrms_candidate_service, hrms_candidate_login;
REVOKE ALL ON FUNCTION public.create_joining_candidate(jsonb)
  FROM PUBLIC, hrms_candidate_service, hrms_candidate_login;
REVOKE ALL ON FUNCTION public.update_joining_candidate_offer_details(uuid, jsonb)
  FROM PUBLIC, hrms_candidate_service, hrms_candidate_login;

GRANT EXECUTE ON FUNCTION public.get_joining_candidates(boolean)
  TO hrms_app;
GRANT EXECUTE ON FUNCTION public.create_joining_candidate(jsonb)
  TO hrms_app;
GRANT EXECUTE ON FUNCTION public.update_joining_candidate_offer_details(uuid, jsonb)
  TO hrms_app;

REVOKE CREATE ON SCHEMA public FROM hrms_review_fn_owner;

COMMIT;
