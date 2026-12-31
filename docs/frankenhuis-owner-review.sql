-- OWNER REVIEW ONLY. Do not execute until production approval.
-- Single slot, linked checklist, and exact existing article backfill; no PDF replacement.
BEGIN;
INSERT INTO public.publications(id,name,sort_order,active)
VALUES ('7de3b276-6bb4-4279-92ec-4c0b715310f7','R'' Yehoshua Frankenhuis',275,true);
INSERT INTO public.checklist_sources(id,title,sort_order,active,publication_id)
VALUES ('4591b735-9822-4779-8af9-ba37eb1ede2e','R'' Yehoshua Frankenhuis',275,true,'7de3b276-6bb4-4279-92ec-4c0b715310f7');
UPDATE public.pdfs SET publication_id='7de3b276-6bb4-4279-92ec-4c0b715310f7', publication='R'' Yehoshua Frankenhuis'
WHERE publication_id IS NULL AND publication IS NULL AND published=true AND
 ((id='a53504f5-e004-4349-920d-40fda452411d' AND title='Inspired by Time - R'' Yehoshua Frankenhuis' AND parsha_key='Shemos' AND jewish_year=5787)
 OR (id='dab10e8e-6917-49fe-b3cc-b2fb9a7fb66d' AND title='Have we become used to MITZRAYIM? - R'' Yehoshua Frankenhuis' AND parsha_key='Vayechi' AND jewish_year=5787));
-- Review row counts before committing; restore prior NULL publication fields if necessary.
COMMIT;
