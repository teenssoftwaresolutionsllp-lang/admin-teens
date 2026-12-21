-- ============================================================================
-- Phase 1: Granular HR Promotion Permissions, Multi-Department Scope,
--          Audit Logging, and Recruitment Module Schema
-- ============================================================================

-- 1. HR Role Assignments (supports multiple specialized HR roles per employee,
--    multi-department or company-wide scope, expiry dates, and revocation)
CREATE TABLE IF NOT EXISTS public.hr_role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  promotion_id uuid NULL,
  hr_role text NOT NULL,
  scope_type text NOT NULL CHECK (scope_type IN ('department', 'company_wide')),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('pending', 'active', 'suspended', 'revoked', 'expired')),
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  expires_at date NULL,
  assigned_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoked_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoked_at timestamptz NULL,
  revoke_reason text NULL,
  notes text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hr_role_assignments_dates_check
    CHECK (expires_at IS NULL OR expires_at >= effective_from)
);

-- Link promotion_id FK if employee_promotions exists
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'employee_promotions'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE table_schema = 'public'
      AND table_name = 'hr_role_assignments'
      AND constraint_name = 'hr_role_assignments_promotion_id_fkey'
  ) THEN
    ALTER TABLE public.hr_role_assignments
      ADD CONSTRAINT hr_role_assignments_promotion_id_fkey
      FOREIGN KEY (promotion_id) REFERENCES public.employee_promotions(id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_hr_role_assignments_employee_active
  ON public.hr_role_assignments (employee_id, status, effective_from, expires_at);

CREATE INDEX IF NOT EXISTS idx_hr_role_assignments_role_status
  ON public.hr_role_assignments (hr_role, status);

-- 2. Multi-Department Scope Mapping
CREATE TABLE IF NOT EXISTS public.hr_assignment_departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES public.hr_role_assignments(id) ON DELETE CASCADE,
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hr_assignment_departments_unique UNIQUE (assignment_id, department_id)
);

CREATE INDEX IF NOT EXISTS idx_hr_assignment_departments_lookup
  ON public.hr_assignment_departments (assignment_id, department_id);

-- 3. Granular Module + Action Permissions
CREATE TABLE IF NOT EXISTS public.hr_assignment_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES public.hr_role_assignments(id) ON DELETE CASCADE,
  module text NOT NULL,
  action text NOT NULL CHECK (
    action IN (
      'view',
      'create',
      'edit',
      'delete',
      'submit',
      'review',
      'approve',
      'reject',
      'export',
      'configure',
      'execute'
    )
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hr_assignment_permissions_unique UNIQUE (assignment_id, module, action)
);

CREATE INDEX IF NOT EXISTS idx_hr_assignment_permissions_lookup
  ON public.hr_assignment_permissions (module, action, assignment_id);

-- 4. Permission & Sensitive Operation Audit Logs
CREATE TABLE IF NOT EXISTS public.hr_permission_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_employee_id uuid NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  assignment_id uuid NULL REFERENCES public.hr_role_assignments(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  module text NULL,
  action text NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hr_permission_audit_logs_created
  ON public.hr_permission_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_hr_permission_audit_logs_target
  ON public.hr_permission_audit_logs (target_employee_id, created_at DESC);

-- 5. Add department_id to joining_candidates for strict UUID department scoping
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'joining_candidates'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'joining_candidates'
        AND column_name = 'department_id'
    ) THEN
      ALTER TABLE public.joining_candidates
        ADD COLUMN department_id uuid NULL REFERENCES public.departments(id) ON DELETE SET NULL;
    END IF;

    UPDATE public.joining_candidates jc
    SET department_id = d.id
    FROM public.departments d
    WHERE jc.department_id IS NULL
      AND jc.department IS NOT NULL
      AND (
        lower(trim(jc.department)) = lower(trim(d.name))
        OR (
          lower(trim(jc.department)) = 'human resources'
          AND lower(trim(d.name)) = 'hr'
        )
      );

    CREATE INDEX IF NOT EXISTS idx_joining_candidates_department_id
      ON public.joining_candidates (department_id);
  END IF;
