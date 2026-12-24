BEGIN;

ALTER TABLE public.joining_candidates
  ADD COLUMN IF NOT EXISTS department_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'joining_candidates_department_id_fkey'
      AND conrelid = 'public.joining_candidates'::regclass
  ) THEN
    ALTER TABLE public.joining_candidates
      ADD CONSTRAINT joining_candidates_department_id_fkey
      FOREIGN KEY (department_id)
      REFERENCES public.departments(id)
      ON DELETE SET NULL;
  END IF;
END
$$;

COMMIT;
