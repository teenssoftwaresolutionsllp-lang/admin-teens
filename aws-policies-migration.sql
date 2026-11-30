-- AWS S3 migration for policy documents

ALTER TABLE public.policies
ADD COLUMN IF NOT EXISTS s3_key text;

COMMENT ON COLUMN public.policies.s3_key
IS 'Private AWS S3 object key for policy documents.';