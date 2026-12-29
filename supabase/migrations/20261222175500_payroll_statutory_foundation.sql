-- Store statutory rates as reviewed, effective-dated rules. No rule is active
-- until an official source has been verified and an approver has approved it.

CREATE TABLE IF NOT EXISTS public.statutory_rule_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_family text NOT NULL CHECK (rule_family IN ('epf', 'professional_tax')),
  jurisdiction_code text NOT NULL,
  version_number integer NOT NULL CHECK (version_number > 0),
  effective_from date NOT NULL,
  effective_to date,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'active', 'rejected', 'archived')),
  official_source_url text,
  source_verified_at timestamptz,
  source_verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT statutory_rule_versions_dates_check
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT statutory_rule_versions_active_approval_check
    CHECK (
      status <> 'active'
      OR (
        official_source_url IS NOT NULL
        AND lower(official_source_url) ~ '^https://([a-z0-9-]+[.])*(gov[.]in|nic[.]in)(/|$)'
        AND source_verified_at IS NOT NULL
        AND source_verified_by IS NOT NULL
        AND approved_at IS NOT NULL
        AND approved_by IS NOT NULL
      )
    ),
  CONSTRAINT statutory_rule_versions_unique_version
    UNIQUE (rule_family, jurisdiction_code, version_number)
);

CREATE INDEX IF NOT EXISTS idx_statutory_rule_versions_effective
  ON public.statutory_rule_versions (rule_family, jurisdiction_code, status, effective_from, effective_to);

CREATE TABLE IF NOT EXISTS public.pf_configurations (
  rule_version_id uuid PRIMARY KEY
    REFERENCES public.statutory_rule_versions(id) ON DELETE CASCADE,
  entry_wage_ceiling_paise bigint NOT NULL CHECK (entry_wage_ceiling_paise >= 0),
  contribution_wage_ceiling_paise bigint NOT NULL CHECK (contribution_wage_ceiling_paise >= 0),
  eps_wage_ceiling_paise bigint NOT NULL CHECK (eps_wage_ceiling_paise >= 0),
  employee_rate_bps integer NOT NULL CHECK (employee_rate_bps BETWEEN 0 AND 10000),
  employer_rate_bps integer NOT NULL CHECK (employer_rate_bps BETWEEN 0 AND 10000),
  eps_rate_bps integer NOT NULL CHECK (eps_rate_bps BETWEEN 0 AND 10000),
  contribute_on_full_wages boolean NOT NULL DEFAULT false,
  eps_on_full_wages boolean NOT NULL DEFAULT false,
  rounding_mode text NOT NULL CHECK (rounding_mode IN ('nearest_paise', 'nearest_rupee')),
  included_component_codes text[] NOT NULL DEFAULT '{}',
  excluded_component_codes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pf_establishment_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_version_id uuid NOT NULL
    REFERENCES public.pf_configurations(rule_version_id) ON DELETE CASCADE,
  establishment_code text NOT NULL,
  employee_rate_bps integer NOT NULL CHECK (employee_rate_bps BETWEEN 0 AND 10000),
  employer_rate_bps integer NOT NULL CHECK (employer_rate_bps BETWEEN 0 AND 10000),
  eps_rate_bps integer NOT NULL CHECK (eps_rate_bps BETWEEN 0 AND 10000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pf_establishment_rates_unique UNIQUE (rule_version_id, establishment_code)
);

CREATE TABLE IF NOT EXISTS public.employee_pf_details (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL UNIQUE REFERENCES public.employees(id) ON DELETE CASCADE,
  membership_status text NOT NULL DEFAULT 'new_employee'
    CHECK (membership_status IN ('existing_member', 'previous_member', 'new_employee', 'exempt')),
  membership_start_date date,
  wages_at_joining_paise bigint CHECK (wages_at_joining_paise >= 0),
  eps_eligible boolean NOT NULL DEFAULT false,
  voluntary_rate_bps integer NOT NULL DEFAULT 0 CHECK (voluntary_rate_bps BETWEEN 0 AND 10000),
  establishment_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_employee_pf_details_membership
  ON public.employee_pf_details (membership_status, membership_start_date);

CREATE TABLE IF NOT EXISTS public.pt_states (
  state_code text PRIMARY KEY,
  state_name text NOT NULL UNIQUE,
  aliases text[] NOT NULL DEFAULT '{}',
  is_supported boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.pt_states (state_code, state_name, aliases, is_supported)
VALUES
  ('IN-TS', 'Telangana', ARRAY['TS', 'TG'], true),
  ('IN-AP', 'Andhra Pradesh', ARRAY['AP'], true),
  ('IN-KA', 'Karnataka', ARRAY['KA'], true),
  ('IN-MH', 'Maharashtra', ARRAY['MH'], true),
  ('IN-TN', 'Tamil Nadu', ARRAY['TN'], true)
ON CONFLICT (state_code) DO UPDATE
SET state_name = EXCLUDED.state_name,
    aliases = EXCLUDED.aliases,
    is_supported = EXCLUDED.is_supported;

CREATE TABLE IF NOT EXISTS public.pt_tax_slabs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_version_id uuid NOT NULL
    REFERENCES public.statutory_rule_versions(id) ON DELETE CASCADE,
  min_monthly_salary_paise bigint NOT NULL CHECK (min_monthly_salary_paise >= 0),
  max_monthly_salary_paise bigint CHECK (
    max_monthly_salary_paise IS NULL
    OR max_monthly_salary_paise > min_monthly_salary_paise
  ),
  tax_amount_paise bigint NOT NULL CHECK (tax_amount_paise >= 0),
  salary_definition text NOT NULL,
  frequency text NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('monthly', 'annual')),
  deduction_month integer CHECK (deduction_month BETWEEN 1 AND 12),
  excluded_employee_categories text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pt_tax_slabs_frequency_month_check
    CHECK (
      (frequency = 'monthly' AND deduction_month IS NULL)
      OR (frequency = 'annual' AND deduction_month IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_pt_tax_slabs_rule_range
  ON public.pt_tax_slabs (rule_version_id, min_monthly_salary_paise, max_monthly_salary_paise);

COMMENT ON COLUMN public.pt_tax_slabs.max_monthly_salary_paise IS
  'Exclusive upper bound; adjacent salary bands can share a boundary without overlap.';

-- Payroll tables are accessed only through server APIs that enforce HR
-- permissions. In particular, PF membership details are not client-readable.
ALTER TABLE public.statutory_rule_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pf_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pf_establishment_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_pf_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pt_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pt_tax_slabs ENABLE ROW LEVEL SECURITY;
