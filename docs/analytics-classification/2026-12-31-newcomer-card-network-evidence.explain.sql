-- What tftt_newcomer_card_v1(now() - interval '25 days') costs on this
-- database, measured before installing it. READ-ONLY: it cannot write, and
-- EXPLAIN shows the plan and timings, not visitor data.
--
-- The function is not installed, so this runs its body. It forces a generic
-- plan because that is how PostgreSQL 17 plans the body inside the function.
--
-- Run the whole file as one query; the result shown is the plan. A prepared
-- name works once per connection: if it "already exists", change _1 to _2 in
-- both places.
--
-- Once the function is installed, this times the function itself:
--   EXPLAIN (ANALYZE, BUFFERS) SELECT public.tftt_newcomer_card_v1(now() - interval '25 days');
SET LOCAL transaction_read_only = on;
SET LOCAL statement_timeout = '60s';
SET LOCAL work_mem = '32MB';
SET LOCAL plan_cache_mode = force_generic_plan;

PREPARE tftt_newcomer_explain_1(timestamptz) AS
  WITH recent_first AS (
    SELECT DISTINCT ON (e.visitor_id)
           e.visitor_id, e.occurred_at AS first_seen_at,
           COALESCE(NULLIF(e.source_group, ''), 'Direct') AS first_source_group,
           NULLIF(e.utm_source, '') AS first_utm_source,
           e.device_type AS first_device, e.city AS first_city, e.region AS first_region
    FROM public.analytics_events e
    WHERE e.occurred_at >= $1
      AND e.visitor_id IS NOT NULL AND e.visitor_id <> '' AND e.is_internal = false
    ORDER BY e.visitor_id, e.occurred_at, e.id
  ),
  identities AS MATERIALIZED (
    SELECT f.visitor_id, f.first_seen_at,
           ((date_trunc('week', (f.first_seen_at AT TIME ZONE 'America/New_York') - interval '3 days 18:00:00')
             + interval '3 days 18:00:00') AT TIME ZONE 'America/New_York') AS week_start_at,
           ((date_trunc('week', (f.first_seen_at AT TIME ZONE 'America/New_York') - interval '3 days 18:00:00')
             + interval '10 days 18:00:00') AT TIME ZONE 'America/New_York') AS week_end_at,
           f.first_source_group, f.first_utm_source, f.first_device, f.first_city, f.first_region
    FROM recent_first f
    WHERE NOT EXISTS (
      SELECT 1 FROM public.analytics_events o
      WHERE o.visitor_id = f.visitor_id AND o.occurred_at < $1 AND o.is_internal = false
    )
  ),
  shown AS MATERIALIZED (
    SELECT visitor_id, first_seen_at, week_start_at, week_end_at, first_source_group,
           first_utm_source, first_device, first_city, first_region
    FROM (SELECT i.*, dense_rank() OVER (ORDER BY i.week_start_at DESC) AS week_number FROM identities i) n
    WHERE week_number <= 3
  ),
  bounds AS (
    SELECT greatest($1, min(first_seen_at) - interval '1 day') AS from_at
    FROM shown HAVING count(*) > 0
  ),
  events AS MATERIALIZED (
    SELECT e.event_id COLLATE "C" AS event_id, e.event_name COLLATE "C" AS event_name, e.occurred_at,
           e.path COLLATE "C" AS path, e.visitor_id COLLATE "C" AS visitor_id,
           e.session_id COLLATE "C" AS session_id, e.device_type COLLATE "C" AS device_type,
           e.source_group COLLATE "C" AS source_group, e.referrer_host COLLATE "C" AS referrer_host,
           e.user_agent COLLATE "C" AS user_agent, e.is_internal,
           e.as_organization COLLATE "C" AS as_organization, e.city COLLATE "C" AS city,
           e.region COLLATE "C" AS region, e.country COLLATE "C" AS country,
           e.ip_address COLLATE "C" AS ip_address, e.asn, e.metadata
    FROM public.analytics_events e CROSS JOIN bounds b
    WHERE e.occurred_at >= b.from_at AND btrim(coalesce(e.session_id, '')) <> ''
  ),
  visits AS MATERIALIZED (
    SELECT btrim(session_id) AS visit,
           floor(extract(epoch FROM min(occurred_at)) / 10) AS slot,
           bool_or(btrim(visitor_id) IN (SELECT visitor_id FROM shown)) AS has_newcomer
    FROM events
    GROUP BY btrim(session_id)
  ),
  needed AS MATERIALIZED (
    SELECT visit FROM visits
    WHERE slot IN (SELECT slot FROM visits WHERE has_newcomer)
  ),
  relevant AS (
    SELECT * FROM events WHERE btrim(session_id) IN (SELECT visit FROM needed)
  ),
  combined AS (
    SELECT event_name, path, visitor_id, session_id, device_type, source_group, referrer_host,
           user_agent, is_internal, as_organization, city, region, country, ip_address, asn, metadata,
           occurred_at AS first_at, occurred_at AS last_at, event_id AS first_id, 1::bigint AS n
    FROM relevant
    WHERE coalesce(event_name, '') IN ('publication_click', 'download')
    UNION ALL
    SELECT event_name, path, visitor_id, session_id, device_type, source_group, referrer_host,
           user_agent, is_internal, as_organization, city, region, country, ip_address, asn, NULL::jsonb,
           min(occurred_at), max(occurred_at),
           split_part(min(extract(epoch FROM occurred_at)::text || ' ' || coalesce(event_id, '')), ' ', 2),
           count(*)
    FROM relevant
    WHERE coalesce(event_name, '') NOT IN ('publication_click', 'download')
    GROUP BY event_name, path, visitor_id, session_id, device_type, source_group, referrer_host,
             user_agent, is_internal, as_organization, city, region, country, ip_address, asn
  ),
  numbered AS MATERIALIZED (
    SELECT c.*,
           dense_rank() OVER (ORDER BY device_type, source_group, referrer_host, user_agent,
             is_internal, as_organization, city, region, country, ip_address, asn) - 1 AS profile
    FROM combined c
  )
  SELECT jsonb_build_object(
    'version', 1,
    'identities', coalesce(
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.first_seen_at DESC, s.visitor_id) FROM shown s),
      '[]'::jsonb),
    'profileColumns', jsonb_build_array('device_type', 'source_group', 'referrer_host', 'user_agent',
      'is_internal', 'as_organization', 'city', 'region', 'country', 'ip_address', 'asn'),
    'profiles', coalesce(
      (SELECT jsonb_agg(jsonb_build_array(device_type, source_group, referrer_host, user_agent,
                is_internal, as_organization, city, region, country, ip_address, asn) ORDER BY profile)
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
  );

EXPLAIN (ANALYZE, BUFFERS) EXECUTE tftt_newcomer_explain_1(now() - interval '25 days');
