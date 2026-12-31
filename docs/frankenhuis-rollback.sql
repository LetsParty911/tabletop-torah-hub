-- Immediate rollback only; do not run if additional Frankenhuis editions have since been uploaded.
BEGIN;
DO $rollback$
DECLARE n integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.pdfs WHERE publication_id='7de3b276-6bb4-4279-92ec-4c0b715310f7' AND id NOT IN ('a53504f5-e004-4349-920d-40fda452411d','dab10e8e-6917-49fe-b3cc-b2fb9a7fb66d')) THEN RAISE EXCEPTION 'Additional editions exist; stop'; END IF;
  UPDATE public.pdfs SET publication_id=NULL, title=CASE id WHEN 'a53504f5-e004-4349-920d-40fda452411d' THEN 'Inspired by Time - R'' Yehoshua Frankenhuis' ELSE 'Have we become used to MITZRAYIM? - R'' Yehoshua Frankenhuis' END
  WHERE publication_id='7de3b276-6bb4-4279-92ec-4c0b715310f7' AND title='Inspired by Time – R'' Yehoshua Frankenhuis' AND id IN ('a53504f5-e004-4349-920d-40fda452411d','dab10e8e-6917-49fe-b3cc-b2fb9a7fb66d');
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n<>2 THEN RAISE EXCEPTION 'Unexpected edition state; stop'; END IF;
  DELETE FROM public.checklist_sources WHERE id='4591b735-9822-4779-8af9-ba37eb1ede2e' AND publication_id='7de3b276-6bb4-4279-92ec-4c0b715310f7';
  DELETE FROM public.publications WHERE id='7de3b276-6bb4-4279-92ec-4c0b715310f7' AND name='R'' Yehoshua Frankenhuis';
END $rollback$;
COMMIT;
