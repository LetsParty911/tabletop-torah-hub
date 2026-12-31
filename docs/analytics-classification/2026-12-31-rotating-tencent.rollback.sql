-- Restore pre-release definitions only; no raw records touched.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE OR REPLACE VIEW public.analytics_sessions_classified AS
 WITH s AS (
         SELECT e.session_id,
            e.visitor_id,
            min(e.occurred_at) AS started_at,
            max(e.occurred_at) AS ended_at,
            EXTRACT(epoch FROM max(e.occurred_at) - min(e.occurred_at))::integer AS active_span_seconds,
            count(*) FILTER (WHERE e.event_name = 'page_view'::text) AS page_views,
            count(*) FILTER (WHERE e.event_name = 'human_signal'::text) AS human_signals,
            count(DISTINCT COALESCE(e.metadata ->> 'action_id'::text, e.id::text)) FILTER (WHERE e.event_name = 'download_served'::text) AS download_actions,
            count(*) FILTER (WHERE e.event_name = ANY (ARRAY['download'::text, 'publication_click'::text, 'filter_change'::text, 'search'::text, 'share_click'::text, 'signup'::text, 'print_click'::text, 'chooser_select'::text, 'recommendation_click'::text, 'my_table_add'::text, 'my_table_remove'::text, 'my_table_open'::text])) AS interaction_actions,
            bool_or(COALESCE(e.is_internal, false)) AS is_internal,
            max(e.as_organization) AS as_organization,
            max(e.device_type) AS device_type,
            max(e.city) AS city,
            max(e.region) AS region,
            max(e.country) AS country,
            max(e.source_group) AS source_group,
            bool_or(e.is_new_visitor) AS is_new_visitor
           FROM analytics_events e
          WHERE e.session_id IS NOT NULL
          GROUP BY e.session_id, e.visitor_id
        ), ev AS (
         SELECT e.id AS event_id,
            e.event_name,
            e.metadata,
            e.path,
            e.is_internal,
            e.as_organization,
            e.user_agent,
            e.city,
            e.region,
            e.country,
            btrim(e.session_id) AS sid,
            NULLIF(btrim(e.visitor_id), ''::text) AS vid,
            floor(EXTRACT(epoch FROM e.occurred_at) * 1000::numeric)::bigint AS ms,
            regexp_replace(replace(lower(btrim(COALESCE(e.as_organization, ''::text))), ','::text, ''::text), '[[:space:]]+'::text, ' '::text, 'g'::text) AS org,
            lower(btrim(COALESCE(e.referrer_host, ''::text))) AS ref,
            NULLIF(btrim(e.source_group), ''::text) AS src,
            NULLIF(btrim(e.device_type), ''::text) AS dev,
            regexp_replace(regexp_replace(lower(btrim(COALESCE(e.ip_address, ''::text))), '^::ffff:'::text, ''::text), '/(32|128)$'::text, ''::text) AS ip
           FROM analytics_events e
          WHERE e.session_id IS NOT NULL AND btrim(e.session_id) <> ''::text
        ), agg AS (
         SELECT ev.sid,
            min(ev.ms) AS first_ms,
            max(ev.ms) - min(ev.ms) AS duration_ms,
            COALESCE((array_agg(ev.src ORDER BY ev.ms, ev.event_id) FILTER (WHERE ev.src IS NOT NULL AND ev.src <> 'Direct'::text))[1], 'Direct'::text) AS source,
            COALESCE((array_agg(ev.dev ORDER BY ev.ms, ev.event_id) FILTER (WHERE ev.dev IS NOT NULL AND ev.dev <> 'unknown'::text))[1], 'unknown'::text) AS device,
            COALESCE((array_agg(ev.org ORDER BY ev.ms, ev.event_id) FILTER (WHERE NULLIF(btrim(ev.as_organization), ''::text) IS NOT NULL))[1], ''::text) AS organization,
            COALESCE((array_agg(ev.ref ORDER BY ev.ms, ev.event_id) FILTER (WHERE ev.ref <> ''::text))[1], ''::text) AS referrer,
            count(*) FILTER (WHERE ev.event_name = 'page_view'::text) AS pageviews,
            count(DISTINCT NULLIF(btrim(ev.path), ''::text)) FILTER (WHERE ev.event_name = 'page_view'::text) AS paths,
            count(*) FILTER (WHERE ev.event_name = 'publication_impression'::text) AS impressions,
            count(*) FILTER (WHERE ev.event_name = 'human_signal'::text) AS human_signals,
            count(*) FILTER (WHERE ev.event_name = 'heartbeat'::text) AS heartbeats,
            count(*) FILTER (WHERE ev.event_name = 'session_start'::text) AS session_starts,
            count(*) FILTER (WHERE ev.event_name = 'scroll_depth'::text) AS scrolls,
            COALESCE(bool_or(ev.event_name = ANY (ARRAY['download'::text, 'publication_click'::text, 'filter_change'::text, 'search'::text, 'share_click'::text, 'signup'::text, 'print_click'::text, 'chooser_select'::text, 'recommendation_click'::text, 'my_table_add'::text, 'my_table_remove'::text, 'my_table_open'::text])), false) AS intent,
            COALESCE(bool_or(COALESCE(ev.is_internal, false) OR (ev.org = ANY (ARRAY['lovable infra'::text, 'lovable sandbox'::text])) OR (ev.sid = ANY (ARRAY['497fe6bd-d9d4-495c-a9a9-a0da36c012f0'::text, '08010a70-0f60-4321-816e-b5053a84e23c'::text, '7ab3d940-ee5a-444e-9431-e3e1a5aea619'::text])) OR (ev.ip = ANY (ARRAY['45.63.18.99'::text])) OR (ev.ref = ANY (ARRAY['lovable.dev'::text, 'lovable.app'::text])) OR ev.ref ~~ '%.lovable.dev'::text OR ev.ref ~~ '%.lovable.app'::text OR lower(COALESCE(ev.user_agent, ''::text)) ~~ '%lovableapp/%'::text), false) AS internal,
            COALESCE(bool_or(lower(btrim(COALESCE(ev.city, ''::text))) = 'des moines'::text AND lower(btrim(COALESCE(ev.region, ''::text))) = 'iowa'::text AND upper(btrim(COALESCE(ev.country, ''::text))) = 'US'::text AND ev.org = 'microsoft corporation'::text), false) AS owner_excluded
           FROM ev
          GROUP BY ev.sid
        ), taps AS (
         SELECT ev.sid,
            ev.vid,
            lower(ev.metadata ->> 'action_id'::text) AS action_id,
            min(ev.ms) AS tap_ms
           FROM ev
          WHERE ev.event_name = 'publication_click'::text AND btrim(ev.metadata ->> 'action'::text) = 'open_pdf'::text AND (ev.metadata ->> 'action_id'::text) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text
          GROUP BY ev.sid, ev.vid, (lower(ev.metadata ->> 'action_id'::text))
        ), visitor_clicks AS (
         SELECT ev.sid,
            ev.vid,
            count(*) FILTER (WHERE COALESCE(btrim(ev.metadata ->> 'action'::text), ''::text) <> 'open_pdf'::text) + count(DISTINCT lower(ev.metadata ->> 'action_id'::text)) FILTER (WHERE btrim(ev.metadata ->> 'action'::text) = 'open_pdf'::text AND (ev.metadata ->> 'action_id'::text) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AS valid_clicks
           FROM ev
          WHERE ev.event_name = 'publication_click'::text
          GROUP BY ev.sid, ev.vid
        ), max_clicks AS (
         SELECT visitor_clicks.sid,
            max(visitor_clicks.valid_clicks) AS max_valid_clicks
           FROM visitor_clicks
          GROUP BY visitor_clicks.sid
        ), rolling AS (
         SELECT taps.sid,
            taps.tap_ms - lag(taps.tap_ms, 9) OVER (PARTITION BY taps.sid, taps.vid ORDER BY taps.tap_ms) AS span
           FROM taps
        ), bursts AS (
         SELECT rolling.sid,
            COALESCE(bool_or(rolling.span <= 1000), false) AS tagged_burst
           FROM rolling
          GROUP BY rolling.sid
        ), onehit_buckets AS (
         SELECT agg.first_ms / 10000 AS bucket,
            count(*) AS n
           FROM agg
          WHERE NOT agg.intent AND agg.human_signals = 0 AND agg.source = 'Direct'::text AND agg.device = 'desktop'::text AND agg.duration_ms <= 2000 AND agg.pageviews <= 1 AND NOT (agg.duration_ms <= 60000 AND agg.heartbeats >= 10)
          GROUP BY (agg.first_ms / 10000)
        ), policy AS (
         SELECT a.sid,
            a.intent,
            a.human_signals,
            a.internal,
            a.owner_excluded,
            a.pageviews,
            a.paths,
            a.impressions,
            a.duration_ms,
            a.organization ~ '(amazon\.com|amazon technologies|amazon data services|cisco opendns|cloudflare|fastly|latitude\.sh|microsoft corporation|microsoft azure|azure cloud|google cloud|digitalocean|hetzner online|ovh sas|ovh hosting|ovhcloud|leaseweb|oracle cloud|oracle public cloud|alibaba cloud|alicloud)'::text AS cloud,
            a.referrer = 'r.email1.shopfeed.com'::text AND a.organization ~ '(microsoft corporation|microsoft azure|azure cloud|amazon\.com|amazon technologies|amazon data services)'::text AS scanner,
            a.organization ~ '(cloudflare|fastly)'::text AND a.device = 'mobile'::text AND a.human_signals > 0 AND a.duration_ms >= 29500 AND a.pageviews >= 2 AND a.paths >= 2 AND a.scrolls > 0 AND a.heartbeats > 0 AS relay,
            a.human_signals = 0 AND a.duration_ms < 3500 AND COALESCE(b.tagged_burst, false) AS open_pdf_burst,
            COALESCE(m.max_valid_clicks, 0::bigint) >= 20 AND a.duration_ms <= 5000 AND a.human_signals = 0 AND a.heartbeats = 0 AS rapid_publication_burst,
            a.session_starts > 0 AND a.source = 'Direct'::text AND a.device = 'desktop'::text AND a.pageviews = 1 AND a.human_signals > 0 AND NOT a.intent AND a.heartbeats = 0 AND a.duration_ms <= 100 AS rapid_passive_start,
            NOT a.intent AND a.human_signals = 0 AND a.source = 'Direct'::text AND a.device = 'desktop'::text AND (a.duration_ms <= 60000 AND a.heartbeats >= 10 OR a.duration_ms <= 2000 AND a.pageviews <= 1 AND COALESCE(o.n, 0::bigint) >= 8 OR a.first_ms >= '1789691400000'::bigint AND a.first_ms < '1789694100000'::bigint AND a.pageviews <= 1 AND a.impressions = 0 AND a.heartbeats <= 1) AS passive_automation
           FROM agg a
             LEFT JOIN max_clicks m ON m.sid = a.sid
             LEFT JOIN bursts b ON b.sid = a.sid
             LEFT JOIN onehit_buckets o ON o.bucket = (a.first_ms / 10000)
        ), labels AS (
         SELECT p.sid,
            p.intent,
                CASE
                    WHEN p.internal THEN 'internal_test'::text
                    WHEN p.owner_excluded THEN 'suspected_automation'::text
                    WHEN p.scanner THEN
                    CASE
                        WHEN p.intent OR p.human_signals > 0 THEN 'uncertain'::text
                        ELSE 'suspected_automation'::text
                    END
                    WHEN p.open_pdf_burst OR p.rapid_passive_start OR p.rapid_publication_burst THEN 'uncertain'::text
                    WHEN p.intent THEN
                    CASE
                        WHEN p.human_signals > 0 THEN 'high_confidence_human'::text
                        ELSE 'likely_human'::text
                    END
                    WHEN p.cloud AND p.relay THEN 'likely_human'::text
                    WHEN p.cloud AND (p.passive_automation OR p.human_signals = 0 AND p.pageviews <= 1 AND p.impressions = 0 AND p.duration_ms < 30000) THEN 'suspected_automation'::text
                    WHEN p.cloud THEN 'uncertain'::text
                    WHEN p.human_signals > 0 THEN 'likely_human'::text
                    WHEN p.passive_automation THEN 'suspected_automation'::text
                    WHEN p.paths >= 3 AND p.duration_ms >= 30000 THEN 'likely_human'::text
                    WHEN p.paths >= 2 AND p.impressions > 0 AND p.duration_ms >= 10000 THEN 'likely_human'::text
                    ELSE 'uncertain'::text
                END AS confidence
           FROM policy p
        )
 SELECT s.session_id,
    s.visitor_id,
    s.started_at,
    s.ended_at,
    s.active_span_seconds,
    s.page_views,
    s.human_signals,
    s.download_actions,
    s.interaction_actions,
    s.is_internal,
    s.as_organization,
    s.device_type,
    s.city,
    s.region,
    s.country,
    s.source_group,
    s.is_new_visitor,
        CASE
            WHEN l.confidence = 'internal_test'::text THEN 'internal'::text
            WHEN l.confidence = 'suspected_automation'::text THEN 'likely_automated'::text
            WHEN (l.confidence = ANY (ARRAY['high_confidence_human'::text, 'likely_human'::text])) AND l.intent THEN 'qualified_human'::text
            WHEN l.confidence = 'likely_human'::text THEN 'likely_human'::text
            ELSE 'unclassified'::text
        END AS traffic_class,
        CASE
            WHEN l.confidence = ANY (ARRAY['high_confidence_human'::text, 'likely_human'::text]) THEN true
            WHEN l.confidence = ANY (ARRAY['internal_test'::text, 'suspected_automation'::text]) THEN false
            ELSE NULL::boolean
        END AS counts_as_qualified_visitor
   FROM s
     LEFT JOIN labels l ON l.sid = btrim(s.session_id);
CREATE OR REPLACE FUNCTION public.tftt_newcomer_card_v1(p_since timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
 SET work_mem TO '32MB'
AS $function$
  -- Who is new, and in which week, is defined as in the view
  -- analytics_newcomer_cohorts_v1: change both together. The view works out
  -- every visitor's first visit over all history on each request, which alone
  -- came close to the API's 8 second limit. Here only visitors seen since
  -- p_since are looked at, and those also seen earlier are then dropped.
  WITH recent_first AS (
    SELECT DISTINCT ON (e.visitor_id)
           e.visitor_id, e.occurred_at AS first_seen_at,
           COALESCE(NULLIF(e.source_group, ''), 'Direct') AS first_source_group,
           NULLIF(e.utm_source, '') AS first_utm_source,
           e.device_type AS first_device, e.city AS first_city, e.region AS first_region
    FROM public.analytics_events e
    WHERE e.occurred_at >= p_since
      AND e.visitor_id IS NOT NULL AND e.visitor_id <> '' AND e.is_internal = false
    ORDER BY e.visitor_id, e.occurred_at, e.id
  ),
  identities AS MATERIALIZED (
    SELECT f.visitor_id, f.first_seen_at,
           -- Weeks begin Thursday at 6pm in New York.
           ((date_trunc('week', (f.first_seen_at AT TIME ZONE 'America/New_York') - interval '3 days 18:00:00')
             + interval '3 days 18:00:00') AT TIME ZONE 'America/New_York') AS week_start_at,
           ((date_trunc('week', (f.first_seen_at AT TIME ZONE 'America/New_York') - interval '3 days 18:00:00')
             + interval '10 days 18:00:00') AT TIME ZONE 'America/New_York') AS week_end_at,
           f.first_source_group, f.first_utm_source, f.first_device, f.first_city, f.first_region
    FROM recent_first f
    WHERE NOT EXISTS (
      SELECT 1 FROM public.analytics_events o
      WHERE o.visitor_id = f.visitor_id AND o.occurred_at < p_since AND o.is_internal = false
    )
  ),
  -- The newcomers of the three newest weeks.
  shown AS MATERIALIZED (
    SELECT visitor_id, first_seen_at, week_start_at, week_end_at, first_source_group,
           first_utm_source, first_device, first_city, first_region
    FROM (SELECT i.*, dense_rank() OVER (ORDER BY i.week_start_at DESC) AS week_number FROM identities i) n
    WHERE week_number <= 3
  ),
  -- No row, so no events, when nobody is shown. A visit is judged as a whole,
  -- so reading starts a day before the earliest shown newcomer was first seen.
  bounds AS (
    SELECT greatest(p_since, min(first_seen_at) - interval '1 day') AS from_at
    FROM shown HAVING count(*) > 0
  ),
  -- COLLATE "C": text is only matched and ordered for grouping here, and byte
  -- comparison is far cheaper than language-aware comparison.
  events AS MATERIALIZED (
    SELECT e.event_id COLLATE "C" AS event_id, e.event_name COLLATE "C" AS event_name, e.occurred_at,
           e.path COLLATE "C" AS path, e.visitor_id COLLATE "C" AS visitor_id,
           e.session_id COLLATE "C" AS session_id, e.device_type COLLATE "C" AS device_type,
           e.source_group COLLATE "C" AS source_group, e.referrer_host COLLATE "C" AS referrer_host,
           e.user_agent COLLATE "C" AS user_agent, e.is_internal,
           e.as_organization COLLATE "C" AS as_organization, e.city COLLATE "C" AS city,
           e.region COLLATE "C" AS region, e.country COLLATE "C" AS country, e.metadata
    FROM public.analytics_events e CROSS JOIN bounds b
    WHERE e.occurred_at >= b.from_at AND btrim(coalesce(e.session_id, '')) <> ''
  ),
  -- One row per visit: the ten seconds it began in, and whether a shown
  -- newcomer is part of it.
  visits AS MATERIALIZED (
    SELECT btrim(session_id) AS visit,
           floor(extract(epoch FROM min(occurred_at)) / 10) AS slot,
           bool_or(btrim(visitor_id) IN (SELECT visitor_id FROM shown)) AS has_newcomer
    FROM events
    GROUP BY btrim(session_id)
  ),
  -- Their visits, and every visit that began in the same ten seconds as one.
  needed AS MATERIALIZED (
    SELECT visit FROM visits
    WHERE slot IN (SELECT slot FROM visits WHERE has_newcomer)
  ),
  relevant AS (
    SELECT * FROM events WHERE btrim(session_id) IN (SELECT visit FROM needed)
  ),
  combined AS (
    -- The card counts these one at a time, so they are never combined.
    SELECT event_name, path, visitor_id, session_id, device_type, source_group, referrer_host,
           user_agent, is_internal, as_organization, city, region, country, metadata,
           occurred_at AS first_at, occurred_at AS last_at, event_id AS first_id, 1::bigint AS n
    FROM relevant
    WHERE coalesce(event_name, '') IN ('publication_click', 'download')
    UNION ALL
    SELECT event_name, path, visitor_id, session_id, device_type, source_group, referrer_host,
           user_agent, is_internal, as_organization, city, region, country, NULL::jsonb,
           min(occurred_at), max(occurred_at),
           -- The id of the group's first event by time and then id, without sorting
           -- every row: epoch seconds as text are all one width.
           split_part(min(extract(epoch FROM occurred_at)::text || ' ' || coalesce(event_id, '')), ' ', 2),
           count(*)
    FROM relevant
    WHERE coalesce(event_name, '') NOT IN ('publication_click', 'download')
    GROUP BY event_name, path, visitor_id, session_id, device_type, source_group, referrer_host,
             user_agent, is_internal, as_organization, city, region, country
  ),
  -- Each distinct visitor description is sent once and referred to by number.
  numbered AS MATERIALIZED (
    SELECT c.*,
           dense_rank() OVER (ORDER BY device_type, source_group, referrer_host, user_agent,
             is_internal, as_organization, city, region, country) - 1 AS profile
    FROM combined c
  )
  SELECT jsonb_build_object(
    'version', 1,
    'identities', coalesce(
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.first_seen_at DESC, s.visitor_id) FROM shown s),
      '[]'::jsonb),
    'profileColumns', jsonb_build_array('device_type', 'source_group', 'referrer_host', 'user_agent',
      'is_internal', 'as_organization', 'city', 'region', 'country'),
    'profiles', coalesce(
      (SELECT jsonb_agg(jsonb_build_array(device_type, source_group, referrer_host, user_agent,
                is_internal, as_organization, city, region, country) ORDER BY profile)
       FROM (SELECT DISTINCT ON (profile) * FROM numbered ORDER BY profile) p),
      '[]'::jsonb),
    'rowColumns', jsonb_build_array('event_name', 'path', 'visitor_id', 'session_id'),
    'rows', coalesce(
      (SELECT jsonb_agg(jsonb_build_array(profile, event_name, path, visitor_id, session_id,
                floor(extract(epoch FROM first_at) * 1000)::bigint,
                floor(extract(epoch FROM last_at) * 1000)::bigint,
                n, metadata) ORDER BY first_at, first_id)
       FROM numbered),
      '[]'::jsonb)
  )
$function$;
COMMIT;
