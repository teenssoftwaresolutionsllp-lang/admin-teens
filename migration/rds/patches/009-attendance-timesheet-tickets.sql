-- Recovered from the Supabase schema.
-- AWS adaptation preserves employee and manager references to public.employees.

CREATE TABLE public.attendance_timesheet_tickets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    employee_id uuid NOT NULL,
    manager_id uuid NOT NULL,
    attendance_date date NOT NULL,
    ticket_type text NOT NULL,
    recipient_type text NOT NULL,
    attendance_hours numeric DEFAULT 0 NOT NULL,
    timesheet_hours numeric DEFAULT 0 NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,

    CONSTRAINT attendance_timesheet_tickets_pkey
        PRIMARY KEY (id),

    CONSTRAINT attendance_timesheet_tickets_employee_id_fkey
        FOREIGN KEY (employee_id)
        REFERENCES public.employees(id),

    CONSTRAINT attendance_timesheet_tickets_manager_id_fkey
        FOREIGN KEY (manager_id)
        REFERENCES public.employees(id),

    CONSTRAINT attendance_timesheet_tickets_recipient_type_check
        CHECK (recipient_type IN ('employee', 'hr')),

    CONSTRAINT attendance_timesheet_tickets_status_check
        CHECK (status IN ('pending', 'resolved', 'rejected')),

    CONSTRAINT attendance_timesheet_tickets_ticket_type_check
        CHECK (ticket_type IN (
            'timesheet_not_submitted',
            'attendance_missing'
        ))
);

CREATE UNIQUE INDEX idx_attendance_timesheet_active_unique
    ON public.attendance_timesheet_tickets
    USING btree (employee_id, attendance_date, ticket_type)
    WHERE status = 'pending';

CREATE INDEX idx_attendance_timesheet_tickets_employee_date
    ON public.attendance_timesheet_tickets
    USING btree (employee_id, attendance_date);

CREATE INDEX idx_attendance_timesheet_tickets_manager
    ON public.attendance_timesheet_tickets
    USING btree (manager_id);

ALTER TABLE public.attendance_timesheet_tickets
    ENABLE ROW LEVEL SECURITY;