END $$;

-- 6. Recruitment Module Tables (Job Requisitions, Candidates, Interviews)
CREATE TABLE IF NOT EXISTS public.job_requisitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  designation_name text NULL,
  openings_count integer NOT NULL DEFAULT 1 CHECK (openings_count > 0),
  employment_type text NOT NULL DEFAULT 'full-time',
  location text NULL,
  experience_range text NULL,
  salary_range text NULL,
  description text NULL,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'open', 'on_hold', 'closed', 'rejected')),
  requested_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz NULL,
  rejection_reason text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_job_requisitions_department_status
  ON public.job_requisitions (department_id, status);

CREATE TABLE IF NOT EXISTS public.recruitment_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requisition_id uuid NULL REFERENCES public.job_requisitions(id) ON DELETE SET NULL,
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  full_name text NOT NULL,
  email text NOT NULL,
  phone text NULL,
  resume_url text NULL,
  experience_years numeric(4,1) NULL,
  current_ctc numeric(12,2) NULL,
  expected_ctc numeric(12,2) NULL,
  source text NULL,
  stage text NOT NULL DEFAULT 'applied'
    CHECK (stage IN ('applied', 'screening', 'shortlisted', 'interview', 'selected', 'offer_released', 'rejected', 'withdrawn')),
  notes text NULL,
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recruitment_candidates_department_stage
  ON public.recruitment_candidates (department_id, stage);

CREATE TABLE IF NOT EXISTS public.interview_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES public.recruitment_candidates(id) ON DELETE CASCADE,
  requisition_id uuid NULL REFERENCES public.job_requisitions(id) ON DELETE SET NULL,
  round_name text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  interviewer_employee_id uuid NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  meeting_link text NULL,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'completed', 'cancelled', 'no_show')),
  rating integer NULL CHECK (rating BETWEEN 1 AND 5),
  recommendation text NULL CHECK (recommendation IN ('strong_yes', 'yes', 'hold', 'no')),
  feedback text NULL,
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_interview_schedules_candidate
  ON public.interview_schedules (candidate_id, scheduled_at);

-- 7. Security Helper Functions & RLS Policies
CREATE OR REPLACE FUNCTION public.is_hr_or_ceo()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND lower(p.role) IN ('hr', 'ceo')
  );
$$;

REVOKE ALL ON FUNCTION public.is_hr_or_ceo() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_hr_or_ceo() TO authenticated;

