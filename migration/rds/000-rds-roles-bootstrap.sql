-- HRMS RDS role bootstrap.
-- Candidate only: DO NOT EXECUTE on RDS yet.
-- This file creates roles required by the schema and policy migrations.
-- Function permissions remain in 002-rds-roles-candidate.sql.

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'hrms_app'
    ) THEN
        CREATE ROLE hrms_app
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'hrms_candidate_service'
    ) THEN
        CREATE ROLE hrms_candidate_service
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'hrms_candidate_fn_owner'
    ) THEN
        CREATE ROLE hrms_candidate_fn_owner
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'hrms_leave_fn_owner'
    ) THEN
        CREATE ROLE hrms_leave_fn_owner
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'hrms_review_fn_owner'
    ) THEN
        CREATE ROLE hrms_review_fn_owner
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'hrms_candidate_login'
    ) THEN
        CREATE ROLE hrms_candidate_login
            LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;
END
$$;
