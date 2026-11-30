-- HRMS joining documents: AWS S3 migration
-- Preserve existing Cloudinary storage_path values.

ALTER TABLE public.joining_documents
ADD COLUMN IF NOT EXISTS s3_key text;

COMMENT ON COLUMN public.joining_documents.s3_key
IS 'Private AWS S3 object key for joining documents.';