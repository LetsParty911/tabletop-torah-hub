-- Frankenhuis contributor release, authorized 2026-12-31. Existing PDF bytes, IDs and paths remain unchanged.
-- Legacy pdfs.publication is a restricted enum-like field; only set the canonical publication_id.
BEGIN;
DO $registration$
DECLARE n integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.publications WHERE id='7de3b276-6bb4-4279-92ec-4c0b715310f7' OR name ILIKE '%frankenhuis%')
    OR EXISTS (SELECT 1 FROM public.checklist_sources WHERE id='4591b735-9822-4779-8af9-ba37eb1ede2e' OR title ILIKE '%frankenhuis%')
  THEN RAISE EXCEPTION 'Contributor already exists: inspect before retry'; END IF;
  INSERT INTO public.publications(id,name,default_audience,default_format_type,sort_order,active)
  VALUES ('7de3b276-6bb4-4279-92ec-4c0b715310f7','R'' Yehoshua Frankenhuis','Adults','Essays',275,true);
  INSERT INTO public.checklist_sources(id,title,sort_order,active,publication_id)
  VALUES ('4591b735-9822-4779-8af9-ba37eb1ede2e','R'' Yehoshua Frankenhuis',275,true,'7de3b276-6bb4-4279-92ec-4c0b715310f7');
  UPDATE public.pdfs SET publication_id='7de3b276-6bb4-4279-92ec-4c0b715310f7', title='Inspired by Time – R'' Yehoshua Frankenhuis'
  WHERE publication_id IS NULL AND publication IS NULL AND published=true AND jewish_year=5787 AND
    ((id='a53504f5-e004-4349-920d-40fda452411d' AND title='Inspired by Time - R'' Yehoshua Frankenhuis' AND parsha_key='Shemos' AND file_path='Shemos/1798666592566_Shemos_5787_-_Inspired_by_Time.pdf')
    OR (id='dab10e8e-6917-49fe-b3cc-b2fb9a7fb66d' AND title='Have we become used to MITZRAYIM? - R'' Yehoshua Frankenhuis' AND parsha_key='Vayechi' AND file_path='Vayechi/1798115174227_Vayechi_5787_Inspired_by_Time.pdf'));
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 2 THEN RAISE EXCEPTION 'Expected exactly two existing editions; found %', n; END IF;
END $registration$;
COMMIT;
