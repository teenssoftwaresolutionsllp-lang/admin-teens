BEGIN;

ALTER TABLE public.policies
ADD COLUMN IF NOT EXISTS s3_key text;

COMMENT ON COLUMN public.policies.s3_key IS
'Private S3 object key for policy documents. Never store a public URL here.';

COMMIT;
