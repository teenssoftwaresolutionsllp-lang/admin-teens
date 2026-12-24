-- Bench Manager Module Complete Schema Migration
-- Preserves all existing tables (employees, attendance_logs, attendance_regularizations,
-- leave_requests, projects, notifications, etc.) and adds Bench Manager tables.

-- 1. Effective-dated Bench Assignments
CREATE TABLE IF NOT EXISTS public.bench_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  bench_manager_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  end_date DATE,
  bench_status TEXT NOT NULL DEFAULT 'Available'
    CHECK (bench_status IN ('Available', 'Training', 'Under Evaluation', 'Proposed', 'Allocated', 'On Leave', 'Released from Bench')),
  readiness_status TEXT NOT NULL DEFAULT 'Under Evaluation'
    CHECK (readiness_status IN ('Ready', 'Needs Training', 'Under Evaluation')),
  allocation_pct NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (allocation_pct >= 0 AND allocation_pct <= 100),
  reason TEXT,
  expected_availability_date DATE,
  previous_project TEXT,
  notes TEXT,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bench_assignments_employee ON public.bench_assignments(employee_id);
CREATE INDEX IF NOT EXISTS idx_bench_assignments_current ON public.bench_assignments(employee_id, is_current) WHERE is_current = TRUE;
CREATE INDEX IF NOT EXISTS idx_bench_assignments_status ON public.bench_assignments(bench_status);

-- 2. Daily Attendance Reports to HR (Versioned)
CREATE TABLE IF NOT EXISTS public.bench_daily_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date DATE NOT NULL,
  manager_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1,
  total_bench_employees INTEGER NOT NULL DEFAULT 0,
  present_count INTEGER NOT NULL DEFAULT 0,
  absent_count INTEGER NOT NULL DEFAULT 0,
  missing_login_count INTEGER NOT NULL DEFAULT 0,
  missing_logout_count INTEGER NOT NULL DEFAULT 0,
  approved_leave_count INTEGER NOT NULL DEFAULT 0,
  holiday_count INTEGER NOT NULL DEFAULT 0,
  incomplete_timesheet_count INTEGER NOT NULL DEFAULT 0,
  pending_regularization_count INTEGER NOT NULL DEFAULT 0,
  exceptions JSONB NOT NULL DEFAULT '[]'::jsonb,
  manager_comments TEXT,
  hr_status TEXT NOT NULL DEFAULT 'Submitted'
    CHECK (hr_status IN ('Submitted', 'Acknowledged', 'Revision Requested')),
  hr_comments TEXT,
  hr_reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  hr_reviewed_at TIMESTAMPTZ,
  submitted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (report_date, manager_id, version)
);

CREATE INDEX IF NOT EXISTS idx_bench_daily_reports_date ON public.bench_daily_reports(report_date DESC);

-- 3. Technical Tasks & Training
CREATE TABLE IF NOT EXISTS public.bench_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  assigned_by UUID NOT NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  task_type TEXT NOT NULL DEFAULT 'Technical Task'
    CHECK (task_type IN ('Technical Task', 'Learning Activity', 'Training Program', 'Certification', 'Internal Project', 'Technical Assessment')),
  skill TEXT,
  description TEXT,
  priority TEXT NOT NULL DEFAULT 'Medium'
    CHECK (priority IN ('Low', 'Medium', 'High', 'Critical')),
  assigned_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE,
  estimated_hours NUMERIC(6,2),
  acceptance_criteria TEXT,
  status TEXT NOT NULL DEFAULT 'Assigned'
    CHECK (status IN ('Assigned', 'In Progress', 'Blocked', 'Submitted for Review', 'Completed', 'Rework', 'Cancelled')),
  progress_pct INTEGER NOT NULL DEFAULT 0 CHECK (progress_pct >= 0 AND progress_pct <= 100),
  evidence_url TEXT,
  evidence_notes TEXT,
  blocker_notes TEXT,
  reviewer_feedback TEXT,
  assessment_score NUMERIC(5,2),
  reviewed_by UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bench_tasks_employee ON public.bench_tasks(employee_id);
CREATE INDEX IF NOT EXISTS idx_bench_tasks_status ON public.bench_tasks(status);
CREATE INDEX IF NOT EXISTS idx_bench_tasks_due_date ON public.bench_tasks(due_date);

CREATE TABLE IF NOT EXISTS public.bench_task_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.bench_tasks(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bench_task_history_task ON public.bench_task_history(task_id);

-- 4. Skills & Readiness Profiles
CREATE TABLE IF NOT EXISTS public.bench_skill_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  skill_name TEXT NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  proficiency_level TEXT NOT NULL DEFAULT 'Intermediate'
    CHECK (proficiency_level IN ('Beginner', 'Intermediate', 'Advanced', 'Expert')),
  experience_years NUMERIC(4,1) NOT NULL DEFAULT 0,
  certification TEXT,
  last_assessment_date DATE,
  supporting_evidence TEXT,
  assessment_comments TEXT,
  assessed_by UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (employee_id, skill_name)
);

CREATE INDEX IF NOT EXISTS idx_bench_skills_employee ON public.bench_skill_profiles(employee_id);

CREATE TABLE IF NOT EXISTS public.bench_readiness_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  previous_readiness TEXT,
  new_readiness TEXT NOT NULL CHECK (new_readiness IN ('Ready', 'Needs Training', 'Under Evaluation')),
  expected_availability_date DATE,
  training_plan TEXT,
  target_skills TEXT,
  next_review_date DATE,
  comments TEXT,
  assessed_by UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bench_readiness_employee ON public.bench_readiness_history(employee_id);

