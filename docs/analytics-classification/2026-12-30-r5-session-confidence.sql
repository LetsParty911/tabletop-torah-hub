-- R5.1 CANDIDATE: rapid uncorroborated short intent remains uncertain.
-- Historical replay figures below describe R5 baseline, not the R5.1 extension.
-- R5 CANDIDATE (P16, 2026-12-30; rebased 2026-12-31 on live md5 3179574d). NOT EXECUTED. Requires Daniel's explicit approval
-- and an independent review before it is run anywhere but an isolated database.
--
-- What it does: analytics_sessions_classified keeps its exact 19-column contract
-- (same names, types, order, one row per session_id + visitor_id, same 17 evidence
-- columns), but traffic_class and counts_as_qualified_visitor now come from the SAME
-- session-confidence policy the admin app uses (src/lib/human-sessions.ts and
-- src/lib/traffic-confidence.ts), decided once per trimmed session_id:
--   internal_test        -> traffic_class 'internal',         counts false
--   suspected_automation -> traffic_class 'likely_automated', counts false
--   high/likely human with a deliberate action -> 'qualified_human', counts true
--   likely human without one                   -> 'likely_human',    counts true
--   uncertain            -> traffic_class 'unclassified',     counts NULL (never human)
-- Rapid publication bursts (>=20 clicks in <=5 s, no human signal/heartbeat) and
-- Open PDF tap bursts (10 distinct taps within 1 s, <3.5 s, no human signal) are
-- uncertain, so they are never counted. So are rapid passive starts (Direct desktop,
-- one page, a human signal, no action, no heartbeat, <=100 ms; the rule already live
-- since 30 Dec). Internal also covers Darka's own address 45.63.18.99 (exact match,
-- ::ffff: prefix removed) and the owner-confirmed QA sessions 08010a70 and 7ab3d940. No rule uses country, region or city except
-- the owner's existing single Des Moines/Microsoft exclusion.
--
-- Read-only evidence (30 Dec 2026, BEGIN READ ONLY ... ROLLBACK on production):
--   15,925 rows before = 15,925 after, 0 unmatched rows, column types identical.
--   December replay: 3,707 sessions / 3,710 rows / 55,864 events,
--   app classifier vs this SQL: 0 mismatches.
--   Qualified sessions all history 3,795 -> 3,746; December 1,247 -> 1,227.
--   Dependents analytics_newcomer_cohorts_v1 and reporting.traffic_quality_daily_v1
--   run on top of it. The quality report gets one changed line (end of this file):
--   a session is 'internal' when is_internal OR traffic_class = 'internal', so
--   builder-QA and owner-confirmed QA sessions leave the report too.
-- CREATE OR REPLACE VIEW keeps the owner, grants (postgres, service_role) and the
-- dependent views. reloptions stay null, as today. Rollback: the .rollback.sql file.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Pre-guard: abort unless the live view is still the one the rollback restores
-- (rapid-passive-start version, read 2026-12-31, md5 3179574dc55e6a045c475db7f33f14ea).
DO $$
BEGIN
  IF md5(pg_get_viewdef('public.analytics_sessions_classified'::regclass, true)) <> '3179574dc55e6a045c475db7f33f14ea' THEN
    RAISE EXCEPTION 'analytics_sessions_classified changed since 2026-12-31; re-read before applying';
  END IF;
