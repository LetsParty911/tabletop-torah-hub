-- EXTERNAL catalogue Supabase project only. Never apply to Lovable Cloud.
-- Apply explicitly before enabling snapshot fallback; do not auto-run in preview.
BEGIN;
LOCK TABLE public.pdfs IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE public.weekly_catalogue_snapshot AS
  SELECT id, title, subtitle, file_path, parsha_key, jewish_year, created_at,
         summary_quick, content_type, summary_audio_path, primary_category, tags,
         publication, description, audience, format_type, page_count, badge,
         featured_slot, publication_id, published
  FROM public.pdfs WHERE published IS TRUE WITH NO DATA;
ALTER TABLE public.weekly_catalogue_snapshot ADD PRIMARY KEY (id);
ALTER TABLE public.weekly_catalogue_snapshot ADD CONSTRAINT weekly_snapshot_published_only CHECK (published IS TRUE);
CREATE INDEX weekly_snapshot_created_id ON public.weekly_catalogue_snapshot (created_at DESC, id);
ALTER TABLE public.weekly_catalogue_snapshot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.weekly_catalogue_snapshot FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.weekly_catalogue_snapshot TO service_role;

-- Transactional projection: additions, withdrawals, metadata changes, ID
-- changes and deletes all invalidate/refresh the same snapshot atomically.
-- No public/read-time writes, timestamps, TTL assumptions or raw article text.
CREATE FUNCTION public.sync_weekly_catalogue_snapshot() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    TRUNCATE public.weekly_catalogue_snapshot;
    RETURN NULL;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    DELETE FROM public.weekly_catalogue_snapshot WHERE id = OLD.id;
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.published IS TRUE THEN
    INSERT INTO public.weekly_catalogue_snapshot
    SELECT NEW.id, NEW.title, NEW.subtitle, NEW.file_path, NEW.parsha_key,
           NEW.jewish_year, NEW.created_at, NEW.summary_quick, NEW.content_type,
           NEW.summary_audio_path, NEW.primary_category, NEW.tags, NEW.publication,
           NEW.description, NEW.audience, NEW.format_type, NEW.page_count, NEW.badge,
           NEW.featured_slot, NEW.publication_id, NEW.published;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_weekly_catalogue_snapshot() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER sync_weekly_catalogue_snapshot_rows
AFTER INSERT OR UPDATE OR DELETE ON public.pdfs
FOR EACH ROW EXECUTE FUNCTION public.sync_weekly_catalogue_snapshot();
CREATE TRIGGER sync_weekly_catalogue_snapshot_truncate
AFTER TRUNCATE ON public.pdfs
FOR EACH STATEMENT EXECUTE FUNCTION public.sync_weekly_catalogue_snapshot();
INSERT INTO public.weekly_catalogue_snapshot
SELECT id, title, subtitle, file_path, parsha_key, jewish_year, created_at,
       summary_quick, content_type, summary_audio_path, primary_category, tags,
       publication, description, audience, format_type, page_count, badge,
       featured_slot, publication_id, published
FROM public.pdfs WHERE published IS TRUE;
COMMIT;
