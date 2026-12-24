-- Secure Add Employee page reads for Cognito-authenticated HR and CEO.
-- Additive only. Uses the existing signed actor identity and review function owner.

BEGIN;

GRANT USAGE ON SCHEMA public TO hrms_review_fn_owner;
GRANT SELECT (id, role) ON public.profiles TO hrms_review_fn_owner;
GRANT SELECT ON public.joining_candidates TO hrms_review_fn_owner;
GRANT SELECT ON public.joining_documents TO hrms_review_fn_owner;
GRANT SELECT ON public.joining_action_tokens TO hrms_review_fn_owner;
GRANT SELECT ON public.joining_onboarding_submissions TO hrms_review_fn_owner;
GRANT SELECT ON public.joining_onboarding_documents TO hrms_review_fn_owner;
GRANT SELECT (email) ON public.employees TO hrms_review_fn_owner;
GRANT EXECUTE ON FUNCTION public.app_current_actor_id()
TO hrms_review_fn_owner;

CREATE OR REPLACE FUNCTION public.get_add_employee_page_data(
  p_candidate_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_actor_id uuid;
  v_role text;
  v_candidates jsonb := '[]'::jsonb;
  v_candidate public.joining_candidates%ROWTYPE;
  v_candidate_found boolean := false;
  v_offer jsonb := NULL;
  v_submission jsonb := NULL;
  v_submission_history jsonb := '[]'::jsonb;
  v_onboarding_documents jsonb := '[]'::jsonb;
  v_submission_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  v_actor_id := public.app_current_actor_id();

  SELECT p.role
    INTO v_role
    FROM public.profiles p
   WHERE p.id = v_actor_id;

  IF lower(COALESCE(v_role, '')) NOT IN ('hr', 'ceo') THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 403,
      'error', 'HR or CEO access required'
    );
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      to_jsonb(c) || jsonb_build_object(
        'timeline_history',
        jsonb_build_object(
          'offer_sent_at', (
            SELECT d.sent_at
              FROM public.joining_documents d
             WHERE d.candidate_id = c.id
               AND d.document_type = 'offer_letter'
               AND d.sent_at IS NOT NULL
             ORDER BY d.created_at DESC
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
            c.add_employee_moved_at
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
              THEN COALESCE(c.onboarding_verified_at, c.add_employee_moved_at)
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
               ORDER BY d.created_at DESC
               LIMIT 1
            )
          )
        )
      )
      ORDER BY c.add_employee_moved_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_candidates
  FROM public.joining_candidates c
  WHERE c.add_employee_moved_at IS NOT NULL
    AND c.employee_record_id IS NULL
    AND c.status IN ('offer_accepted', 'joining_letter_sent')
    AND COALESCE(c.conversion_status, '') NOT IN ('processing', 'completed');

  IF p_candidate_id IS NOT NULL THEN
    SELECT c.*
      INTO v_candidate
      FROM public.joining_candidates c
     WHERE c.id = p_candidate_id
       AND c.add_employee_moved_at IS NOT NULL
       AND c.employee_record_id IS NULL
       AND c.status IN ('offer_accepted', 'joining_letter_sent')
       AND COALESCE(c.conversion_status, '') NOT IN ('processing', 'completed')
     LIMIT 1;

    v_candidate_found := FOUND;

    IF v_candidate_found THEN
      IF v_candidate.accepted_offer_document_id IS NOT NULL THEN
        SELECT jsonb_build_object(
          'id', d.id,
          'document_type', d.document_type,
          'sent_at', d.sent_at,
          'offer_snapshot', d.offer_snapshot
        )
        INTO v_offer
        FROM public.joining_documents d
        WHERE d.id = v_candidate.accepted_offer_document_id
          AND d.candidate_id = v_candidate.id
        LIMIT 1;
      END IF;

      IF v_candidate.onboarding_submission_id IS NOT NULL THEN
        SELECT jsonb_build_object(
          'id', s.id,
          'version', s.version,
          'status', s.status,
          'submission_data', s.submission_data,
          'created_at', s.created_at,
          'updated_at', s.updated_at,
          'employment_verification_status', s.employment_verification_status,
          'employment_verified_at', s.employment_verified_at,
          'employment_verified_by', s.employment_verified_by,
          'employment_review_notes', s.employment_review_notes,
          'personal_verification_status', s.personal_verification_status,
          'personal_verified_at', s.personal_verified_at,
          'personal_verified_by', s.personal_verified_by,
          'personal_review_notes', s.personal_review_notes,
          'address_verification_status', s.address_verification_status,
          'address_verified_at', s.address_verified_at,
          'address_verified_by', s.address_verified_by,
          'address_review_notes', s.address_review_notes,
          'bank_verification_status', s.bank_verification_status,
          'bank_verified_at', s.bank_verified_at,
          'bank_verified_by', s.bank_verified_by,
          'bank_review_notes', s.bank_review_notes,
          'identity_verification_status', s.identity_verification_status,
          'identity_verified_at', s.identity_verified_at,
          'identity_verified_by', s.identity_verified_by,
          'identity_review_notes', s.identity_review_notes,
          'education_verification_status', s.education_verification_status,
          'education_verified_at', s.education_verified_at,
          'education_verified_by', s.education_verified_by,
          'education_review_notes', s.education_review_notes,
          'emergency_verification_status', s.emergency_verification_status,
          'emergency_verified_at', s.emergency_verified_at,
          'emergency_verified_by', s.emergency_verified_by,
          'emergency_review_notes', s.emergency_review_notes
        )
        INTO v_submission
        FROM public.joining_onboarding_submissions s
        WHERE s.id = v_candidate.onboarding_submission_id
          AND s.candidate_id = v_candidate.id
        LIMIT 1;

        SELECT COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'id', h.id,
              'supersedes_submission_id', h.supersedes_submission_id
            )
          ),
          '[]'::jsonb
        )
        INTO v_submission_history
        FROM public.joining_onboarding_submissions h
        WHERE h.candidate_id = v_candidate.id;

        WITH RECURSIVE submission_chain(
          id, supersedes_submission_id, depth, visited
        ) AS (
          SELECT s.id,
                 s.supersedes_submission_id,
                 1,
                 ARRAY[s.id]::uuid[]
            FROM public.joining_onboarding_submissions s
           WHERE s.id = v_candidate.onboarding_submission_id
             AND s.candidate_id = v_candidate.id

          UNION ALL

          SELECT parent.id,
                 parent.supersedes_submission_id,
                 chain.depth + 1,
                 chain.visited || parent.id
            FROM submission_chain chain
            JOIN public.joining_onboarding_submissions parent
              ON parent.id = chain.supersedes_submission_id
             AND parent.candidate_id = v_candidate.id
           WHERE chain.depth < 20
             AND NOT (parent.id = ANY(chain.visited))
        )
        SELECT COALESCE(
          array_agg(id ORDER BY depth),
          ARRAY[]::uuid[]
        )
        INTO v_submission_ids
        FROM submission_chain;

        SELECT COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'id', d.id,
              'document_type', d.document_type,
              'employment_record_id', d.employment_record_id,
              'version', d.version,
              'original_file_name', d.original_file_name,
              'mime_type', d.mime_type,
              'file_size_bytes', d.file_size_bytes,
              'verification_status', d.verification_status,
              'uploaded_at', d.uploaded_at,
              'created_at', d.created_at,
              'reviewed_at', d.reviewed_at,
              'review_reason', d.review_reason,
              'correction_instructions', d.correction_instructions,
              'resubmission_requested_at', d.resubmission_requested_at,
              'resubmission_requested_by', d.resubmission_requested_by,
              'resubmission_instructions', d.resubmission_instructions
            )
            ORDER BY d.uploaded_at DESC
          ),
          '[]'::jsonb
        )
        INTO v_onboarding_documents
        FROM public.joining_onboarding_documents d
        WHERE d.candidate_id = v_candidate.id
          AND d.submission_id = ANY(v_submission_ids);
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'role', v_role,
    'candidates', v_candidates,
    'candidate_found', v_candidate_found,
    'offer', v_offer,
    'submission', v_submission,
    'submission_history', v_submission_history,
    'onboarding_documents', v_onboarding_documents
  );
