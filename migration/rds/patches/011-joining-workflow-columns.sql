-- Preserve source Supabase columns required by the joining workflow.
-- All three columns are nullable in the source schema.

ALTER TABLE public.joining_candidates
    ADD COLUMN offer_rejection_reason text;

ALTER TABLE public.joining_documents
    ADD COLUMN send_started_at timestamp with time zone,
    ADD COLUMN send_attempt_id uuid;
