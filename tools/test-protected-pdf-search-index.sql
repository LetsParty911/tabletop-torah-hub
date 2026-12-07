-- Disposable CI database only. No production connection or data.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA storage;
CREATE TABLE public.pdfs (
 id uuid PRIMARY KEY, publication_id uuid, file_path text, published boolean, page_count integer
);
CREATE TABLE storage.objects (
 id uuid PRIMARY KEY, bucket_id text, name text, version text, updated_at timestamptz
);
GRANT USAGE ON SCHEMA storage TO service_role;
GRANT SELECT ON public.pdfs, storage.objects TO service_role;
-- Model an existing Supabase project's permissive default grants.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
\ir ../docs/migrations/2026-12-07-protected-pdf-search-index.sql

DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF has_table_privilege(role_name,'public.tftt_pdf_search_index','SELECT')
      OR has_table_privilege(role_name,'public.tftt_pdf_search_index','INSERT')
      OR has_table_privilege(role_name,'public.tftt_pdf_search_index','UPDATE')
      OR has_table_privilege(role_name,'public.tftt_pdf_search_index','DELETE')
      OR has_table_privilege(role_name,'public.tftt_pdf_search_index','TRUNCATE')
      OR has_function_privilege(role_name,'public.tftt_store_pdf_search_index(uuid,uuid,text,timestamptz,text,jsonb)','EXECUTE')
      OR has_function_privilege(role_name,'public.tftt_match_pdf_search_pages(text[],boolean,integer)','EXECUTE')
    THEN RAISE EXCEPTION 'Public access leaked: %', role_name; END IF;
  END LOOP;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.tftt_pdf_search_index'::regclass)
  THEN RAISE EXCEPTION 'RLS not enabled'; END IF;
END $$;
INSERT INTO public.pdfs VALUES
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','pilot.pdf',true,2),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000011','unapproved.pdf',true,2);
INSERT INTO storage.objects VALUES
 ('00000000-0000-0000-0000-000000000021','pdfs','pilot.pdf','v1','2026-12-07T00:00:00Z'),
 ('00000000-0000-0000-0000-000000000022','pdfs','unapproved.pdf','v1','2026-12-07T00:00:00Z');
SET ROLE service_role;
INSERT INTO public.tftt_pdf_search_index(pdf_id,approved_publication_id,approved_file_path,approved_object_id,approved_object_version,approved_object_updated_at)
VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','pilot.pdf','00000000-0000-0000-0000-000000000021','v1','2026-12-07T00:00:00Z');
DO $$
DECLARE blocked boolean := false;
BEGIN
  BEGIN
    PERFORM public.tftt_store_pdf_search_index('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000022','v1','2026-12-07T00:00:00Z',repeat('a',64),'[["yosef"],["dream"]]'::jsonb);
  EXCEPTION WHEN raise_exception THEN blocked := true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Unapproved edition accepted'; END IF;
  blocked := false;
  BEGIN
    PERFORM public.tftt_store_pdf_search_index('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','v0','2026-12-07T00:00:00Z',repeat('a',64),'[["yosef"],["dream"]]'::jsonb);
  EXCEPTION WHEN raise_exception THEN blocked := true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Stale version accepted'; END IF;
  blocked := false;
  BEGIN
    PERFORM public.tftt_store_pdf_search_index('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','v1','2026-12-07T00:00:00Z',repeat('a',64),'[["invalid token"],["dream"]]'::jsonb);
  EXCEPTION WHEN raise_exception THEN blocked := true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Invalid token accepted'; END IF;
END $$;
SELECT public.tftt_store_pdf_search_index('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','v1','2026-12-07T00:00:00Z',repeat('a',64),'[["yosef","dream","יוסף"],["paroh"]]'::jsonb);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.tftt_match_pdf_search_pages(ARRAY['yosef'])) THEN RAISE EXCEPTION 'Unreviewed result leaked'; END IF;
  IF (SELECT count(*) FROM public.tftt_match_pdf_search_pages(ARRAY['yosef','dream'],false)) <> 1 THEN RAISE EXCEPTION 'Expected page missing'; END IF;
  IF EXISTS (SELECT 1 FROM public.tftt_match_pdf_search_pages(ARRAY['yosef','paroh'],false)) THEN RAISE EXCEPTION 'Cross-page false match'; END IF;
  IF (SELECT count(*) FROM public.tftt_match_pdf_search_pages(ARRAY['יוסף'],false)) <> 1 THEN RAISE EXCEPTION 'Hebrew match missing'; END IF;
END $$;
UPDATE public.tftt_pdf_search_index SET reviewed_at=now();
DO $$ BEGIN
 IF (SELECT count(*) FROM public.tftt_match_pdf_search_pages(ARRAY['yosef'])) <> 1 THEN RAISE EXCEPTION 'Reviewed result missing'; END IF;
END $$;
SELECT public.tftt_store_pdf_search_index('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','v1','2026-12-07T00:00:00Z',repeat('b',64),'[["yosef"],["paroh"]]'::jsonb);
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM public.tftt_match_pdf_search_pages(ARRAY['yosef'])) THEN RAISE EXCEPTION 'Reindex retained stale review'; END IF;
END $$;
UPDATE public.tftt_pdf_search_index SET reviewed_at=now();
RESET ROLE;
UPDATE storage.objects SET version='v2' WHERE name='pilot.pdf';
SET ROLE service_role;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM public.tftt_match_pdf_search_pages(ARRAY['yosef'],false)) THEN RAISE EXCEPTION 'Changed object still searchable'; END IF;
END $$;
RESET ROLE;
UPDATE storage.objects SET version='v1' WHERE name='pilot.pdf';
UPDATE public.pdfs SET published=false WHERE file_path='pilot.pdf';
SET ROLE service_role;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM public.tftt_match_pdf_search_pages(ARRAY['yosef'],false)) THEN RAISE EXCEPTION 'Unpublished document still searchable'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
