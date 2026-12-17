-- Secure Cognito-backed HR review functions.
-- Candidate patch only. Requires the RDS schema, roles, and signed identity
-- helper to be installed before application.
-- Review functions derive the actor from the signed transaction identity.
-- Existing candidate review business rules are retained.

BEGIN;

DO $$
DECLARE
  v_role record;
  v_table text;
BEGIN
  SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls
    INTO v_role
    FROM pg_roles
   WHERE rolname = 'hrms_review_fn_owner';

  IF NOT FOUND
     OR v_role.rolcanlogin
     OR v_role.rolsuper
     OR v_role.rolcreatedb
     OR v_role.rolcreaterole
     OR v_role.rolbypassrls THEN
    RAISE EXCEPTION 'Required safe NOLOGIN role hrms_review_fn_owner is missing or unsafe.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app') THEN
    RAISE EXCEPTION 'Required role hrms_app is missing.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hrms_candidate_service')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hrms_candidate_login') THEN
    RAISE EXCEPTION 'Candidate service/login roles are missing. Apply the approved role setup first.';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM pg_auth_members m
      JOIN pg_roles owner_role ON owner_role.oid = m.roleid
      JOIN pg_roles app_role ON app_role.oid = m.member
     WHERE owner_role.rolname = 'hrms_review_fn_owner'
       AND app_role.rolname = 'hrms_app'
  ) THEN
    RAISE EXCEPTION 'hrms_app must not be a member of hrms_review_fn_owner.';
  END IF;

  FOREACH v_table IN ARRAY ARRAY[
    'joining_candidates',
    'joining_onboarding_submissions',
    'joining_onboarding_documents',
    'joining_onboarding_events'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relname = v_table
         AND c.relkind = 'r'
         AND c.relrowsecurity
         AND NOT c.relforcerowsecurity
    ) THEN
      RAISE EXCEPTION 'Required candidate table public.% is missing or has unexpected RLS settings.', v_table;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'profiles'
      AND c.relrowsecurity
      AND NOT c.relforcerowsecurity
  ) THEN
    RAISE EXCEPTION 'profiles table is missing or has unexpected RLS settings.';
  END IF;
END;
$$;

GRANT USAGE ON SCHEMA public TO hrms_app;

-- Minimum table and column privileges for the SECURITY DEFINER owner.
GRANT SELECT (id, role) ON public.profiles TO hrms_review_fn_owner;

GRANT SELECT ON public.joining_candidates TO hrms_review_fn_owner;
REVOKE UPDATE ON public.joining_candidates FROM hrms_review_fn_owner;
GRANT UPDATE (
  onboarding_submission_id,
  onboarding_status,
  onboarding_draft_created_at,
  onboarding_draft_created_by,
  onboarding_link_sent_at,
  updated_at
) ON public.joining_candidates TO hrms_review_fn_owner;

GRANT SELECT ON public.joining_onboarding_submissions TO hrms_review_fn_owner;
REVOKE INSERT, UPDATE ON public.joining_onboarding_submissions
FROM hrms_review_fn_owner;
GRANT INSERT (
  candidate_id,
  version,
  status,
  submission_data,
  supersedes_submission_id
) ON public.joining_onboarding_submissions TO hrms_review_fn_owner;
GRANT UPDATE (
  employment_verification_status,
  employment_verified_at,
  employment_verified_by,
  employment_review_notes,
  employment_correction_instructions,
  personal_verification_status,
  personal_verified_at,
  personal_verified_by,
  personal_review_notes,
  personal_correction_instructions,
  address_verification_status,
  address_verified_at,
  address_verified_by,
  address_review_notes,
  address_correction_instructions,
  bank_verification_status,
  bank_verified_at,
  bank_verified_by,
  bank_review_notes,
  bank_correction_instructions,
  identity_verification_status,
  identity_verified_at,
  identity_verified_by,
  identity_review_notes,
  identity_correction_instructions,
  education_verification_status,
  education_verified_at,
  education_verified_by,
  education_review_notes,
  education_correction_instructions,
  emergency_verification_status,
  emergency_verified_at,
  emergency_verified_by,
  emergency_review_notes,
  emergency_correction_instructions,
  updated_at
) ON public.joining_onboarding_submissions TO hrms_review_fn_owner;

GRANT SELECT ON public.joining_onboarding_documents TO hrms_review_fn_owner;
REVOKE UPDATE ON public.joining_onboarding_documents FROM hrms_review_fn_owner;
GRANT UPDATE (
  verification_status,
  reviewed_at,
  reviewed_by,
  review_reason,
  correction_instructions,
  resubmission_requested_at,
  resubmission_requested_by,
  resubmission_instructions
) ON public.joining_onboarding_documents TO hrms_review_fn_owner;

REVOKE INSERT ON public.joining_onboarding_events FROM hrms_review_fn_owner;
GRANT INSERT (
  candidate_id,
  submission_id,
  actor_type,
  actor_user_id,
  event_type,
  event_details
) ON public.joining_onboarding_events TO hrms_review_fn_owner;

GRANT EXECUTE ON FUNCTION public.app_current_actor_id()
TO hrms_review_fn_owner;

-- Policies are limited to the non-login function owner.
DROP POLICY IF EXISTS hrms_review_candidate_profiles_select
ON public.profiles;
CREATE POLICY hrms_review_candidate_profiles_select
ON public.profiles
FOR SELECT TO hrms_review_fn_owner
USING (id = public.app_current_actor_id());

