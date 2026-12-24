-- Phase 2+: Safe Bench Manager Enhancements

-- 1. Extend bench_assignments for full lifecycle tracking
ALTER TABLE public.bench_assignments
  ADD COLUMN IF NOT EXISTS entry_reason TEXT,
  ADD COLUMN IF NOT EXISTS exit_reason TEXT,
  ADD COLUMN IF NOT EXISTS expected_project_release_date DATE,
  ADD COLUMN IF NOT EXISTS actual_project_release_date DATE;

-- 2. Extend resource_requests for detailed matching
ALTER TABLE public.resource_requests
  ADD COLUMN IF NOT EXISTS required_proficiency TEXT DEFAULT 'Intermediate',
  ADD COLUMN IF NOT EXISTS required_allocation_pct NUMERIC(5,2) DEFAULT 100,
  ADD COLUMN IF NOT EXISTS required_certifications TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS expiry_date DATE;

-- 3. Extend allocation_history for release & notes
ALTER TABLE public.allocation_history
  ADD COLUMN IF NOT EXISTS expected_end_date DATE,
  ADD COLUMN IF NOT EXISTS actual_end_date DATE,
  ADD COLUMN IF NOT EXISTS notes TEXT;

-- 4. Individual Development Plans (IDP) - reuses bench_tasks for milestones
CREATE TABLE IF NOT EXISTS public.bench_development_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  created_by UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  career_goals TEXT NOT NULL,
  target_designation TEXT,
  skill_gaps TEXT,
  recommended_training TEXT,
  target_completion_date DATE,
  progress_pct INTEGER NOT NULL DEFAULT 0 CHECK (progress_pct >= 0 AND progress_pct <= 100),
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Draft', 'Active', 'On Hold', 'Completed', 'Cancelled')),
  manager_feedback TEXT,
  employee_comments TEXT,
  next_review_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bench_dev_plans_employee ON public.bench_development_plans(employee_id);

-- 5. Structured Certification Management
CREATE TABLE IF NOT EXISTS public.bench_certifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  certification_name TEXT NOT NULL,
  issuing_organization TEXT,
  issue_date DATE,
  expiry_date DATE,
  document_url TEXT,
  verification_status TEXT NOT NULL DEFAULT 'Pending' CHECK (verification_status IN ('Pending', 'Verified', 'Rejected', 'Expired')),
  verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bench_certs_employee ON public.bench_certifications(employee_id);

-- 6. Allocation Change Requests (Extension / Reduction / Release)
CREATE TABLE IF NOT EXISTS public.bench_allocation_change_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  allocation_id UUID NOT NULL REFERENCES public.allocation_history(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  request_type TEXT NOT NULL CHECK (request_type IN ('Extension', 'Reduction', 'Release')),
  requested_allocation_pct NUMERIC(5,2),
  requested_end_date DATE,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.bench_development_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bench_certifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bench_allocation_change_requests ENABLE ROW LEVEL SECURITY;
