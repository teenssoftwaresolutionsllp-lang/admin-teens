BEGIN;

ALTER TABLE public.company_event_media
ADD COLUMN IF NOT EXISTS s3_key text;

COMMENT ON COLUMN public.company_event_media.s3_key IS
'Private S3 object key for company event images. Never store a public URL here.';

COMMIT;
