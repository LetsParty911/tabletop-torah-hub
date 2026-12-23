CREATE TABLE public.intro_video_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  event_id text NOT NULL UNIQUE,
  occurred_at timestamptz NOT NULL,
  visitor_id text NOT NULL,
  session_id text NOT NULL,
  video text NOT NULL,
  action text NOT NULL CHECK (action IN ('impression','click','start','progress_25','progress_50','progress_75','complete','watch_time')),
  placement text NOT NULL DEFAULT 'unknown' CHECK (placement IN ('homepage','about','unknown')),
  device_type text NOT NULL DEFAULT 'unknown',
  watched_seconds numeric(7,1) CHECK (watched_seconds IS NULL OR (watched_seconds >= 0 AND watched_seconds <= 600))
);
COMMENT ON TABLE public.intro_video_events IS 'Introduction video engagement only. Deliberately separate from canonical analytics: no referral, campaign, location, IP or user-agent data. Server (service role) only.';
CREATE INDEX intro_video_events_occurred_at_idx ON public.intro_video_events (occurred_at DESC);
GRANT ALL ON public.intro_video_events TO service_role;
ALTER TABLE public.intro_video_events ENABLE ROW LEVEL SECURITY;