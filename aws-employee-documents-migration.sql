-- HRMS employee documents: AWS S3 migration
-- Preserve existing Cloudinary metadata for legacy records.

ALTER TABLE public.employee_documents
ADD COLUMN IF NOT EXISTS s3_key text;

COMMENT ON COLUMN public.employee_documents.s3_key
IS 'Private AWS S3 object key for employee documents stored in S3.';