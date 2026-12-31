-- Dec 31 owner-approved successor to the Dec 28 newcomer function; preserve IP and ASN evidence.
--
-- NOT a migration, and not run by any build or deploy. Running it needs the
-- owner's authorization. Without it the card still works: the app reads the
-- events in pages and combines them itself (src/lib/newcomer-data.server.ts).
--
-- The function returns the newcomers in the three newest weeks and the events
-- needed to judge their visits: those visits, and any visit that began in the
-- same ten seconds as one of them, because the automation rule compares visits
-- that began together. Events alike in every column the visitor rules read are
-- combined into one row with a count and a first and last time. It applies no
-- visitor rule: the app's shared classification still decides what counts.
--
-- A rule that reads a new column, or reads metadata or individual times from a
-- combined event, needs this function and newcomer-data.server.ts changed
-- together. The app ignores an installed function that lacks a column.
--
-- A new or changed rule that compares one visit with another must be checked
-- against the "needed" step below, which otherwise would hide visits from it.
--
-- Undo: 2026-12-28-newcomer-card-data.rollback.sql
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$ BEGIN IF md5(pg_get_functiondef('public.tftt_newcomer_card_v1(timestamptz)'::regprocedure)) <> '6b21aa3c9d0935c43f665fb453f83828' THEN RAISE EXCEPTION 'Newcomer function changed; stop'; END IF; END $$;

CREATE OR REPLACE FUNCTION public.tftt_newcomer_card_v1(p_since timestamptz)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_catalog
-- Room to sort and group in memory instead of spilling to disk.
SET work_mem = '32MB'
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
           e.region COLLATE "C" AS region, e.country COLLATE "C" AS country,
           e.ip_address COLLATE "C" AS ip_address, e.asn, e.metadata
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
           user_agent, is_internal, as_organization, city, region, country, ip_address, asn, metadata,
           occurred_at AS first_at, occurred_at AS last_at, event_id AS first_id, 1::bigint AS n
    FROM relevant
    WHERE coalesce(event_name, '') IN ('publication_click', 'download')
    UNION ALL
    SELECT event_name, path, visitor_id, session_id, device_type, source_group, referrer_host,
           user_agent, is_internal, as_organization, city, region, country, ip_address, asn, NULL::jsonb,
           min(occurred_at), max(occurred_at),
           -- The id of the group's first event by time and then id, without sorting
           -- every row: epoch seconds as text are all one width.
           split_part(min(extract(epoch FROM occurred_at)::text || ' ' || coalesce(event_id, '')), ' ', 2),
           count(*)
    FROM relevant
    WHERE coalesce(event_name, '') NOT IN ('publication_click', 'download')
    GROUP BY event_name, path, visitor_id, session_id, device_type, source_group, referrer_host,
             user_agent, is_internal, as_organization, city, region, country, ip_address, asn
  ),
  -- Each distinct visitor description is sent once and referred to by number.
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
  )
$function$;

REVOKE ALL ON FUNCTION public.tftt_newcomer_card_v1(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tftt_newcomer_card_v1(timestamptz) TO service_role;
NOTIFY pgrst, 'reload schema';

COMMIT;
