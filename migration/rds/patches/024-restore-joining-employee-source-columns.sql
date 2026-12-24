BEGIN;

ALTER TABLE public.joining_candidates
  ADD COLUMN IF NOT EXISTS mobile_country_code text;

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS phone_country_code text,
  ADD COLUMN IF NOT EXISTS is_bench_manager boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_manager boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_hr boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_tl boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_payroll_hr boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_onboarding_hr boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_recruitment_hr boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_attendance_hr boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS hr_role_scopes jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.joining_onboarding_documents
  ADD COLUMN IF NOT EXISTS ocr_status text,
  ADD COLUMN IF NOT EXISTS ocr_number_hash text,
  ADD COLUMN IF NOT EXISTS ocr_number_match boolean,
  ADD COLUMN IF NOT EXISTS ocr_checked_at timestamptz;

COMMIT;
