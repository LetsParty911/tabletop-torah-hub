-- Expand the format constraint before deploying the new upload options.
-- Only reclassify the three confirmed canonical series, retaining other metadata.
BEGIN;
ALTER TABLE public.pdfs
  DROP CONSTRAINT pdfs_format_type_check,
  ADD CONSTRAINT pdfs_format_type_check
  CHECK (format_type IS NULL OR format_type IN (
    'Short Vorts', 'Stories', 'Halacha', 'Essays',
    'Questions & Answers', 'Illustrated Torah', 'Puzzles & Activities'
  ));

-- Preserve any unrelated formats and any intentional intervening reclassification.
UPDATE public.publications
SET default_format_type = 'Questions & Answers'
WHERE id = '0fa3db5f-c153-4311-a007-415c3c022143'
  AND (default_format_type IS NULL OR default_format_type = 'Short Vorts');

UPDATE public.publications
SET default_format_type = 'Illustrated Torah'
WHERE id = '19ad2855-de08-47b2-a327-c3191a6e67b9'
  AND (default_format_type IS NULL OR default_format_type = 'Stories');

UPDATE public.publications
SET default_format_type = 'Puzzles & Activities'
WHERE id = 'acb756a2-fceb-4380-a678-40853c58340d'
  AND default_format_type IS NULL;

UPDATE public.pdfs
SET format_type = 'Questions & Answers'
WHERE publication_id = '0fa3db5f-c153-4311-a007-415c3c022143'
  AND (format_type IS NULL OR format_type = 'Short Vorts');

UPDATE public.pdfs
SET format_type = 'Illustrated Torah'
WHERE publication_id = '19ad2855-de08-47b2-a327-c3191a6e67b9'
  AND (format_type IS NULL OR format_type = 'Stories');

UPDATE public.pdfs
SET format_type = 'Puzzles & Activities'
WHERE publication_id = 'acb756a2-fceb-4380-a678-40853c58340d'
  AND format_type IS NULL;
COMMIT;