END;
$function$;

ALTER FUNCTION public.get_add_employee_page_data(uuid)
  OWNER TO hrms_review_fn_owner;

ALTER FUNCTION public.get_add_employee_page_data(uuid)
  SET search_path = pg_catalog, public;

REVOKE ALL ON FUNCTION public.get_add_employee_page_data(uuid)
  FROM PUBLIC, hrms_candidate_service, hrms_candidate_login;

GRANT EXECUTE ON FUNCTION public.get_add_employee_page_data(uuid)
  TO hrms_app;


-- HR/CEO-only employee email existence check for the Cognito email preview.
CREATE OR REPLACE FUNCTION public.is_add_employee_email_taken(
  p_email text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_actor_id uuid;
  v_role text;
  v_taken boolean;
BEGIN
  v_actor_id := public.app_current_actor_id();

  SELECT p.role INTO v_role
    FROM public.profiles p
   WHERE p.id = v_actor_id;

  IF lower(COALESCE(v_role, '')) NOT IN ('hr', 'ceo') THEN
    RAISE EXCEPTION 'HR or CEO access required'
      USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM public.employees e
     WHERE lower(e.email) = lower(trim(p_email))
  )
  INTO v_taken;

  RETURN v_taken;
END;
$function$;

ALTER FUNCTION public.is_add_employee_email_taken(text)
  OWNER TO hrms_review_fn_owner;

ALTER FUNCTION public.is_add_employee_email_taken(text)
  SET search_path = pg_catalog, public;

REVOKE ALL ON FUNCTION public.is_add_employee_email_taken(text)
  FROM PUBLIC, hrms_candidate_service, hrms_candidate_login;

GRANT EXECUTE ON FUNCTION public.is_add_employee_email_taken(text)
  TO hrms_app;


COMMIT;
