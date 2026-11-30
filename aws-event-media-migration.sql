
-- HRMS company event media: AWS S3 migration
-- Existing Cloudinary records remain unchanged.

ALTER TABLE public.company_event_media
ADD COLUMN IF NOT EXISTS s3_key text;

COMMENT ON COLUMN public.company_event_media.s3_key
IS 'Private AWS S3 object key for event images stored in AWS S3.';
