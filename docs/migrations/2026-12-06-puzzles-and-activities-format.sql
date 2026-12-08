-- Expand supported formats and classify verified canonical series.
-- Preserve PDF IDs, paths, publication IDs, audience and publication status.
BEGIN;
ALTER TABLE public.pdfs DROP CONSTRAINT pdfs_format_type_check,
 ADD CONSTRAINT pdfs_format_type_check CHECK (format_type IS NULL OR format_type IN (
 'Short Vorts','Stories','Halacha','Essays','Questions & Answers','Illustrated Torah','Puzzles & Activities','Parsha Summaries','Poetry on the Parsha','Meforshim & Medrash','Mixed Collections'));
CREATE TEMP TABLE format_reclassification (publication_id uuid PRIMARY KEY, new_format text) ON COMMIT DROP;
INSERT INTO format_reclassification VALUES
    ('0fa3db5f-c153-4311-a007-415c3c022143'::uuid, 'Questions & Answers'),
    ('19ad2855-de08-47b2-a327-c3191a6e67b9'::uuid, 'Illustrated Torah'),
    ('acb756a2-fceb-4380-a678-40853c58340d'::uuid, 'Puzzles & Activities'),
    ('20900013-b70f-4091-8026-d5a05131ded8'::uuid, 'Puzzles & Activities'),
    ('6a7d9744-96ef-4728-b329-eb7a4b2dba32'::uuid, 'Parsha Summaries'),
    ('3213db01-2e86-49bc-9ef1-16f977c02336'::uuid, 'Poetry on the Parsha'),
    ('86d9b1b2-cebf-42e5-b623-dfc1b5c5b411'::uuid, 'Meforshim & Medrash'),
    ('81b9fadd-3f96-43a2-b21d-6619567e8b1b'::uuid, 'Meforshim & Medrash'),
    ('a247e4ef-b79f-4967-b2a8-8000c8278ecb'::uuid, 'Meforshim & Medrash'),
    ('40e5fe38-3ca5-4f29-8d97-6542b3bd7899'::uuid, 'Meforshim & Medrash'),
    ('0e4f3ff6-d0ff-4026-97b5-06a541155d1b'::uuid, 'Mixed Collections'),
    ('d02320c2-f958-4b68-841a-271d79fe3c2d'::uuid, 'Mixed Collections'),
    ('412ec59e-232c-4a39-8acb-397cb858cfb4'::uuid, 'Mixed Collections'),
    ('b453c1ad-060d-405b-80d9-4f8eb6aa2c0e'::uuid, 'Mixed Collections');
UPDATE public.publications p SET default_format_type=m.new_format
FROM format_reclassification m WHERE p.id=m.publication_id;
UPDATE public.pdfs d SET format_type=m.new_format
FROM format_reclassification m WHERE d.publication_id=m.publication_id
AND (d.format_type IS NULL OR d.format_type IN ('Short Vorts','Stories','Essays'))
AND (d.content_type IS NULL OR d.content_type NOT IN ('Questions & Answers') OR m.new_format='Questions & Answers');
-- Older unlinked or misidentified editions require individual review.
COMMIT;
