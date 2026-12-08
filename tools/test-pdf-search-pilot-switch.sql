\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
\ir ../docs/migrations/2026-12-07-pdf-search-pilot-switch.sql
DO $$
DECLARE r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF has_table_privilege(r,'public.tftt_pdf_search_pilot_config','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_function_privilege(r,'public.tftt_take_pdf_search_pilot_quota()','EXECUTE') THEN
    RAISE EXCEPTION 'Pilot config or quota exposed';
  END IF;
 END LOOP;
 IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.tftt_pdf_search_pilot_config'::regclass) THEN
  RAISE EXCEPTION 'Missing RLS';
 END IF;
END $$;
SET ROLE service_role;
DO $$ BEGIN
 IF public.tftt_take_pdf_search_pilot_quota() THEN RAISE EXCEPTION 'Pilot enabled by default'; END IF;
END $$;
-- Seed current-minute exhausted state without depending on test execution speed.
UPDATE public.tftt_pdf_search_pilot_config SET enabled=true, minute_bucket=floor(extract(epoch from clock_timestamp())/60)::bigint, attempts=120;
DO $$ BEGIN
 IF public.tftt_take_pdf_search_pilot_quota() THEN RAISE EXCEPTION 'Exhausted quota allowed'; END IF;
END $$;
UPDATE public.tftt_pdf_search_pilot_config SET minute_bucket=0, attempts=120;
DO $$ BEGIN
 IF NOT public.tftt_take_pdf_search_pilot_quota() THEN RAISE EXCEPTION 'New window not allowed'; END IF;
 IF NOT (SELECT attempts=1 FROM public.tftt_pdf_search_pilot_config) THEN RAISE EXCEPTION 'Reset failed'; END IF;
 IF NOT public.tftt_take_pdf_search_pilot_quota() THEN RAISE EXCEPTION 'Second request blocked'; END IF;
END $$;
UPDATE public.tftt_pdf_search_pilot_config SET enabled=false;
DO $$ BEGIN
 IF public.tftt_take_pdf_search_pilot_quota() THEN RAISE EXCEPTION 'Disable failed'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
