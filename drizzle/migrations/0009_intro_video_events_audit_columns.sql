-- Additive, backward-compatible change to public.intro_video_events (Lovable Cloud).
-- NOT APPLIED. Preview and the published site share one database, so this runs
-- only after explicit owner approval, and BEFORE the code is published.
--
-- * No existing row is changed or removed. Existing rows read traffic_class
--   'unknown' (Unknown / Legacy): they are never assumed to be public readers.
-- * The currently published code keeps working unchanged after this runs.
-- * No referral, campaign, IP, location or user-agent column is added.

ALTER TABLE public.intro_video_events
  ADD COLUMN IF NOT EXISTS play_id text,
  ADD COLUMN IF NOT EXISTS traffic_class text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS error_code text;

ALTER TABLE public.intro_video_events DROP CONSTRAINT IF EXISTS intro_video_events_action_check;
ALTER TABLE public.intro_video_events ADD CONSTRAINT intro_video_events_action_check
  CHECK (action IN ('impression','click','start','progress_25','progress_50','progress_75','complete','ended_skipped','watch_time','error'));

ALTER TABLE public.intro_video_events ADD CONSTRAINT intro_video_events_traffic_class_check
  CHECK (traffic_class IN ('public','owner','internal','automated_qa','preview','unknown'));

ALTER TABLE public.intro_video_events ADD CONSTRAINT intro_video_events_error_code_check
  CHECK (error_code IS NULL OR error_code IN ('aborted','network','decode','src_not_supported','unknown'));

ALTER TABLE public.intro_video_events ADD CONSTRAINT intro_video_events_play_id_check
  CHECK (play_id IS NULL OR play_id ~ '^[A-Za-z0-9-]{8,64}$');

CREATE INDEX IF NOT EXISTS intro_video_events_class_occurred_idx
  ON public.intro_video_events (traffic_class, occurred_at DESC);

COMMENT ON TABLE public.intro_video_events IS 'Authoritative store for introduction video engagement. Deliberately separate from canonical analytics: no referral, campaign, location, IP or user-agent data. traffic_class is decided by the server. Server (service role) only.';
