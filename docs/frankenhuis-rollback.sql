-- Proposal only. Execute separately after approval and revalidation.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $change$
DECLARE
  pub CONSTANT uuid := '7de3b276-6bb4-4279-92ec-4c0b715310f7';
  slot CONSTANT uuid := '4591b735-9822-4779-8af9-ba37eb1ede2e';
  byline CONSTANT text := 'R'' Yehoshua Frankenhuis';
  n integer;
BEGIN
  PERFORM 1 FROM public.publications WHERE id=pub AND name=byline
    AND active AND sort_order=275 AND default_audience='Adults'
    AND default_format_type='Essays' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Publication changed'; END IF;
  PERFORM 1 FROM public.checklist_sources WHERE id=slot AND publication_id=pub
    AND title=byline AND sort_order=275 AND active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Checklist changed'; END IF;
  IF (SELECT count(*) FROM public.pdfs WHERE publication_id=pub) <> 2
    OR (SELECT count(*) FROM public.checklist_sources WHERE publication_id=pub) <> 1
  THEN RAISE EXCEPTION 'References changed'; END IF;

  WITH expected(pdf_id,reading,object_path,object_ver,old_title,new_title) AS (
    VALUES
      ('a53504f5-e004-4349-920d-40fda452411d'::uuid, 'Shemos',
       'Shemos/1798666592566_Shemos_5787_-_Inspired_by_Time.pdf', '622c645c-6d6f-4cb9-bf4b-ded66f3e1fd1',
       'Inspired by Time - R'' Yehoshua Frankenhuis',
       'Climbing Everest Again – R'' Yehoshua Frankenhuis'),
      ('dab10e8e-6917-49fe-b3cc-b2fb9a7fb66d'::uuid, 'Vayechi',
       'Vayechi/1798115174227_Vayechi_5787_Inspired_by_Time.pdf', '86813ab0-5700-45bb-844f-920f85d0603c',
       'Have we become used to MITZRAYIM? - R'' Yehoshua Frankenhuis',
       'Have we become used to MITZRAYIM? – R'' Yehoshua Frankenhuis')
  )
  UPDATE public.pdfs AS p
     SET publication_id=NULL, title=e.old_title
    FROM expected e
   WHERE p.id=e.pdf_id AND p.parsha_key=e.reading AND p.file_path=e.object_path
     AND p.published AND p.jewish_year=5787 AND p.publication IS NULL
     AND p.publication_id = pub AND p.title=e.new_title
     AND EXISTS (SELECT 1 FROM storage.objects AS o
       WHERE o.bucket_id='pdfs' AND o.name=e.object_path AND o.version::text=e.object_ver);
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 2 THEN RAISE EXCEPTION 'Expected both editions, matched %', n; END IF;
  DELETE FROM public.checklist_sources WHERE id=slot AND publication_id=pub;
  IF NOT FOUND THEN RAISE EXCEPTION 'Checklist deletion failed'; END IF;
  DELETE FROM public.publications WHERE id=pub AND name=byline;
  IF NOT FOUND THEN RAISE EXCEPTION 'Publication deletion failed'; END IF;
END;
$change$;
COMMIT;
