-- HRMS holiday calendar: AWS S3 migration
-- Preserve Cloudinary metadata for legacy documents.

ALTER TABLE public.holiday_calendars
ADD COLUMN IF NOT EXISTS document_s3_key text;

COMMENT ON COLUMN public.holiday_calendars.document_s3_key
IS 'Private AWS S3 object key for holiday calendar documents.';