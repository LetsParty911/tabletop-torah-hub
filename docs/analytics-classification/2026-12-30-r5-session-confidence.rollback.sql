-- Undo for 2026-12-30-r5-session-confidence.sql: restores the exact live view
-- definition read on 2026-12-31 (md5 of pg_get_viewdef(...,true) = 3179574dc55e6a045c475db7f33f14ea, the 2026-12-30
-- rapid-passive-start version now live;
-- 19 columns, reloptions null). Owner authorization required. Grants are left as they are
-- (CREATE OR REPLACE keeps them); dependent views keep working because the columns match.
-- Also restores reporting.traffic_quality_daily_v1 (md5 fe965c0874c9b3e6d5ed7543829eeba1).
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Quality report: restore the exact live definition read on 2026-12-30
-- (md5 of pg_get_viewdef(...,true) = fe965c0874c9b3e6d5ed7543829eeba1, security_invoker kept).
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
                    WHEN COALESCE(c.is_internal, false) THEN 'internal'::text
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

DO $$
BEGIN
  IF md5(pg_get_viewdef('reporting.traffic_quality_daily_v1'::regclass, true)) <> 'fe965c0874c9b3e6d5ed7543829eeba1' THEN
    RAISE EXCEPTION 'rollback did not restore the 2026-12-30 quality view';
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
            count(DISTINCT NULLIF(btrim(e.path), ''::text)) FILTER (WHERE e.event_name = 'page_view'::text) AS distinct_page_paths,
            count(*) FILTER (WHERE e.event_name = 'publication_impression'::text) AS impressions,
            count(*) FILTER (WHERE e.event_name = 'human_signal'::text) AS human_signals,
            count(*) FILTER (WHERE e.event_name = 'session_start'::text) AS session_starts,
            count(*) FILTER (WHERE e.event_name = 'scroll_depth'::text) AS scroll_signals,
            count(*) FILTER (WHERE e.event_name = 'heartbeat'::text) AS heartbeat_signals,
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
        ), evidence AS (
         SELECT s.session_id,
            s.visitor_id,
            s.started_at,
            s.ended_at,
            s.active_span_seconds,
            s.page_views,
            s.distinct_page_paths,
            s.impressions,
            s.human_signals,
            s.session_starts > 0 AND s.source_group = 'Direct'::text AND s.device_type = 'desktop'::text AND s.page_views = 1 AND s.human_signals > 0 AND s.interaction_actions = 0 AND s.heartbeat_signals = 0 AND (s.ended_at - s.started_at) <= '00:00:00.1'::interval AS rapid_passive_start,
            s.scroll_signals,
            s.heartbeat_signals,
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
            is_cloud_infrastructure_org(s.as_organization) AND lower(COALESCE(s.as_organization, ''::text)) ~ '(fastly|cloudflare)'::text AND s.device_type = 'mobile'::text AND s.human_signals > 0 AND s.active_span_seconds >= 30 AND s.page_views >= 2 AND s.distinct_page_paths >= 2 AND s.scroll_signals > 0 AND s.heartbeat_signals > 0 AS corroborated_mobile_relay_activity
           FROM s
        )
 SELECT session_id,
    visitor_id,
    started_at,
    ended_at,
    active_span_seconds,
    page_views,
    human_signals,
    download_actions,
    interaction_actions,
    is_internal,
    as_organization,
    device_type,
    city,
    region,
    country,
    source_group,
    is_new_visitor,
        CASE
            WHEN is_internal THEN 'internal'::text
            WHEN lower(COALESCE(city, ''::text)) = 'des moines'::text AND lower(COALESCE(region, ''::text)) = 'iowa'::text AND upper(COALESCE(country, ''::text)) = 'US'::text AND as_organization = 'Microsoft Corporation'::text THEN 'likely_automated'::text
            WHEN rapid_passive_start THEN 'unclassified'::text
            WHEN interaction_actions > 0 THEN 'qualified_human'::text
            WHEN is_cloud_infrastructure_org(as_organization) AND page_views <= 1 AND human_signals = 0 AND impressions = 0 AND active_span_seconds < 30 THEN 'likely_automated'::text
            WHEN corroborated_mobile_relay_activity THEN 'likely_human'::text
            WHEN is_cloud_infrastructure_org(as_organization) THEN 'unclassified'::text
            WHEN human_signals > 0 THEN 'likely_human'::text
            WHEN distinct_page_paths >= 3 AND active_span_seconds >= 30 THEN 'likely_human'::text
            WHEN distinct_page_paths >= 2 AND impressions > 0 AND active_span_seconds >= 10 THEN 'likely_human'::text
            ELSE 'unclassified'::text
        END AS traffic_class,
        CASE
            WHEN is_internal THEN false
            WHEN lower(COALESCE(city, ''::text)) = 'des moines'::text AND lower(COALESCE(region, ''::text)) = 'iowa'::text AND upper(COALESCE(country, ''::text)) = 'US'::text AND as_organization = 'Microsoft Corporation'::text THEN false
            WHEN rapid_passive_start THEN false
            WHEN interaction_actions > 0 THEN true
            WHEN corroborated_mobile_relay_activity THEN true
            WHEN is_cloud_infrastructure_org(as_organization) THEN false
            WHEN human_signals > 0 THEN true
            WHEN distinct_page_paths >= 3 AND active_span_seconds >= 30 THEN true
            WHEN distinct_page_paths >= 2 AND impressions > 0 AND active_span_seconds >= 10 THEN true
            ELSE NULL::boolean
        END AS counts_as_qualified_visitor
   FROM evidence;

DO $$
BEGIN
  IF md5(pg_get_viewdef('public.analytics_sessions_classified'::regclass, true)) <> '3179574dc55e6a045c475db7f33f14ea' THEN
    RAISE EXCEPTION 'rollback did not restore the 2026-12-31 definition';
  END IF;
END $$;

COMMIT;
