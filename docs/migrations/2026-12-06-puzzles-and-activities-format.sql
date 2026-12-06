-- Expand the existing format check without changing any existing publication data.
-- Apply before deploying the frontend/server code that accepts the new format.
BEGIN;
ALTER TABLE public.pdfs
  DROP CONSTRAINT pdfs_format_type_check,
  ADD CONSTRAINT pdfs_format_type_check
  CHECK (format_type IS NULL OR format_type IN (
    'Short Vorts', 'Stories', 'Halacha', 'Essays', 'Puzzles & Activities'
  ));
COMMIT;