DROP POLICY IF EXISTS hrms_review_joining_candidates_access
ON public.joining_candidates;
CREATE POLICY hrms_review_joining_candidates_access
ON public.joining_candidates
FOR ALL TO hrms_review_fn_owner
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS hrms_review_onboarding_submissions_access
ON public.joining_onboarding_submissions;
CREATE POLICY hrms_review_onboarding_submissions_access
ON public.joining_onboarding_submissions
FOR ALL TO hrms_review_fn_owner
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS hrms_review_onboarding_documents_access
ON public.joining_onboarding_documents;
CREATE POLICY hrms_review_onboarding_documents_access
ON public.joining_onboarding_documents
FOR ALL TO hrms_review_fn_owner
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS hrms_review_onboarding_events_insert
ON public.joining_onboarding_events;
CREATE POLICY hrms_review_onboarding_events_insert
ON public.joining_onboarding_events
FOR INSERT TO hrms_review_fn_owner
WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.request_candidate_onboarding_corrections(p_candidate_id uuid, p_expected_submission_id uuid, p_actor_user_id uuid, p_actor_type text, p_instructions text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_candidate public.joining_candidates%ROWTYPE;
  v_source_submission public.joining_onboarding_submissions%ROWTYPE;
  v_new_submission public.joining_onboarding_submissions%ROWTYPE;
  v_next_version integer;
  v_instructions text;
  v_correction_items jsonb;
  v_actor_id uuid;
  v_actor_role text;
  v_actor_type text;
BEGIN
  v_actor_id := public.app_current_actor_id();

  SELECT lower(p.role)
    INTO v_actor_role
    FROM public.profiles p
   WHERE p.id = v_actor_id;

  IF NOT FOUND OR v_actor_role NOT IN ('hr', 'ceo') THEN
    RAISE EXCEPTION 'Only an authenticated HR or CEO may perform this review.';
  END IF;

  IF p_actor_user_id IS DISTINCT FROM v_actor_id
     OR lower(coalesce(p_actor_type, '')) IS DISTINCT FROM v_actor_role THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH';
  END IF;

  v_actor_type := v_actor_role;
  -- TRUSTED ACTOR VALIDATION END

  v_instructions := trim(coalesce(p_instructions, ''));

  IF length(v_instructions) < 1
     OR length(v_instructions) > 4000 THEN
    RAISE EXCEPTION 'CORRECTION_INSTRUCTIONS_REQUIRED';
  END IF;

  SELECT *
    INTO v_candidate
    FROM public.joining_candidates
   WHERE id = p_candidate_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CANDIDATE_NOT_FOUND';
  END IF;

  IF v_candidate.status <> 'offer_accepted'
     OR v_candidate.onboarding_status <> 'submitted'
     OR v_candidate.onboarding_submission_id
          IS DISTINCT FROM p_expected_submission_id
     OR v_candidate.conversion_status IN ('processing', 'completed')
     OR v_candidate.employee_record_id IS NOT NULL THEN
    RAISE EXCEPTION 'CANDIDATE_NOT_ELIGIBLE_FOR_CORRECTIONS';
  END IF;

  SELECT *
    INTO v_source_submission
    FROM public.joining_onboarding_submissions
   WHERE id = p_expected_submission_id
     AND candidate_id = p_candidate_id
   FOR UPDATE;

  IF NOT FOUND
     OR v_source_submission.status <> 'submitted' THEN
    RAISE EXCEPTION 'SUBMITTED_VERSION_NOT_FOUND';
  END IF;

  -- Collect section corrections and document-specific corrections.
  -- Private HR review notes are never included.
  SELECT coalesce(
    jsonb_agg(item ORDER BY sort_order),
    '[]'::jsonb
  )
  INTO v_correction_items
  FROM (
    SELECT
      1 AS sort_order,
      jsonb_build_object(
        'type', 'section',
        'key', 'personal',
        'label', 'Personal Details',
        'instruction', s.personal_correction_instructions
      ) AS item
    FROM public.joining_onboarding_submissions s
    WHERE s.id = v_source_submission.id
      AND s.personal_verification_status = 'correction_required'
      AND nullif(btrim(s.personal_correction_instructions), '') IS NOT NULL

    UNION ALL

    SELECT
      2,
      jsonb_build_object(
        'type', 'section',
        'key', 'address',
        'label', 'Address Details',
        'instruction', s.address_correction_instructions
      )
    FROM public.joining_onboarding_submissions s
    WHERE s.id = v_source_submission.id
      AND s.address_verification_status = 'correction_required'
      AND nullif(btrim(s.address_correction_instructions), '') IS NOT NULL

    UNION ALL

    SELECT
      3,
      jsonb_build_object(
        'type', 'section',
        'key', 'bank',
        'label', 'Bank Details',
        'instruction', s.bank_correction_instructions
      )
    FROM public.joining_onboarding_submissions s
    WHERE s.id = v_source_submission.id
      AND s.bank_verification_status = 'correction_required'
      AND nullif(btrim(s.bank_correction_instructions), '') IS NOT NULL

    UNION ALL

    SELECT
      4,
      jsonb_build_object(
        'type', 'section',
        'key', 'identity',
        'label', 'Identity Details',
        'instruction', s.identity_correction_instructions
      )
    FROM public.joining_onboarding_submissions s
    WHERE s.id = v_source_submission.id
      AND s.identity_verification_status = 'correction_required'
      AND nullif(btrim(s.identity_correction_instructions), '') IS NOT NULL

    UNION ALL

    SELECT
      5,
      jsonb_build_object(
        'type', 'section',
        'key', 'education',
        'label', 'Education Details',
        'instruction', s.education_correction_instructions
      )
    FROM public.joining_onboarding_submissions s
    WHERE s.id = v_source_submission.id
      AND s.education_verification_status = 'correction_required'
      AND nullif(btrim(s.education_correction_instructions), '') IS NOT NULL

    UNION ALL

    SELECT
      6,
      jsonb_build_object(
        'type', 'section',
        'key', 'emergency',
        'label', 'Emergency Contacts',
        'instruction', s.emergency_correction_instructions
      )
    FROM public.joining_onboarding_submissions s
    WHERE s.id = v_source_submission.id
      AND s.emergency_verification_status = 'correction_required'
      AND nullif(btrim(s.emergency_correction_instructions), '') IS NOT NULL

    UNION ALL

    SELECT
      7,
      jsonb_build_object(
        'type', 'section',
        'key', 'employment',
        'label', 'Previous Employment Details',
        'instruction', s.employment_correction_instructions
      )
    FROM public.joining_onboarding_submissions s
    WHERE s.id = v_source_submission.id
      AND s.employment_verification_status = 'correction_required'
      AND nullif(btrim(s.employment_correction_instructions), '') IS NOT NULL

    UNION ALL

    -- Rejected documents.
    SELECT
      8,
      jsonb_build_object(
        'type', 'document',
        'key', d.document_type,
        'document_id', d.id,
        'document_type', d.document_type,
        'employment_record_id', d.employment_record_id,
        'file_name', d.original_file_name,
        'label',
          CASE
            WHEN d.document_type = 'experience_document'
              THEN 'Experience Document'
            WHEN d.document_type = 'relieving_letter'
              THEN 'Relieving Letter'
            ELSE replace(initcap(d.document_type), '_', ' ')
          END,
        'instruction', d.correction_instructions
      )
    FROM public.joining_onboarding_documents d
    WHERE d.candidate_id = p_candidate_id
      AND d.submission_id = v_source_submission.id
      AND d.verification_status = 'rejected'
      AND nullif(btrim(d.correction_instructions), '') IS NOT NULL

    UNION ALL

    -- Previously approved documents explicitly marked by HR for replacement.
    SELECT
      9,
      jsonb_build_object(
        'type', 'document',
        'key', d.document_type,
        'document_id', d.id,
        'document_type', d.document_type,
        'employment_record_id', d.employment_record_id,
        'file_name', d.original_file_name,
        'label',
          CASE
            WHEN d.document_type = 'experience_document'
              THEN 'Experience Document'
            WHEN d.document_type = 'relieving_letter'
              THEN 'Relieving Letter'
            ELSE replace(initcap(d.document_type), '_', ' ')
          END,
        'instruction', d.resubmission_instructions
      )
    FROM public.joining_onboarding_documents d
    WHERE d.candidate_id = p_candidate_id
      AND d.submission_id = v_source_submission.id
      AND d.verification_status = 'approved'
      AND d.resubmission_requested_at IS NOT NULL
      AND nullif(btrim(d.resubmission_instructions), '') IS NOT NULL
  ) AS correction_items_source;

  SELECT coalesce(max(version), 0) + 1
    INTO v_next_version
    FROM public.joining_onboarding_submissions
   WHERE candidate_id = p_candidate_id;

  INSERT INTO public.joining_onboarding_submissions (
    candidate_id,
    version,
    status,
    submission_data,
    supersedes_submission_id
  )
  VALUES (
    p_candidate_id,
    v_next_version,
    'draft',
    v_source_submission.submission_data,
    v_source_submission.id
  )
  RETURNING * INTO v_new_submission;

  UPDATE public.joining_candidates
     SET onboarding_submission_id = v_new_submission.id,
         onboarding_status = 'correction_required',
         onboarding_draft_created_at = now(),
         onboarding_draft_created_by = v_actor_id,
         onboarding_link_sent_at = NULL,
         updated_at = now()
   WHERE id = p_candidate_id;

  INSERT INTO public.joining_onboarding_events (
    candidate_id,
    submission_id,
    actor_type,
    actor_user_id,
    event_type,
    event_details
  )
  VALUES (
    p_candidate_id,
    v_new_submission.id,
    lower(v_actor_type),
    v_actor_id,
    'onboarding_corrections_requested',
    jsonb_build_object(
      'instructions', v_instructions,
      'correction_items', v_correction_items,
      'previous_submission_id', v_source_submission.id,
      'previous_version', v_source_submission.version,
      'new_submission_id', v_new_submission.id,
      'new_version', v_new_submission.version,
      'requested_at', now()
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'candidate_id', p_candidate_id,
    'previous_submission_id', v_source_submission.id,
    'submission_id', v_new_submission.id,
    'version', v_new_submission.version,
    'correction_items_count', jsonb_array_length(v_correction_items),
    'status', 'correction_required'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.review_candidate_employment_details(p_candidate_id uuid, p_expected_submission_id uuid, p_actor_user_id uuid, p_actor_type text, p_decision text, p_candidate_instruction text, p_review_notes text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_candidate public.joining_candidates%ROWTYPE;
  v_submission public.joining_onboarding_submissions%ROWTYPE;
  v_previous_status text;
  v_event_type text;
  v_notes text;
  v_candidate_instruction text;
  v_experience_level text;
  v_history jsonb;
  v_actor_id uuid;
  v_actor_role text;
  v_actor_type text;
BEGIN
  v_actor_id := public.app_current_actor_id();

  SELECT lower(p.role)
    INTO v_actor_role
    FROM public.profiles p
   WHERE p.id = v_actor_id;

  IF NOT FOUND OR v_actor_role NOT IN ('hr', 'ceo') THEN
    RAISE EXCEPTION 'Only an authenticated HR or CEO may perform this review.';
  END IF;

  IF p_actor_user_id IS DISTINCT FROM v_actor_id
     OR lower(coalesce(p_actor_type, '')) IS DISTINCT FROM v_actor_role THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH';
  END IF;

  v_actor_type := v_actor_role;
  -- TRUSTED ACTOR VALIDATION END

  IF p_decision NOT IN ('verify', 'correction_required') THEN
    RAISE EXCEPTION 'Invalid employment verification decision.';
  END IF;

  v_notes := nullif(btrim(coalesce(p_review_notes, '')), '');
  v_candidate_instruction :=
    nullif(btrim(coalesce(p_candidate_instruction, '')), '');

  IF p_decision = 'correction_required'
     AND v_candidate_instruction IS NULL THEN
    RAISE EXCEPTION 'Candidate correction instructions are required.';
  END IF;

  IF length(coalesce(v_notes, '')) > 2000 THEN
    RAISE EXCEPTION 'Review notes cannot exceed 2000 characters.';
  END IF;

  IF length(coalesce(v_candidate_instruction, '')) > 2000 THEN
    RAISE EXCEPTION 'Candidate correction instructions cannot exceed 2000 characters.';
  END IF;

  SELECT *
  INTO v_candidate
  FROM public.joining_candidates
  WHERE id = p_candidate_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Joining candidate not found.';
  END IF;

  IF 
NOT (
       v_candidate.status = 'offer_accepted'
       OR (
         v_candidate.status = 'joining_letter_sent'
         AND v_candidate.onboarding_verification_reopened_at IS NOT NULL
       )
     )

     OR v_candidate.onboarding_submission_id
        IS DISTINCT FROM p_expected_submission_id
     OR v_candidate.conversion_status IN ('processing', 'completed')
     OR v_candidate.employee_record_id IS NOT NULL THEN
    RAISE EXCEPTION 'Candidate is no longer eligible for employment verification.';
  END IF;

  IF v_candidate.onboarding_status <> 'submitted' THEN
    RAISE EXCEPTION 'Candidate onboarding must be submitted before employment verification.';
  END IF;

  SELECT *
  INTO v_submission
  FROM public.joining_onboarding_submissions
  WHERE id = p_expected_submission_id
    AND candidate_id = p_candidate_id
  FOR UPDATE;

  IF NOT FOUND OR v_submission.status <> 'submitted' THEN
    RAISE EXCEPTION 'The active onboarding submission is not available for review.';
  END IF;

  v_experience_level := lower(
    coalesce(
      nullif(v_candidate.experience_level, ''),
      nullif(v_submission.submission_data ->> 'experienceLevel', ''),
      ''
    )
  );

  IF v_experience_level = 'fresher'
     AND coalesce(v_candidate.total_experience_years, 0) = 0
     AND coalesce(v_candidate.total_experience_months, 0) = 0 THEN
    RAISE EXCEPTION 'Previous employment verification is not applicable to freshers.';
  END IF;

  v_history := coalesce(
    v_submission.submission_data #> '{previousEmploymentDetails,employmentHistory}',
    v_submission.submission_data #> '{previousEmploymentDetails,employment_history}'
  );

  IF jsonb_typeof(v_history) IS DISTINCT FROM 'array'
     OR jsonb_array_length(v_history) = 0 THEN
    RAISE EXCEPTION 'No previous employment history was found in this submission.';
  END IF;

  v_previous_status := v_submission.employment_verification_status;

  IF p_decision = 'verify' THEN
    UPDATE public.joining_onboarding_submissions
    SET
      employment_verification_status = 'verified',
      employment_verified_at = now(),
      employment_verified_by = v_actor_id,
      employment_review_notes = v_notes,
      employment_correction_instructions = NULL,
      updated_at = now()
    WHERE id = p_expected_submission_id;

    v_event_type := 'employment_details_verified';
  ELSE
    UPDATE public.joining_onboarding_submissions
    SET
      employment_verification_status = 'correction_required',
      employment_verified_at = NULL,
      employment_verified_by = NULL,
      employment_review_notes = v_notes,
      employment_correction_instructions = v_candidate_instruction,
      updated_at = now()
    WHERE id = p_expected_submission_id;

    v_event_type := 'employment_details_correction_required';
  END IF;

  INSERT INTO public.joining_onboarding_events (
    candidate_id,
    submission_id,
    actor_type,
    actor_user_id,
    event_type,
    event_details
  )
  VALUES (
    p_candidate_id,
    p_expected_submission_id,
    lower(v_actor_type),
    v_actor_id,
    v_event_type,
    jsonb_build_object(
      'previous_status', v_previous_status,
      'new_status',
        CASE
          WHEN p_decision = 'verify' THEN 'verified'
          ELSE 'correction_required'
        END,
      'review_notes', v_notes,
      'candidate_instruction', v_candidate_instruction
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'candidate_id', p_candidate_id,
    'submission_id', p_expected_submission_id,
    'employment_verification_status',
      CASE
        WHEN p_decision = 'verify' THEN 'verified'
        ELSE 'correction_required'
      END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.review_candidate_employment_document(p_candidate_id uuid, p_expected_submission_id uuid, p_document_id uuid, p_actor_user_id uuid, p_actor_type text, p_decision text, p_candidate_instruction text, p_review_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_candidate public.joining_candidates%ROWTYPE;
  v_submission public.joining_onboarding_submissions%ROWTYPE;
  v_document public.joining_onboarding_documents%ROWTYPE;
  v_reason text;
  v_candidate_instruction text;
  v_event_type text;
  v_previous_status text;
  v_new_status text;
  v_actor_id uuid;
  v_actor_role text;
  v_actor_type text;
BEGIN
  v_actor_id := public.app_current_actor_id();

  SELECT lower(p.role)
    INTO v_actor_role
    FROM public.profiles p
   WHERE p.id = v_actor_id;

  IF NOT FOUND OR v_actor_role NOT IN ('hr', 'ceo') THEN
    RAISE EXCEPTION 'Only an authenticated HR or CEO may perform this review.';
  END IF;

  IF p_actor_user_id IS DISTINCT FROM v_actor_id
     OR lower(coalesce(p_actor_type, '')) IS DISTINCT FROM v_actor_role THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH';
  END IF;

  v_actor_type := v_actor_role;
  -- TRUSTED ACTOR VALIDATION END

  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Invalid document review decision.';
  END IF;

  v_reason := nullif(btrim(coalesce(p_review_reason, '')), '');
  v_candidate_instruction :=
    nullif(btrim(coalesce(p_candidate_instruction, '')), '');

  IF p_decision = 'reject'
     AND v_candidate_instruction IS NULL THEN
    RAISE EXCEPTION 'Candidate correction instructions are required.';
  END IF;

  IF length(coalesce(v_reason, '')) > 2000 THEN
    RAISE EXCEPTION 'Review reason cannot exceed 2000 characters.';
  END IF;

  IF length(coalesce(v_candidate_instruction, '')) > 2000 THEN
    RAISE EXCEPTION 'Candidate correction instructions cannot exceed 2000 characters.';
  END IF;

  SELECT *
  INTO v_candidate
  FROM public.joining_candidates
  WHERE id = p_candidate_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Joining candidate not found.';
  END IF;

  IF NOT (
       v_candidate.status = 'offer_accepted'
       OR (
         v_candidate.status = 'joining_letter_sent'
         AND v_candidate.onboarding_verification_reopened_at IS NOT NULL
       )
     )
     OR v_candidate.onboarding_submission_id
        IS DISTINCT FROM p_expected_submission_id
     OR v_candidate.conversion_status IN ('processing', 'completed')
     OR v_candidate.employee_record_id IS NOT NULL THEN
    RAISE EXCEPTION 'Candidate is no longer eligible for document review.';
  END IF;

  IF v_candidate.onboarding_status <> 'submitted' THEN
    RAISE EXCEPTION 'Candidate onboarding must be submitted before document review.';
  END IF;

  SELECT *
  INTO v_submission
  FROM public.joining_onboarding_submissions
  WHERE id = p_expected_submission_id
    AND candidate_id = p_candidate_id
  FOR UPDATE;

  IF NOT FOUND OR v_submission.status <> 'submitted' THEN
    RAISE EXCEPTION 'The active onboarding submission is not available for review.';
  END IF;

  SELECT *
  INTO v_document
  FROM public.joining_onboarding_documents
  WHERE id = p_document_id
    AND candidate_id = p_candidate_id
    AND submission_id = p_expected_submission_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employment document not found in the active submission.';
  END IF;

  IF v_document.document_type NOT IN (
    'experience_document',
    'relieving_letter'
  ) THEN
    RAISE EXCEPTION 'This review action is only allowed for previous-employment documents.';
  END IF;

  -- Prevent reviewing an older employment-document upload.
  IF EXISTS (
    SELECT 1
    FROM public.joining_onboarding_documents newer
    WHERE newer.candidate_id = v_document.candidate_id
      AND newer.document_type = v_document.document_type
      AND newer.employment_record_id
          IS NOT DISTINCT FROM v_document.employment_record_id
      AND (
        newer.version > v_document.version
        OR (
          newer.version = v_document.version
          AND newer.uploaded_at > v_document.uploaded_at
        )
      )
  ) THEN
    RAISE EXCEPTION 'A newer employment document version exists. Please review the latest upload.';
  END IF;

  IF v_document.verification_status NOT IN (
    'pending',
    'resubmission_required'
  ) THEN
    RAISE EXCEPTION 'This document has already been reviewed.';
  END IF;

  v_previous_status := v_document.verification_status;

  IF p_decision = 'approve' THEN
    v_new_status := 'approved';
    v_event_type := 'employment_document_approved';
  ELSE
    v_new_status := 'rejected';
    v_event_type := 'employment_document_rejected';
  END IF;

  UPDATE public.joining_onboarding_documents
  SET
    verification_status = v_new_status,
    reviewed_at = now(),
    reviewed_by = v_actor_id,
    review_reason = v_reason,
    correction_instructions = CASE
      WHEN p_decision = 'reject' THEN v_candidate_instruction
      ELSE NULL
    END
  WHERE id = p_document_id;

  INSERT INTO public.joining_onboarding_events (
    candidate_id,
    submission_id,
    actor_type,
    actor_user_id,
    event_type,
    event_details
  )
  VALUES (
    p_candidate_id,
    p_expected_submission_id,
    lower(v_actor_type),
    v_actor_id,
    v_event_type,
    jsonb_build_object(
      'document_id', p_document_id,
      'document_type', v_document.document_type,
      'file_name', v_document.original_file_name,
      'previous_status', v_previous_status,
      'new_status', v_new_status,
      'review_reason', v_reason,
      'candidate_instruction', v_candidate_instruction
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'candidate_id', p_candidate_id,
    'submission_id', p_expected_submission_id,
    'document_id', p_document_id,
    'verification_status', v_new_status
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.review_candidate_onboarding_document(p_candidate_id uuid, p_expected_submission_id uuid, p_document_id uuid, p_actor_user_id uuid, p_actor_type text, p_decision text, p_candidate_instruction text, p_review_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_candidate public.joining_candidates%ROWTYPE;
  v_submission public.joining_onboarding_submissions%ROWTYPE;
  v_document public.joining_onboarding_documents%ROWTYPE;
  v_reason text;
  v_candidate_instruction text;
  v_event_type text;
  v_previous_status text;
  v_new_status text;
  v_actor_id uuid;
  v_actor_role text;
  v_actor_type text;
BEGIN
  v_actor_id := public.app_current_actor_id();

  SELECT lower(p.role)
    INTO v_actor_role
    FROM public.profiles p
   WHERE p.id = v_actor_id;

  IF NOT FOUND OR v_actor_role NOT IN ('hr', 'ceo') THEN
    RAISE EXCEPTION 'Only an authenticated HR or CEO may perform this review.';
  END IF;

  IF p_actor_user_id IS DISTINCT FROM v_actor_id
     OR lower(coalesce(p_actor_type, '')) IS DISTINCT FROM v_actor_role THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH';
  END IF;

  v_actor_type := v_actor_role;
  -- TRUSTED ACTOR VALIDATION END

  IF coalesce(p_decision, '') NOT IN (
    'approve',
    'reject',
    'request_resubmission'
  ) THEN
    RAISE EXCEPTION 'Invalid document review decision.';
  END IF;

  v_reason := nullif(btrim(coalesce(p_review_reason, '')), '');
  v_candidate_instruction :=
    nullif(btrim(coalesce(p_candidate_instruction, '')), '');

  IF p_decision IN ('reject', 'request_resubmission')
     AND v_candidate_instruction IS NULL THEN
    RAISE EXCEPTION 'Candidate correction instructions are required.';
  END IF;

  IF length(coalesce(v_reason, '')) > 2000 THEN
    RAISE EXCEPTION 'Review reason cannot exceed 2000 characters.';
  END IF;

  IF length(coalesce(v_candidate_instruction, '')) > 2000 THEN
    RAISE EXCEPTION 'Candidate correction instructions cannot exceed 2000 characters.';
  END IF;

  SELECT *
  INTO v_candidate
  FROM public.joining_candidates
  WHERE id = p_candidate_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Joining candidate not found.';
  END IF;

  IF NOT (
       v_candidate.status = 'offer_accepted'
       OR (
         v_candidate.status = 'joining_letter_sent'
         AND v_candidate.onboarding_verification_reopened_at IS NOT NULL
       )
     )
     OR v_candidate.onboarding_submission_id
        IS DISTINCT FROM p_expected_submission_id
     OR v_candidate.conversion_status IN ('processing', 'completed')
     OR v_candidate.employee_record_id IS NOT NULL THEN
    RAISE EXCEPTION 'Candidate is no longer eligible for document review.';
  END IF;

  IF v_candidate.onboarding_status <> 'submitted' THEN
    RAISE EXCEPTION 'Candidate onboarding must be submitted before document review.';
  END IF;

  SELECT *
  INTO v_submission
  FROM public.joining_onboarding_submissions
  WHERE id = p_expected_submission_id
    AND candidate_id = p_candidate_id
  FOR UPDATE;

  IF NOT FOUND OR v_submission.status <> 'submitted' THEN
    RAISE EXCEPTION 'The active onboarding submission is not available for review.';
  END IF;

  SELECT *
  INTO v_document
  FROM public.joining_onboarding_documents
  WHERE id = p_document_id
    AND candidate_id = p_candidate_id
    AND submission_id = p_expected_submission_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found in the active onboarding submission.';
  END IF;

  -- Do not review an older version when a newer upload exists.
  IF EXISTS (
    SELECT 1
    FROM public.joining_onboarding_documents newer
    WHERE newer.candidate_id = v_document.candidate_id
      AND newer.document_type = v_document.document_type
      AND newer.employment_record_id
          IS NOT DISTINCT FROM v_document.employment_record_id
      AND (
        newer.version > v_document.version
        OR (
          newer.version = v_document.version
          AND newer.uploaded_at > v_document.uploaded_at
        )
      )
  ) THEN
    RAISE EXCEPTION 'A newer document version exists. Please review the latest upload.';
  END IF;

  v_previous_status := v_document.verification_status;

  IF p_decision = 'request_resubmission' THEN

    -- This action is exclusively for an already-approved document.
    IF v_document.verification_status <> 'approved' THEN
      RAISE EXCEPTION 'Resubmission can only be requested for an approved document.';
    END IF;

    IF v_document.resubmission_requested_at IS NOT NULL THEN
      RAISE EXCEPTION 'A resubmission request already exists for this document.';
    END IF;

    UPDATE public.joining_onboarding_documents
    SET
      resubmission_requested_at = now(),
      resubmission_requested_by = v_actor_id,
      resubmission_instructions = v_candidate_instruction
    WHERE id = p_document_id;

    v_new_status := 'approved';
    v_event_type := 'onboarding_document_resubmission_requested';

  ELSE

    IF v_document.verification_status NOT IN (
      'pending',
      'resubmission_required'
    ) THEN
      RAISE EXCEPTION 'This document has already been reviewed.';
    END IF;

    IF p_decision = 'approve' THEN
      v_new_status := 'approved';
      v_event_type := 'onboarding_document_approved';
    ELSE
      v_new_status := 'rejected';
      v_event_type := 'onboarding_document_rejected';
    END IF;

    UPDATE public.joining_onboarding_documents
    SET
      verification_status = v_new_status,
      reviewed_at = now(),
      reviewed_by = v_actor_id,
      review_reason = v_reason,
      correction_instructions = CASE
        WHEN p_decision = 'reject' THEN v_candidate_instruction
        ELSE NULL
      END
    WHERE id = p_document_id;

  END IF;

  INSERT INTO public.joining_onboarding_events (
    candidate_id,
    submission_id,
    actor_type,
    actor_user_id,
    event_type,
    event_details
  )
  VALUES (
    p_candidate_id,
    p_expected_submission_id,
    lower(v_actor_type),
    v_actor_id,
    v_event_type,
    jsonb_build_object(
      'document_id', p_document_id,
      'document_type', v_document.document_type,
      'file_name', v_document.original_file_name,
      'previous_status', v_previous_status,
      'new_status', v_new_status,
      'review_reason', v_reason,
      'candidate_instruction', v_candidate_instruction,
      'resubmission_requested',
        (p_decision = 'request_resubmission')
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'candidate_id', p_candidate_id,
    'submission_id', p_expected_submission_id,
    'document_id', p_document_id,
    'verification_status', v_new_status,
    'resubmission_requested',
      (p_decision = 'request_resubmission')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.review_candidate_onboarding_section(p_candidate_id uuid, p_expected_submission_id uuid, p_section_key text, p_actor_user_id uuid, p_actor_type text, p_decision text, p_candidate_instruction text, p_review_notes text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  v_candidate public.joining_candidates%ROWTYPE;
  v_submission public.joining_onboarding_submissions%ROWTYPE;
  v_notes text;
  v_candidate_instruction text;
  v_previous_status text;
  v_new_status text;
  v_event_type text;
  v_status_column text;
  v_reviewed_at_column text;
  v_reviewed_by_column text;
  v_notes_column text;
  v_instruction_column text;
  v_section_data jsonb;
  v_actor_id uuid;
  v_actor_role text;
  v_actor_type text;
BEGIN
  v_actor_id := public.app_current_actor_id();

  SELECT lower(p.role)
    INTO v_actor_role
    FROM public.profiles p
   WHERE p.id = v_actor_id;

  IF NOT FOUND OR v_actor_role NOT IN ('hr', 'ceo') THEN
    RAISE EXCEPTION 'Only an authenticated HR or CEO may perform this review.';
  END IF;

  IF p_actor_user_id IS DISTINCT FROM v_actor_id
     OR lower(coalesce(p_actor_type, '')) IS DISTINCT FROM v_actor_role THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH';
  END IF;

  v_actor_type := v_actor_role;
  -- TRUSTED ACTOR VALIDATION END

  IF p_section_key NOT IN (
    'personal',
    'address',
    'bank',
    'identity',
    'education',
    'emergency'
  ) THEN
    RAISE EXCEPTION 'Invalid onboarding section.';
  END IF;

  IF p_decision NOT IN ('verify', 'correction_required') THEN
    RAISE EXCEPTION 'Invalid section verification decision.';
  END IF;

  v_notes := nullif(btrim(coalesce(p_review_notes, '')), '');
  v_candidate_instruction :=
    nullif(btrim(coalesce(p_candidate_instruction, '')), '');

  IF p_decision = 'correction_required'
     AND v_candidate_instruction IS NULL THEN
    RAISE EXCEPTION 'Candidate correction instructions are required.';
  END IF;

  IF length(coalesce(v_notes, '')) > 2000 THEN
    RAISE EXCEPTION 'Review notes cannot exceed 2000 characters.';
  END IF;

  IF length(coalesce(v_candidate_instruction, '')) > 2000 THEN
    RAISE EXCEPTION 'Candidate correction instructions cannot exceed 2000 characters.';
  END IF;

  SELECT *
  INTO v_candidate
  FROM public.joining_candidates
  WHERE id = p_candidate_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Joining candidate not found.';
  END IF;

  IF 
NOT (
       v_candidate.status = 'offer_accepted'
       OR (
         v_candidate.status = 'joining_letter_sent'
         AND v_candidate.onboarding_verification_reopened_at IS NOT NULL
       )
     )

     OR v_candidate.onboarding_submission_id
        IS DISTINCT FROM p_expected_submission_id
     OR v_candidate.conversion_status IN ('processing', 'completed')
     OR v_candidate.employee_record_id IS NOT NULL THEN
    RAISE EXCEPTION 'Candidate is no longer eligible for onboarding review.';
  END IF;

  IF v_candidate.onboarding_status <> 'submitted' THEN
    RAISE EXCEPTION 'Candidate onboarding must be submitted before review.';
  END IF;

  SELECT *
  INTO v_submission
  FROM public.joining_onboarding_submissions
  WHERE id = p_expected_submission_id
    AND candidate_id = p_candidate_id
  FOR UPDATE;

  IF NOT FOUND OR v_submission.status <> 'submitted' THEN
    RAISE EXCEPTION 'The active onboarding submission is not available for review.';
  END IF;

  CASE p_section_key
    WHEN 'personal' THEN
      v_section_data := v_submission.submission_data -> 'personalDetails';
    WHEN 'address' THEN
      v_section_data := v_submission.submission_data -> 'addressDetails';
    WHEN 'bank' THEN
      v_section_data := v_submission.submission_data -> 'bankDetails';
    WHEN 'identity' THEN
      v_section_data := v_submission.submission_data -> 'identityDetails';
    WHEN 'education' THEN
      v_section_data := v_submission.submission_data -> 'educationDetails';
    WHEN 'emergency' THEN
      v_section_data := v_submission.submission_data -> 'emergencyContacts';
  END CASE;

  IF p_section_key = 'emergency' THEN
    IF jsonb_typeof(v_section_data) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Emergency contact details are missing.';
    END IF;

    IF jsonb_array_length(v_section_data) = 0 THEN
      RAISE EXCEPTION 'At least one emergency contact is required.';
    END IF;
  ELSE
    IF jsonb_typeof(v_section_data) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'The submitted section details are missing.';
    END IF;
  END IF;

  v_status_column := p_section_key || '_verification_status';
  v_reviewed_at_column := p_section_key || '_verified_at';
  v_reviewed_by_column := p_section_key || '_verified_by';
  v_notes_column := p_section_key || '_review_notes';
  v_instruction_column := p_section_key || '_correction_instructions';

  v_previous_status := CASE p_section_key
    WHEN 'personal' THEN v_submission.personal_verification_status
    WHEN 'address' THEN v_submission.address_verification_status
    WHEN 'bank' THEN v_submission.bank_verification_status
    WHEN 'identity' THEN v_submission.identity_verification_status
    WHEN 'education' THEN v_submission.education_verification_status
    WHEN 'emergency' THEN v_submission.emergency_verification_status
  END;

  IF p_decision = 'verify' THEN
    v_new_status := 'verified';
    v_event_type := 'onboarding_section_verified';
  ELSE
    v_new_status := 'correction_required';
    v_event_type := 'onboarding_section_correction_required';
  END IF;

  EXECUTE format(
    'UPDATE public.joining_onboarding_submissions
     SET %I = $1,
         %I = now(),
         %I = $2,
         %I = $3,
         %I = $4,
         updated_at = now()
     WHERE id = $5 AND candidate_id = $6',
    v_status_column,
    v_reviewed_at_column,
    v_reviewed_by_column,
    v_notes_column,
    v_instruction_column
  )
  USING
    v_new_status,
    v_actor_id,
    v_notes,
    CASE
      WHEN p_decision = 'correction_required'
      THEN v_candidate_instruction
      ELSE NULL
    END,
    p_expected_submission_id,
    p_candidate_id;

  INSERT INTO public.joining_onboarding_events (
    candidate_id,
    submission_id,
    actor_type,
    actor_user_id,
    event_type,
    event_details
  )
  VALUES (
    p_candidate_id,
    p_expected_submission_id,
    lower(v_actor_type),
    v_actor_id,
    v_event_type,
    jsonb_build_object(
      'section_key', p_section_key,
      'previous_status', v_previous_status,
      'new_status', v_new_status,
      'review_notes', v_notes,
      'candidate_instruction', v_candidate_instruction
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'candidate_id', p_candidate_id,
    'submission_id', p_expected_submission_id,
    'section_key', p_section_key,
    'verification_status', v_new_status
  );
END;
$_$;

GRANT CREATE ON SCHEMA public TO hrms_review_fn_owner;

-- request_candidate_onboarding_corrections
ALTER FUNCTION public.request_candidate_onboarding_corrections(uuid, uuid, uuid, text, text)
  OWNER TO hrms_review_fn_owner;
ALTER FUNCTION public.request_candidate_onboarding_corrections(uuid, uuid, uuid, text, text)
  SET search_path = pg_catalog, public;
REVOKE ALL ON FUNCTION public.request_candidate_onboarding_corrections(uuid, uuid, uuid, text, text)
  FROM PUBLIC, hrms_candidate_service, hrms_candidate_login;
GRANT EXECUTE ON FUNCTION public.request_candidate_onboarding_corrections(uuid, uuid, uuid, text, text)
  TO hrms_app;


-- review_candidate_employment_details
ALTER FUNCTION public.review_candidate_employment_details(uuid, uuid, uuid, text, text, text, text)
  OWNER TO hrms_review_fn_owner;
ALTER FUNCTION public.review_candidate_employment_details(uuid, uuid, uuid, text, text, text, text)
  SET search_path = pg_catalog, public;
REVOKE ALL ON FUNCTION public.review_candidate_employment_details(uuid, uuid, uuid, text, text, text, text)
  FROM PUBLIC, hrms_candidate_service, hrms_candidate_login;
GRANT EXECUTE ON FUNCTION public.review_candidate_employment_details(uuid, uuid, uuid, text, text, text, text)
  TO hrms_app;


-- review_candidate_employment_document
ALTER FUNCTION public.review_candidate_employment_document(uuid, uuid, uuid, uuid, text, text, text, text)
  OWNER TO hrms_review_fn_owner;
ALTER FUNCTION public.review_candidate_employment_document(uuid, uuid, uuid, uuid, text, text, text, text)
  SET search_path = pg_catalog, public;
REVOKE ALL ON FUNCTION public.review_candidate_employment_document(uuid, uuid, uuid, uuid, text, text, text, text)
  FROM PUBLIC, hrms_candidate_service, hrms_candidate_login;
GRANT EXECUTE ON FUNCTION public.review_candidate_employment_document(uuid, uuid, uuid, uuid, text, text, text, text)
  TO hrms_app;


-- review_candidate_onboarding_document
ALTER FUNCTION public.review_candidate_onboarding_document(uuid, uuid, uuid, uuid, text, text, text, text)
  OWNER TO hrms_review_fn_owner;
ALTER FUNCTION public.review_candidate_onboarding_document(uuid, uuid, uuid, uuid, text, text, text, text)
  SET search_path = pg_catalog, public;
REVOKE ALL ON FUNCTION public.review_candidate_onboarding_document(uuid, uuid, uuid, uuid, text, text, text, text)
  FROM PUBLIC, hrms_candidate_service, hrms_candidate_login;
GRANT EXECUTE ON FUNCTION public.review_candidate_onboarding_document(uuid, uuid, uuid, uuid, text, text, text, text)
  TO hrms_app;


-- review_candidate_onboarding_section
ALTER FUNCTION public.review_candidate_onboarding_section(uuid, uuid, text, uuid, text, text, text, text)
  OWNER TO hrms_review_fn_owner;

REVOKE CREATE ON SCHEMA public FROM hrms_review_fn_owner;
ALTER FUNCTION public.review_candidate_onboarding_section(uuid, uuid, text, uuid, text, text, text, text)
  SET search_path = pg_catalog, public;
REVOKE ALL ON FUNCTION public.review_candidate_onboarding_section(uuid, uuid, text, uuid, text, text, text, text)
  FROM PUBLIC, hrms_candidate_service, hrms_candidate_login;
GRANT EXECUTE ON FUNCTION public.review_candidate_onboarding_section(uuid, uuid, text, uuid, text, text, text, text)
  TO hrms_app;

COMMIT;