-- 5. Resource Requests & Nominations
CREATE TABLE IF NOT EXISTS public.resource_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  project_name TEXT NOT NULL,
  pm_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  pm_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  required_role TEXT NOT NULL,
  required_skills TEXT[] NOT NULL DEFAULT '{}',
  required_experience_years NUMERIC(4,1) DEFAULT 0,
  resource_count INTEGER NOT NULL DEFAULT 1 CHECK (resource_count >= 1),
  location TEXT,
  expected_start_date DATE,
  duration_months INTEGER,
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Critical')),
  additional_requirements TEXT,
  status TEXT NOT NULL DEFAULT 'Submitted'
    CHECK (status IN (
      'Draft', 'Submitted', 'Under Bench Review', 'Candidates Proposed',
      'PM Review', 'Approval Pending', 'Allocated', 'Closed',
      'More Candidates Required', 'Rejected', 'Cancelled', 'On Hold'
    )),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_resource_requests_status ON public.resource_requests(status);
CREATE INDEX IF NOT EXISTS idx_resource_requests_pm ON public.resource_requests(pm_id);

CREATE TABLE IF NOT EXISTS public.resource_nominations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.resource_requests(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  proposed_by UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  readiness_snapshot TEXT,
  allocation_pct_proposed NUMERIC(5,2) NOT NULL DEFAULT 100 CHECK (allocation_pct_proposed > 0 AND allocation_pct_proposed <= 100),
  bench_manager_comments TEXT,
  pm_decision TEXT NOT NULL DEFAULT 'Pending'
    CHECK (pm_decision IN ('Pending', 'Accepted', 'Rejected', 'Interview Requested', 'Assessment Requested', 'Withdrawn')),
  pm_comments TEXT,
  pm_decided_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  pm_decided_at TIMESTAMPTZ,
  hr_approval_status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (hr_approval_status IN ('Pending', 'Approved', 'Rejected')),
  hr_approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  hr_approved_at TIMESTAMPTZ,
  hr_comments TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (request_id, employee_id)
);

CREATE INDEX IF NOT EXISTS idx_resource_nominations_request ON public.resource_nominations(request_id);
CREATE INDEX IF NOT EXISTS idx_resource_nominations_employee ON public.resource_nominations(employee_id);

-- 6. Allocation History
CREATE TABLE IF NOT EXISTS public.allocation_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  project_name TEXT NOT NULL,
  request_id UUID REFERENCES public.resource_requests(id) ON DELETE SET NULL,
  nomination_id UUID REFERENCES public.resource_nominations(id) ON DELETE SET NULL,
  reporting_manager_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  allocation_pct NUMERIC(5,2) NOT NULL CHECK (allocation_pct > 0 AND allocation_pct <= 100),
  start_date DATE NOT NULL,
  end_date DATE,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Completed', 'Cancelled')),
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_allocation_history_employee ON public.allocation_history(employee_id);
CREATE INDEX IF NOT EXISTS idx_allocation_history_dates ON public.allocation_history(employee_id, start_date, end_date);

-- 7. Performance & Readiness Reviews
CREATE TABLE IF NOT EXISTS public.bench_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  review_period TEXT NOT NULL,
  task_completion_notes TEXT,
  work_quality_notes TEXT,
  learning_progress_notes TEXT,
  supporting_evidence TEXT,
  feedback TEXT NOT NULL,
  development_actions TEXT,
  readiness_decision TEXT NOT NULL CHECK (readiness_decision IN ('Ready', 'Needs Training', 'Under Evaluation')),
  next_review_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bench_reviews_employee ON public.bench_reviews(employee_id);

-- 8. Bench Audit Logs
CREATE TABLE IF NOT EXISTS public.bench_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_employee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  related_employee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  previous_value JSONB,
  new_value JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bench_audit_logs_employee ON public.bench_audit_logs(related_employee_id);
CREATE INDEX IF NOT EXISTS idx_bench_audit_logs_created ON public.bench_audit_logs(created_at DESC);

-- Enable RLS on all new tables (service role / admin client used in verified API routes;
-- authenticated users can read their own records where applicable).
ALTER TABLE public.bench_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bench_daily_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bench_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bench_task_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bench_skill_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bench_readiness_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_nominations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.allocation_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bench_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bench_audit_logs ENABLE ROW LEVEL SECURITY;

-- Basic read policies for employees on their own bench records
CREATE POLICY "Employees can view own bench assignments" ON public.bench_assignments
  FOR SELECT USING (
    employee_id IN (SELECT id FROM public.employees WHERE user_id = auth.uid())
  );

CREATE POLICY "Employees can view own bench tasks" ON public.bench_tasks
  FOR SELECT USING (
    employee_id IN (SELECT id FROM public.employees WHERE user_id = auth.uid())
  );

CREATE POLICY "Employees can view own skill profiles" ON public.bench_skill_profiles
  FOR SELECT USING (
    employee_id IN (SELECT id FROM public.employees WHERE user_id = auth.uid())
  );

CREATE POLICY "Employees can view own allocations" ON public.allocation_history
  FOR SELECT USING (
    employee_id IN (SELECT id FROM public.employees WHERE user_id = auth.uid())
  );