CREATE OR REPLACE FUNCTION public.has_hr_permission(
  p_module text,
  p_action text,
  p_department_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_hr_or_ceo()
    OR EXISTS (
      SELECT 1
      FROM public.employees e
      JOIN public.hr_role_assignments a ON a.employee_id = e.id
      JOIN public.hr_assignment_permissions ap ON ap.assignment_id = a.id
      WHERE e.user_id = (SELECT auth.uid())
        AND a.status = 'active'
        AND a.effective_from <= CURRENT_DATE
        AND (a.expires_at IS NULL OR a.expires_at >= CURRENT_DATE)
        AND ap.module = p_module
        AND ap.action = p_action
        AND (
          a.scope_type = 'company_wide'
          OR (
            p_department_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.hr_assignment_departments ad
              WHERE ad.assignment_id = a.id
                AND ad.department_id = p_department_id
            )
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.has_hr_permission(text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_hr_permission(text, text, uuid) TO authenticated;

-- Enable RLS on all new tables
ALTER TABLE public.hr_role_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_assignment_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_assignment_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_permission_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_requisitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recruitment_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interview_schedules ENABLE ROW LEVEL SECURITY;

-- Policies for hr_role_assignments
DROP POLICY IF EXISTS "hr_role_assignments_select" ON public.hr_role_assignments;
CREATE POLICY "hr_role_assignments_select"
  ON public.hr_role_assignments FOR SELECT
  TO authenticated
  USING (
    public.is_hr_or_ceo()
    OR EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = hr_role_assignments.employee_id
        AND e.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "hr_role_assignments_manage" ON public.hr_role_assignments;
CREATE POLICY "hr_role_assignments_manage"
  ON public.hr_role_assignments FOR ALL
  TO authenticated
  USING (public.is_hr_or_ceo())
  WITH CHECK (public.is_hr_or_ceo());

-- Policies for hr_assignment_departments
DROP POLICY IF EXISTS "hr_assignment_departments_select" ON public.hr_assignment_departments;
CREATE POLICY "hr_assignment_departments_select"
  ON public.hr_assignment_departments FOR SELECT
  TO authenticated
  USING (
    public.is_hr_or_ceo()
    OR EXISTS (
      SELECT 1
      FROM public.hr_role_assignments a
      JOIN public.employees e ON e.id = a.employee_id
      WHERE a.id = hr_assignment_departments.assignment_id
        AND e.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "hr_assignment_departments_manage" ON public.hr_assignment_departments;
CREATE POLICY "hr_assignment_departments_manage"
  ON public.hr_assignment_departments FOR ALL
  TO authenticated
  USING (public.is_hr_or_ceo())
  WITH CHECK (public.is_hr_or_ceo());

-- Policies for hr_assignment_permissions
DROP POLICY IF EXISTS "hr_assignment_permissions_select" ON public.hr_assignment_permissions;
CREATE POLICY "hr_assignment_permissions_select"
  ON public.hr_assignment_permissions FOR SELECT
  TO authenticated
  USING (
    public.is_hr_or_ceo()
    OR EXISTS (
      SELECT 1
      FROM public.hr_role_assignments a
      JOIN public.employees e ON e.id = a.employee_id
      WHERE a.id = hr_assignment_permissions.assignment_id
        AND e.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "hr_assignment_permissions_manage" ON public.hr_assignment_permissions;
CREATE POLICY "hr_assignment_permissions_manage"
  ON public.hr_assignment_permissions FOR ALL
  TO authenticated
  USING (public.is_hr_or_ceo())
  WITH CHECK (public.is_hr_or_ceo());

-- Policies for hr_permission_audit_logs
DROP POLICY IF EXISTS "hr_permission_audit_logs_select" ON public.hr_permission_audit_logs;
CREATE POLICY "hr_permission_audit_logs_select"
  ON public.hr_permission_audit_logs FOR SELECT
  TO authenticated
  USING (public.is_hr_or_ceo());

DROP POLICY IF EXISTS "hr_permission_audit_logs_insert" ON public.hr_permission_audit_logs;
CREATE POLICY "hr_permission_audit_logs_insert"
  ON public.hr_permission_audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (public.is_hr_or_ceo());

-- Policies for Recruitment tables
DROP POLICY IF EXISTS "job_requisitions_select" ON public.job_requisitions;
CREATE POLICY "job_requisitions_select"
  ON public.job_requisitions FOR SELECT
  TO authenticated
  USING (public.has_hr_permission('recruitment.requisitions', 'view', department_id));

DROP POLICY IF EXISTS "recruitment_candidates_select" ON public.recruitment_candidates;
CREATE POLICY "recruitment_candidates_select"
  ON public.recruitment_candidates FOR SELECT
  TO authenticated
  USING (public.has_hr_permission('recruitment.candidates', 'view', department_id));

DROP POLICY IF EXISTS "interview_schedules_select" ON public.interview_schedules;
CREATE POLICY "interview_schedules_select"
  ON public.interview_schedules FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.recruitment_candidates rc
      WHERE rc.id = interview_schedules.candidate_id
        AND public.has_hr_permission('recruitment.interviews', 'view', rc.department_id)
    )
  );
