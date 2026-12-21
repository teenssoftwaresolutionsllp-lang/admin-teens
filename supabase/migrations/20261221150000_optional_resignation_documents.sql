ALTER TABLE public.resignation_requests
  ALTER COLUMN document_url DROP NOT NULL,
  ALTER COLUMN document_name DROP NOT NULL;
