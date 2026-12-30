-- Owner-approved reporting-only correction. Preserves existing view columns, permissions and raw rows.
DO $guard$
BEGIN
 IF md5(pg_get_viewdef('public.analytics_sessions_classified'::regclass,true)) <> 'e94327eb81dfcb7f0087a39a55e40fa3' THEN RAISE EXCEPTION 'Classifier changed; stop and rebase'; END IF;
END $guard$;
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
            (s.session_starts > 0 AND s.source_group = 'Direct' AND s.device_type = 'desktop' AND s.page_views = 1 AND s.human_signals > 0 AND s.interaction_actions = 0 AND s.heartbeat_signals = 0 AND s.ended_at - s.started_at <= interval '100 milliseconds') AS rapid_passive_start,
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
