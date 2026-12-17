-- Recovered from the Supabase schema.
-- AWS adaptation: manager_user_id references the preserved public.profiles ID.

CREATE TABLE public.daily_attendance_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    manager_employee_id uuid NOT NULL,
    manager_user_id uuid NOT NULL,
    attendance_date date NOT NULL,
    total_employees integer DEFAULT 0 NOT NULL,
    present_count integer DEFAULT 0 NOT NULL,
    absent_count integer DEFAULT 0 NOT NULL,
    wfh_count integer DEFAULT 0 NOT NULL,
    leave_count integer DEFAULT 0 NOT NULL,
    employee_details jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'submitted'::text NOT NULL,
    submitted_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,

    CONSTRAINT daily_attendance_reports_pkey
        PRIMARY KEY (id),

    CONSTRAINT daily_attendance_reports_manager_employee_id_fkey
        FOREIGN KEY (manager_employee_id)
        REFERENCES public.employees(id),

    CONSTRAINT daily_attendance_reports_manager_user_id_fkey
        FOREIGN KEY (manager_user_id)
        REFERENCES public.profiles(id),

    CONSTRAINT daily_attendance_reports_manager_employee_id_attendance_date_key
        UNIQUE (manager_employee_id, attendance_date),

    CONSTRAINT daily_attendance_reports_total_employees_check
        CHECK (total_employees >= 0),

    CONSTRAINT daily_attendance_reports_present_count_check
        CHECK (present_count >= 0),

    CONSTRAINT daily_attendance_reports_absent_count_check
        CHECK (absent_count >= 0),

    CONSTRAINT daily_attendance_reports_wfh_count_check
        CHECK (wfh_count >= 0),

    CONSTRAINT daily_attendance_reports_leave_count_check
        CHECK (leave_count >= 0)
);

CREATE INDEX idx_daily_attendance_reports_date
    ON public.daily_attendance_reports USING btree (attendance_date);

CREATE INDEX idx_daily_attendance_reports_status
    ON public.daily_attendance_reports USING btree (status);

ALTER TABLE public.daily_attendance_reports
    ENABLE ROW LEVEL SECURITY;