END $$;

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
           FROM public.analytics_events e
          WHERE e.session_id IS NOT NULL
          GROUP BY e.session_id, e.visitor_id
), ev AS (
         SELECT e.id AS event_id, e.event_name, e.metadata, e.path, e.is_internal, e.as_organization, e.user_agent, e.city, e.region, e.country,
            btrim(e.session_id) AS sid,
            NULLIF(btrim(e.visitor_id), '') AS vid,
            floor(EXTRACT(epoch FROM e.occurred_at) * 1000)::bigint AS ms,
            regexp_replace(replace(lower(btrim(COALESCE(e.as_organization, ''))), ',', ''), '[[:space:]]+', ' ', 'g') AS org,
            lower(btrim(COALESCE(e.referrer_host, ''))) AS ref,
            NULLIF(btrim(e.source_group), '') AS src,
            NULLIF(btrim(e.device_type), '') AS dev,
            regexp_replace(regexp_replace(lower(btrim(COALESCE(e.ip_address::text, ''))), '^::ffff:', ''), '/(32|128)$', '') AS ip
           FROM public.analytics_events e
          WHERE e.session_id IS NOT NULL AND btrim(e.session_id) <> ''
), agg AS (
         SELECT ev.sid, min(ev.ms) AS first_ms, max(ev.ms) - min(ev.ms) AS duration_ms,
            COALESCE((array_agg(ev.src ORDER BY ev.ms, ev.event_id) FILTER (WHERE ev.src IS NOT NULL AND ev.src <> 'Direct'))[1], 'Direct') AS source,
            COALESCE((array_agg(ev.dev ORDER BY ev.ms, ev.event_id) FILTER (WHERE ev.dev IS NOT NULL AND ev.dev <> 'unknown'))[1], 'unknown') AS device,
            COALESCE((array_agg(ev.org ORDER BY ev.ms, ev.event_id) FILTER (WHERE NULLIF(btrim(ev.as_organization), '') IS NOT NULL))[1], '') AS organization,
            COALESCE((array_agg(ev.ref ORDER BY ev.ms, ev.event_id) FILTER (WHERE ev.ref <> ''))[1], '') AS referrer,
            count(*) FILTER (WHERE ev.event_name = 'page_view') AS pageviews,
            count(DISTINCT NULLIF(btrim(ev.path), '')) FILTER (WHERE ev.event_name = 'page_view') AS paths,
            count(*) FILTER (WHERE ev.event_name = 'publication_impression') AS impressions,
            count(*) FILTER (WHERE ev.event_name = 'human_signal') AS human_signals,
            count(*) FILTER (WHERE ev.event_name = 'heartbeat') AS heartbeats,
            count(*) FILTER (WHERE ev.event_name = 'session_start') AS session_starts,
            count(*) FILTER (WHERE ev.event_name = 'scroll_depth') AS scrolls,
            COALESCE(bool_or(ev.event_name = ANY (ARRAY['download', 'publication_click', 'filter_change', 'search', 'share_click', 'signup', 'print_click', 'chooser_select', 'recommendation_click', 'my_table_add', 'my_table_remove', 'my_table_open'])), false) AS intent,
            count(*) FILTER (WHERE ev.event_name = 'download_served' OR (ev.event_name = 'pdf_route_result' AND ev.metadata ->> 'http_status' = '302')) AS route_evidence,
            COALESCE(bool_or(COALESCE(ev.is_internal, false) OR ev.org = ANY (ARRAY['lovable infra', 'lovable sandbox'])
               OR ev.sid = ANY (ARRAY['497fe6bd-d9d4-495c-a9a9-a0da36c012f0', '08010a70-0f60-4321-816e-b5053a84e23c', '7ab3d940-ee5a-444e-9431-e3e1a5aea619'])
               OR ev.ip = ANY (ARRAY['45.63.18.99'])
               OR ev.ref = ANY (ARRAY['lovable.dev', 'lovable.app']) OR ev.ref LIKE '%.lovable.dev' OR ev.ref LIKE '%.lovable.app'
               OR lower(COALESCE(ev.user_agent, '')) LIKE '%lovableapp/%'), false) AS internal,
            COALESCE(bool_or(lower(btrim(COALESCE(ev.city, ''))) = 'des moines' AND lower(btrim(COALESCE(ev.region, ''))) = 'iowa'
               AND upper(btrim(COALESCE(ev.country, ''))) = 'US' AND ev.org = 'microsoft corporation'), false) AS owner_excluded
           FROM ev
          GROUP BY ev.sid
), taps AS (
         SELECT ev.sid, ev.vid, lower(ev.metadata ->> 'action_id') AS action_id, min(ev.ms) AS tap_ms
           FROM ev
          WHERE ev.event_name = 'publication_click' AND btrim(ev.metadata ->> 'action') = 'open_pdf'
            AND (ev.metadata ->> 'action_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          GROUP BY ev.sid, ev.vid, lower(ev.metadata ->> 'action_id')
), visitor_clicks AS (
         SELECT ev.sid, ev.vid,
            count(*) FILTER (WHERE COALESCE(btrim(ev.metadata ->> 'action'), '') <> 'open_pdf')
            + count(DISTINCT lower(ev.metadata ->> 'action_id')) FILTER (WHERE btrim(ev.metadata ->> 'action') = 'open_pdf'
                AND (ev.metadata ->> 'action_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') AS valid_clicks
           FROM ev
          WHERE ev.event_name = 'publication_click'
          GROUP BY ev.sid, ev.vid
), max_clicks AS (
         SELECT visitor_clicks.sid, max(visitor_clicks.valid_clicks) AS max_valid_clicks
           FROM visitor_clicks
          GROUP BY visitor_clicks.sid
), rolling AS (
         SELECT taps.sid, taps.tap_ms - lag(taps.tap_ms, 9) OVER (PARTITION BY taps.sid, taps.vid ORDER BY taps.tap_ms) AS span
           FROM taps
), bursts AS (
         SELECT rolling.sid, COALESCE(bool_or(rolling.span <= 1000), false) AS tagged_burst
           FROM rolling
          GROUP BY rolling.sid
), onehit_buckets AS (
         SELECT agg.first_ms / 10000 AS bucket, count(*) AS n
           FROM agg
          WHERE NOT agg.intent AND agg.human_signals = 0 AND agg.source = 'Direct' AND agg.device = 'desktop'
            AND agg.duration_ms <= 2000 AND agg.pageviews <= 1 AND NOT (agg.duration_ms <= 60000 AND agg.heartbeats >= 10)
          GROUP BY (agg.first_ms / 10000)
), policy AS (
         SELECT a.sid, a.intent, a.human_signals, a.internal, a.owner_excluded, a.pageviews, a.paths, a.impressions, a.duration_ms,
            a.organization ~ '(amazon\.com|amazon technologies|amazon data services|cisco opendns|cloudflare|fastly|latitude\.sh|microsoft corporation|microsoft azure|azure cloud|google cloud|digitalocean|hetzner online|ovh sas|ovh hosting|ovhcloud|leaseweb|oracle cloud|oracle public cloud|alibaba cloud|alicloud)' AS cloud,
            a.referrer = 'r.email1.shopfeed.com' AND a.organization ~ '(microsoft corporation|microsoft azure|azure cloud|amazon\.com|amazon technologies|amazon data services)' AS scanner,
            a.organization ~ '(cloudflare|fastly)' AND a.device = 'mobile' AND a.human_signals > 0 AND a.duration_ms >= 29500
              AND a.pageviews >= 2 AND a.paths >= 2 AND a.scrolls > 0 AND a.heartbeats > 0 AS relay,
            a.human_signals = 0 AND a.duration_ms < 3500 AND COALESCE(b.tagged_burst, false) AS open_pdf_burst,
            COALESCE(m.max_valid_clicks, 0) >= 20 AND a.duration_ms <= 5000 AND a.human_signals = 0 AND a.heartbeats = 0 AS rapid_publication_burst,
            a.session_starts > 0 AND a.source = 'Direct' AND a.device = 'desktop' AND a.pageviews = 1 AND a.human_signals > 0
              AND NOT a.intent AND a.heartbeats = 0 AND a.duration_ms <= 100 AS rapid_passive_start,
            a.intent AND a.human_signals = 0 AND a.heartbeats = 0 AND a.scrolls = 0 AND a.pageviews <= 1 AND a.duration_ms < 3500 AND a.route_evidence = 0 AS rapid_uncorroborated_intent,
            NOT a.intent AND a.human_signals = 0 AND a.source = 'Direct' AND a.device = 'desktop' AND (
                 (a.duration_ms <= 60000 AND a.heartbeats >= 10)
              OR (a.duration_ms <= 2000 AND a.pageviews <= 1 AND COALESCE(o.n, 0) >= 8)
              OR (a.first_ms >= 1789691400000 AND a.first_ms < 1789694100000 AND a.pageviews <= 1 AND a.impressions = 0 AND a.heartbeats <= 1)
            ) AS passive_automation
           FROM agg a
             LEFT JOIN max_clicks m ON m.sid = a.sid
             LEFT JOIN bursts b ON b.sid = a.sid
             LEFT JOIN onehit_buckets o ON o.bucket = (a.first_ms / 10000)
), labels AS (
         SELECT p.sid,
            p.intent,
                CASE
                    WHEN p.internal THEN 'internal_test'
                    WHEN p.owner_excluded THEN 'suspected_automation'
                    WHEN p.scanner THEN CASE WHEN p.intent OR p.human_signals > 0 THEN 'uncertain' ELSE 'suspected_automation' END
                    WHEN p.open_pdf_burst OR p.rapid_passive_start OR p.rapid_publication_burst OR p.rapid_uncorroborated_intent THEN 'uncertain'
                    WHEN p.intent THEN CASE WHEN p.human_signals > 0 THEN 'high_confidence_human' ELSE 'likely_human' END
                    WHEN p.cloud AND p.relay THEN 'likely_human'
                    WHEN p.cloud AND (p.passive_automation OR (p.human_signals = 0 AND p.pageviews <= 1 AND p.impressions = 0 AND p.duration_ms < 30000)) THEN 'suspected_automation'
                    WHEN p.cloud THEN 'uncertain'
                    WHEN p.human_signals > 0 THEN 'likely_human'
                    WHEN p.passive_automation THEN 'suspected_automation'
                    WHEN p.paths >= 3 AND p.duration_ms >= 30000 THEN 'likely_human'
                    WHEN p.paths >= 2 AND p.impressions > 0 AND p.duration_ms >= 10000 THEN 'likely_human'
                    ELSE 'uncertain'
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
            WHEN l.confidence = 'internal_test' THEN 'internal'::text
            WHEN l.confidence = 'suspected_automation' THEN 'likely_automated'::text
            WHEN l.confidence = ANY (ARRAY['high_confidence_human', 'likely_human']) AND l.intent THEN 'qualified_human'::text
            WHEN l.confidence = 'likely_human' THEN 'likely_human'::text
            ELSE 'unclassified'::text
        END AS traffic_class,
        CASE
            WHEN l.confidence = ANY (ARRAY['high_confidence_human', 'likely_human']) THEN true
            WHEN l.confidence = ANY (ARRAY['internal_test', 'suspected_automation']) THEN false
            ELSE NULL::boolean
        END AS counts_as_qualified_visitor
   FROM s
     LEFT JOIN labels l ON l.sid = btrim(s.session_id);

-- Contract guard: abort (and roll back) unless the 19 columns are unchanged.
DO $$
DECLARE cols text;
BEGIN
  SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' ORDER BY attnum) INTO cols
    FROM pg_attribute
   WHERE attrelid = 'public.analytics_sessions_classified'::regclass AND attnum > 0 AND NOT attisdropped;
  IF cols IS DISTINCT FROM 'session_id:text,visitor_id:text,started_at:timestamp with time zone,ended_at:timestamp with time zone,active_span_seconds:integer,page_views:bigint,human_signals:bigint,download_actions:bigint,interaction_actions:bigint,is_internal:boolean,as_organization:text,device_type:text,city:text,region:text,country:text,source_group:text,is_new_visitor:boolean,traffic_class:text,counts_as_qualified_visitor:boolean' THEN
    RAISE EXCEPTION 'analytics_sessions_classified contract changed: %', cols;
  END IF;
END $$;

-- Quality report (P16 fix approved 30 Dec 2026): builder-QA and owner-confirmed QA
-- sessions are 'internal' through traffic_class, not only the raw is_internal flag,
-- so the report leaves them out. One line changes; everything else is the live
-- definition read on 2026-12-30 (md5 of pg_get_viewdef(...,true) = fe965c0874c9b3e6d5ed7543829eeba1).
-- Abort unless the live quality view is still that definition.
DO $$
BEGIN
  IF md5(pg_get_viewdef('reporting.traffic_quality_daily_v1'::regclass, true)) <> 'fe965c0874c9b3e6d5ed7543829eeba1' THEN
    RAISE EXCEPTION 'traffic_quality_daily_v1 changed since 2026-12-30: re-read it before applying';
  END IF;
END $$;

CREATE OR REPLACE VIEW reporting.traffic_quality_daily_v1 WITH (security_invoker = true) AS
 WITH first_start AS (
         SELECT DISTINCT ON (e.session_id) e.session_id,
            e.visitor_id,
            e.occurred_at AS session_started_at,
            e.referrer_host,
            e.utm_source,
            e.source_group
           FROM public.analytics_events e
          WHERE e.event_name = 'session_start'::text AND e.session_id IS NOT NULL
          ORDER BY e.session_id, e.occurred_at, e.id
        ), session_activity AS (
         SELECT e.session_id,
            count(*) FILTER (WHERE e.event_name = 'publication_click'::text) AS publication_clicks,
            count(*) FILTER (WHERE e.event_name = 'pdf_open'::text) AS pdf_open_events,
            count(*) FILTER (WHERE e.event_name = 'signup'::text AND COALESCE(e.metadata ->> 'already_subscribed'::text, 'false'::text) = 'false'::text) AS signup_events
           FROM public.analytics_events e
          WHERE e.session_id IS NOT NULL
          GROUP BY e.session_id
        ), labeled AS (
         SELECT (s.session_started_at AT TIME ZONE 'America/New_York'::text)::date AS report_date_et,
                CASE
                    WHEN lower(COALESCE(s.utm_source, ''::text)) = 'sender.net'::text THEN 'Sender.net'::text
                    WHEN lower(COALESCE(s.utm_source, ''::text)) = 'ourkehilla'::text THEN 'OurKehilla'::text
                    WHEN lower(COALESCE(s.utm_source, ''::text)) = 'whatsapp'::text THEN 'WhatsApp'::text
                    WHEN lower(COALESCE(s.referrer_host, ''::text)) ~~ '%google.%'::text THEN 'Google'::text
                    WHEN lower(COALESCE(s.referrer_host, ''::text)) ~~ '%bing.com'::text THEN 'Bing'::text
                    WHEN s.referrer_host = 'r.email1.shopfeed.com'::text THEN 'Shopfeed email redirect'::text
                    WHEN s.referrer_host = 'r.email1.kosherpress.com'::text THEN 'Kosherpress email redirect'::text
                    ELSE COALESCE(NULLIF(s.utm_source, ''::text), NULLIF(s.referrer_host, ''::text), NULLIF(s.source_group, ''::text), 'Direct / unknown'::text)
                END AS source,
                CASE
                    WHEN COALESCE(c.is_internal, false) OR c.traffic_class = 'internal'::text THEN 'internal'::text
                    WHEN (s.referrer_host = ANY (ARRAY['r.email1.shopfeed.com'::text, 'r.email1.kosherpress.com'::text])) OR c.traffic_class = 'likely_automated'::text THEN 'suspected_automation'::text
                    WHEN (COALESCE(a.publication_clicks, 0::bigint) + COALESCE(a.pdf_open_events, 0::bigint) + COALESCE(a.signup_events, 0::bigint)) > 0 THEN 'engagement_evidence'::text
                    ELSE 'unclassified'::text
                END AS quality,
            s.session_id,
            NULLIF(s.visitor_id, ''::text) AS browser_id,
            COALESCE(a.publication_clicks, 0::bigint) AS publication_clicks,
            COALESCE(a.pdf_open_events, 0::bigint) AS pdf_open_events,
            COALESCE(a.signup_events, 0::bigint) AS signup_events
           FROM first_start s
             LEFT JOIN public.analytics_sessions_classified c ON c.session_id = s.session_id AND NOT c.visitor_id IS DISTINCT FROM s.visitor_id
             LEFT JOIN session_activity a ON a.session_id = s.session_id
        )
 SELECT report_date_et,
    source,
    quality,
    count(*) AS sessions,
    count(DISTINCT browser_id) AS browser_ids,
    count(*) FILTER (WHERE publication_clicks > 0) AS publication_click_sessions,
    COALESCE(sum(publication_clicks), 0::numeric)::bigint AS publication_click_events,
    COALESCE(sum(pdf_open_events), 0::numeric)::bigint AS pdf_open_events,
    COALESCE(sum(signup_events), 0::numeric)::bigint AS signup_events
   FROM labeled
  WHERE quality <> 'internal'::text
  GROUP BY report_date_et, source, quality;

-- Contract guard: same 9 columns, and the new internal rule is in place.
DO $$
DECLARE cols text;
BEGIN
  SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' ORDER BY attnum) INTO cols
    FROM pg_attribute
   WHERE attrelid = 'reporting.traffic_quality_daily_v1'::regclass AND attnum > 0 AND NOT attisdropped;
  IF cols IS DISTINCT FROM 'report_date_et:date,source:text,quality:text,sessions:bigint,browser_ids:bigint,publication_click_sessions:bigint,publication_click_events:bigint,pdf_open_events:bigint,signup_events:bigint' THEN
    RAISE EXCEPTION 'traffic_quality_daily_v1 contract changed: %', cols;
  END IF;
END $$;
DO $$
BEGIN
  IF pg_get_viewdef('reporting.traffic_quality_daily_v1'::regclass, true) NOT LIKE '%c.traffic_class = ''internal''::text THEN ''internal''::text%' THEN
    RAISE EXCEPTION 'traffic_quality_daily_v1 internal rule missing';
  END IF;
END $$;

COMMIT;
