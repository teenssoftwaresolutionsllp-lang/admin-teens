CREATE TABLE IF NOT EXISTS public.employee_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  employee_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  login_at timestamptz NOT NULL DEFAULT now(),
  logout_at timestamptz,
  source text NOT NULL DEFAULT 'app'
    CHECK (source IN ('app', 'seeded')),
  seed_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_sessions_logout_after_login
    CHECK (logout_at IS NULL OR logout_at >= login_at)
);

CREATE INDEX IF NOT EXISTS employee_sessions_user_login_idx
  ON public.employee_sessions (user_id, login_at DESC);

CREATE INDEX IF NOT EXISTS employee_sessions_employee_login_idx
  ON public.employee_sessions (employee_id, login_at DESC);

ALTER TABLE public.employee_sessions ENABLE ROW LEVEL SECURITY;
