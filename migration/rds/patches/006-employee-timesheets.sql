-- Recovered from the Supabase backup.
-- AWS adaptation: reviewed_by references the preserved public.profiles ID.
-- Existing source data has 6 rows and all reviewed_by values are NULL.

CREATE TABLE public.employee_timesheets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    employee_id uuid NOT NULL,
    week_start_date date NOT NULL,
    timesheet_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    manager_comments text,
    submitted_at timestamp with time zone,
    reviewed_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT employee_timesheets_status_check
        CHECK (status = ANY (ARRAY[
            'draft'::text,
            'submitted'::text,
            'approved'::text,
            'rejected'::text
        ])),
    CONSTRAINT employee_timesheets_pkey PRIMARY KEY (id),
    CONSTRAINT employee_timesheets_employee_id_week_start_date_key
        UNIQUE (employee_id, week_start_date),
    CONSTRAINT employee_timesheets_employee_id_fkey
        FOREIGN KEY (employee_id)
        REFERENCES public.employees(id)
        ON DELETE CASCADE,
    CONSTRAINT employee_timesheets_reviewed_by_fkey
        FOREIGN KEY (reviewed_by)
        REFERENCES public.profiles(id)
);

CREATE INDEX idx_employee_timesheets_employee
    ON public.employee_timesheets USING btree (employee_id);

CREATE INDEX idx_employee_timesheets_week
    ON public.employee_timesheets USING btree (week_start_date);

ALTER TABLE public.employee_timesheets ENABLE ROW LEVEL SECURITY;
