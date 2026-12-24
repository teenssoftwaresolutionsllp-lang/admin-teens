BEGIN;

CREATE OR REPLACE FUNCTION public.get_joining_document_read_data(
  p_document_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_id uuid;
  v_role text;
  v_document jsonb;
BEGIN
  v_actor_id := public.app_current_actor_id();

  SELECT lower(p.role)
  INTO v_role
  FROM public.profiles p
  WHERE p.id = v_actor_id;

  IF v_role NOT IN ('hr', 'ceo') THEN
    RAISE EXCEPTION 'HR or CEO access required'
      USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'id', d.id,
    'candidate_id', d.candidate_id,
    'document_type', d.document_type,
    'storage_path', d.storage_path,
    'version', d.version,
    'file_name', d.file_name,
    'mime_type', d.mime_type
  )
  INTO v_document
  FROM public.joining_documents d
  WHERE d.id = p_document_id
    AND d.document_type IN (
      'offer_letter',
      'joining_letter',
      'resume',
      'experience_document'
    );

  RETURN v_document;
END;
$$;

ALTER FUNCTION public.get_joining_document_read_data(uuid)
  OWNER TO hrms_review_fn_owner;

REVOKE ALL ON FUNCTION public.get_joining_document_read_data(uuid)
  FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_joining_document_read_data(uuid)
  TO hrms_app;

COMMIT;
