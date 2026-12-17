BEGIN;

-- Require patch 018 before adding the media lifecycle.
DO $validation$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'company_event_media'
          AND column_name = 's3_key'
    ) THEN
        RAISE EXCEPTION
            'Patch 018 must be applied before patch 019.';
    END IF;
END;
$validation$;

-- Existing Cloudinary media remains ready and available.
ALTER TABLE public.company_event_media
    ADD COLUMN IF NOT EXISTS upload_status text NOT NULL DEFAULT 'ready',
    ADD COLUMN IF NOT EXISTS uploaded_by uuid;

-- Validate lifecycle states.
DO $constraints$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.company_event_media'::regclass
          AND conname = 'company_event_media_upload_status_check'
    ) THEN
        ALTER TABLE public.company_event_media
            ADD CONSTRAINT company_event_media_upload_status_check
            CHECK (upload_status IN ('pending', 'ready'));
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.company_event_media'::regclass
          AND conname = 'company_event_media_uploaded_by_fkey'
    ) THEN
        ALTER TABLE public.company_event_media
            ADD CONSTRAINT company_event_media_uploaded_by_fkey
            FOREIGN KEY (uploaded_by)
            REFERENCES public.profiles(id)
            ON DELETE SET NULL;
    END IF;
END;
$constraints$;

COMMENT ON COLUMN public.company_event_media.upload_status IS
'Upload lifecycle: pending while the private S3 upload is in progress; ready only after successful upload. Existing legacy media remains ready.';

COMMENT ON COLUMN public.company_event_media.uploaded_by IS
'HRMS profile UUID that reserved the media upload. Used to restrict finalization and cleanup to the uploader.';

CREATE INDEX IF NOT EXISTS idx_company_event_media_pending
ON public.company_event_media (event_id, created_at)
WHERE upload_status = 'pending';

COMMIT;
