-- Undo for 2026-12-28-newcomer-card-data.sql. Owner authorization required.
-- The app falls back to reading events in pages once the function is gone.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP FUNCTION IF EXISTS public.tftt_newcomer_card_v1(timestamptz);
NOTIFY pgrst, 'reload schema';
COMMIT;
