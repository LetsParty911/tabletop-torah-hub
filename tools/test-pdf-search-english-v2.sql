\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA storage;
CREATE TABLE public.pdfs(id uuid PRIMARY KEY,publication_id uuid,file_path text,published boolean,page_count integer);
CREATE TABLE storage.objects(id uuid PRIMARY KEY,bucket_id text,name text,version text,updated_at timestamptz);
GRANT USAGE ON SCHEMA storage TO service_role;
GRANT SELECT ON public.pdfs,storage.objects TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
\ir ../docs/migrations/2026-12-07-protected-pdf-search-index.sql
\ir ../docs/migrations/2026-12-07-pdf-search-english-v2.sql
\ir ../docs/migrations/2026-12-12-pdf-search-coverage.sql
DO $$
DECLARE r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF has_table_privilege(r,'public.tftt_pdf_search_english_v2','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_function_privilege(r,'public.tftt_stage_pdf_search_english_v2(uuid,text,uuid,text,timestamptz,jsonb)','EXECUTE')
   OR has_function_privilege(r,'public.tftt_match_pdf_search_english_v2(text[],boolean,integer)','EXECUTE')
   OR has_function_privilege(r,'public.tftt_pdf_search_pilot_coverage(uuid[])','EXECUTE')
  THEN RAISE EXCEPTION 'Public v2 access leaked'; END IF;
 END LOOP;
 IF NOT has_function_privilege('service_role','public.tftt_pdf_search_pilot_coverage(uuid[])','EXECUTE') OR (SELECT prosecdef FROM pg_proc WHERE oid='public.tftt_pdf_search_pilot_coverage(uuid[])'::regprocedure) THEN RAISE EXCEPTION 'Coverage RPC permission or invoker mismatch'; END IF;
 IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.tftt_pdf_search_english_v2'::regclass)
 THEN RAISE EXCEPTION 'RLS not enabled'; END IF;
END $$;
INSERT INTO public.pdfs VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','pilot.pdf',true,2);
INSERT INTO storage.objects VALUES ('00000000-0000-0000-0000-000000000021','pdfs','pilot.pdf','v1','2026-12-07T00:00:00Z');
SET ROLE service_role;
INSERT INTO public.tftt_pdf_search_index(pdf_id,approved_publication_id,approved_file_path,approved_object_id,approved_object_version,approved_object_updated_at)
VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','pilot.pdf','00000000-0000-0000-0000-000000000021','v1','2026-12-07T00:00:00Z');
SELECT public.tftt_store_pdf_search_index('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','v1','2026-12-07T00:00:00Z',repeat('a',64),'[["yosef","reserved"],["dream"]]'::jsonb);
DO $$
DECLARE p jsonb; blocked boolean := false;
BEGIN
 p := (SELECT jsonb_build_array(jsonb_agg('term'||n), jsonb_agg('word'||n)) FROM generate_series(1,20) n);
 BEGIN
  PERFORM public.tftt_stage_pdf_search_english_v2('00000000-0000-0000-0000-000000000001',repeat('b',64),'00000000-0000-0000-0000-000000000021','v1','2026-12-07T00:00:00Z',p);
 EXCEPTION WHEN raise_exception THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'Wrong hash accepted'; END IF;
 PERFORM public.tftt_stage_pdf_search_english_v2('00000000-0000-0000-0000-000000000001',repeat('a',64),'00000000-0000-0000-0000-000000000021','v1','2026-12-07T00:00:00Z',p);
 IF EXISTS(SELECT 1 FROM public.tftt_match_pdf_search_english_v2(ARRAY['term1'])) THEN RAISE EXCEPTION 'Unreviewed v2 leaked'; END IF;
 IF EXISTS(SELECT 1 FROM public.tftt_pdf_search_pilot_coverage(ARRAY['00000000-0000-0000-0000-000000000001'::uuid])) THEN RAISE EXCEPTION 'Unreviewed edition counted'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tftt_match_pdf_search_english_v2(ARRAY['term1'],false) WHERE page_numbers=ARRAY[1]) THEN RAISE EXCEPTION 'Expected match missing'; END IF;
 IF EXISTS(SELECT 1 FROM public.tftt_match_pdf_search_english_v2(ARRAY['term1','word1'],false)) THEN RAISE EXCEPTION 'Cross-page match'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tftt_match_pdf_search_pages(ARRAY['reserved'],false)) THEN RAISE EXCEPTION 'Original index modified'; END IF;
 UPDATE public.tftt_pdf_search_english_v2 SET reviewed_at=now();
 IF NOT EXISTS(SELECT 1 FROM public.tftt_match_pdf_search_english_v2(ARRAY['term1'])) THEN RAISE EXCEPTION 'Reviewed match missing'; END IF;
 IF (SELECT count(*) FROM public.tftt_pdf_search_pilot_coverage(ARRAY['00000000-0000-0000-0000-000000000001'::uuid]) WHERE page_count=2) <> 1 THEN RAISE EXCEPTION 'Reviewed coverage missing'; END IF;
 IF EXISTS(SELECT 1 FROM public.tftt_pdf_search_pilot_coverage(ARRAY['00000000-0000-0000-0000-000000000099'::uuid])) THEN RAISE EXCEPTION 'Unrequested edition returned'; END IF;
 PERFORM public.tftt_stage_pdf_search_english_v2('00000000-0000-0000-0000-000000000001',repeat('a',64),'00000000-0000-0000-0000-000000000021','v1','2026-12-07T00:00:00Z',p);
 IF EXISTS(SELECT 1 FROM public.tftt_match_pdf_search_english_v2(ARRAY['term1'])) THEN RAISE EXCEPTION 'Review not reset'; END IF;
 UPDATE public.tftt_pdf_search_english_v2 SET reviewed_at=now();
END $$;
RESET ROLE;
UPDATE storage.objects SET version='v2' WHERE name='pilot.pdf';
SET ROLE service_role;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.tftt_match_pdf_search_english_v2(ARRAY['term1'],false)) THEN RAISE EXCEPTION 'Stale PDF returned'; END IF;
 IF EXISTS(SELECT 1 FROM public.tftt_pdf_search_pilot_coverage(ARRAY['00000000-0000-0000-0000-000000000001'::uuid])) THEN RAISE EXCEPTION 'Stale edition counted'; END IF;
END $$;
RESET ROLE;
UPDATE storage.objects SET version='v1' WHERE name='pilot.pdf';
UPDATE public.pdfs SET published=false;
SET ROLE service_role;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.tftt_match_pdf_search_english_v2(ARRAY['term1'],false)) THEN RAISE EXCEPTION 'Unpublished PDF returned'; END IF;
 IF EXISTS(SELECT 1 FROM public.tftt_pdf_search_pilot_coverage(ARRAY['00000000-0000-0000-0000-000000000001'::uuid])) THEN RAISE EXCEPTION 'Unpublished edition counted'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
