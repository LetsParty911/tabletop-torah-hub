-- P42 DRAFT (not applied): bring the SQL session classifier in line with the app (P36 #338).
-- Adds the two P36 rules the view lacks: cloudflare_robot_group (exact Windows Chrome 152 UA on a
-- Cloudflare network, no referrer, no human signal -> suspected_automation) and quick_click_no_signal
-- (non-Cloudflare cloud network, 2+ clicks in <=5 s on <=2 pages or 5 clicks in 10 s, with no human
-- signal, heartbeat or scroll -> uncertain). Reporting-only; no raw rows touched. Needs Daniel's yes.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$ BEGIN IF md5(pg_get_viewdef('public.analytics_sessions_classified'::regclass,true)) <> '10969fe687e974bc63746b64bfe9bc72' THEN RAISE EXCEPTION 'Live view changed; stop'; END IF; END $$;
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
            e.asn,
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
            COALESCE(bool_or(ev.asn = 132203), false) AS tencent_asn,
            COALESCE(bool_or(lower(btrim(COALESCE(ev.user_agent, ''::text))) = 'mozilla/5.0 (windows nt 10.0; win64; x64) applewebkit/537.36 (khtml, like gecko) chrome/152.0.0.0 safari/537.36'::text), false) AS chrome152_ua,
            count(DISTINCT NULLIF(ev.ip, '')) AS distinct_ips,
            COALESCE(bool_or(ev.event_name = 'download_served'), false) AS served_download,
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
        ), quick_clicks AS (
         SELECT c.sid,
            count(*) AS n,
            COALESCE(bool_or(c.span5 <= 10000), false) AS burst
           FROM ( SELECT ev.sid,
                    ev.ms - lag(ev.ms, 4) OVER (PARTITION BY ev.sid ORDER BY ev.ms, ev.event_id) AS span5
                   FROM ev
                  WHERE ev.event_name = ANY (ARRAY['publication_click'::text, 'download'::text])) c
          GROUP BY c.sid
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
            a.organization ~ 'cloudflare'::text AND a.chrome152_ua AND a.referrer = ''::text AND a.human_signals = 0 AS cloudflare_robot_group,
            a.organization ~ '(amazon\.com|amazon technologies|amazon data services|cisco opendns|cloudflare|fastly|latitude\.sh|microsoft corporation|microsoft azure|azure cloud|google cloud|digitalocean|hetzner online|ovh sas|ovh hosting|ovhcloud|leaseweb|oracle cloud|oracle public cloud|alibaba cloud|alicloud|tencent|huawei cloud|huawei clouds|alibaba|aliyun|baidu|ucloud|kingsoft cloud|vultr|choopa|linode|m247|datacamp|contabo|scaleway|hostinger|ionos)'::text AND NOT a.organization ~ '(cloudflare|fastly)'::text AND a.intent AND a.human_signals = 0 AND a.heartbeats = 0 AND a.scrolls = 0 AND (COALESCE(q.n, 0::bigint) >= 2 AND a.duration_ms <= 5000 AND a.paths <= 2 OR COALESCE(q.burst, false)) AS quick_click_no_signal,
            a.tencent_asn AND a.distinct_ips > 1 AND a.source = 'Direct' AND a.device = 'desktop' AND a.pageviews = 1 AND a.human_signals > 0 AND NOT a.intent AND NOT a.served_download AND a.heartbeats = 0 AND a.duration_ms <= 250 AS rotating_tencent,
            NOT a.intent AND a.human_signals = 0 AND a.source = 'Direct'::text AND a.device = 'desktop'::text AND (a.duration_ms <= 60000 AND a.heartbeats >= 10 OR a.duration_ms <= 2000 AND a.pageviews <= 1 AND COALESCE(o.n, 0::bigint) >= 8 OR a.first_ms >= '1789691400000'::bigint AND a.first_ms < '1789694100000'::bigint AND a.pageviews <= 1 AND a.impressions = 0 AND a.heartbeats <= 1) AS passive_automation
           FROM agg a
             LEFT JOIN max_clicks m ON m.sid = a.sid
             LEFT JOIN bursts b ON b.sid = a.sid
             LEFT JOIN onehit_buckets o ON o.bucket = (a.first_ms / 10000)
             LEFT JOIN quick_clicks q ON q.sid = a.sid
        ), labels AS (
         SELECT p.sid,
            p.intent,
                CASE
                    WHEN p.internal THEN 'internal_test'::text
                    WHEN p.owner_excluded THEN 'suspected_automation'::text
                    WHEN p.rotating_tencent THEN 'suspected_automation'::text
                    WHEN p.cloudflare_robot_group THEN 'suspected_automation'::text
                    WHEN p.scanner THEN
                    CASE
                        WHEN p.intent OR p.human_signals > 0 THEN 'uncertain'::text
                        ELSE 'suspected_automation'::text
                    END
                    WHEN p.open_pdf_burst OR p.rapid_passive_start OR p.rapid_publication_burst OR p.quick_click_no_signal THEN 'uncertain'::text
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
COMMIT;
