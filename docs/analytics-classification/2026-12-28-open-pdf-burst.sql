-- =============================================================================
-- 2026-12-28 (issue #317): an Open PDF click burst is not a qualified visitor
-- Target: EXTERNAL analytics database, view public.analytics_sessions_classified
--
-- STATUS: REVIEW ONLY, NOT EXECUTED. Committing or deploying this file changes
-- nothing. Run it only with the owner's explicit authorization.
--
-- Rule: at least 10 distinct validated Open PDF action IDs within any rolling
-- 1 second (both ends included) for one session + visitor, AND zero
-- human_signal events, AND active_span_seconds <= 3 (the view's own column,
-- rounded to the nearest second). Such a visit reports
-- 'unclassified' / counts_as_qualified_visitor = false.
--
-- Order: internal, then the Des Moines exclusion, then this rule, then every
-- existing branch unchanged. No country, region or city test is added.
-- Same 19 columns, so CREATE OR REPLACE keeps the owner and grants. No event
-- row is changed. Because it is a view, past visits are re-read under the rule.
--
-- NOT NEEDED FOR THE APP: every app report now applies the policy in code
-- (visitor-classification-policy.md in this folder). The newcomer card reads
-- only first-visit fields from the database, and the WhatsApp link report no
-- longer reads this view. This file only matters for direct database queries
-- and public.traffic_quality_daily_v1, and it does not bring this view fully in
-- line with the code policy.
--
-- Limits: clicks recorded before action IDs existed (late November 2026) cannot
-- be counted.
--
-- Baseline: the live definition read on 2026-12-28
-- (md5 of pg_get_viewdef(oid, true) = e94327eb81dfcb7f0087a39a55e40fa3).
-- The guard below stops if the live view has changed since then.
-- Undo: run 2026-12-28-open-pdf-burst.rollback.sql.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guard$
DECLARE def text := pg_get_viewdef('public.analytics_sessions_classified'::regclass, true);
BEGIN
  IF md5(def) <> 'e94327eb81dfcb7f0087a39a55e40fa3' AND position('open_pdf_burst' in def) = 0 THEN
    RAISE EXCEPTION 'analytics_sessions_classified changed since this file was written; rebuild it from the live definition';
  END IF;
END
$guard$;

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
            is_cloud_infrastructure_org(s.as_organization) AND lower(COALESCE(s.as_organization, ''::text)) ~ '(fastly|cloudflare)'::text AND s.device_type = 'mobile'::text AND s.human_signals > 0 AND s.active_span_seconds >= 30 AND s.page_views >= 2 AND s.distinct_page_paths >= 2 AND s.scroll_signals > 0 AND s.heartbeat_signals > 0 AS corroborated_mobile_relay_activity,
            -- Open PDF burst: 10 or more different Open PDF action IDs inside any
            -- one second, in a visit with no human signal that lasted 3 s or less.
            -- The first three tests are cheap and each is required by the last, so
            -- the lookup runs only for the rare visit that could match.
            s.human_signals = 0 AND s.active_span_seconds <= 3 AND s.interaction_actions >= 10 AND (EXISTS (
              SELECT 1
                FROM (
                  SELECT count(*) OVER (ORDER BY a.first_at RANGE BETWEEN CURRENT ROW AND '00:00:01'::interval FOLLOWING) AS opens_in_one_second
                    FROM (
                      SELECT min(o.occurred_at) AS first_at
                        FROM analytics_events o
                       WHERE o.session_id = s.session_id
                         AND o.visitor_id IS NOT DISTINCT FROM s.visitor_id
                         AND o.event_name = 'publication_click'::text
                         AND (o.metadata ->> 'action'::text) = 'open_pdf'::text
                         AND (o.metadata ->> 'action_id'::text) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text
                       GROUP BY lower(o.metadata ->> 'action_id'::text)
                    ) a
                ) r
               WHERE r.opens_in_one_second >= 10
            )) AS open_pdf_burst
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
            WHEN open_pdf_burst THEN 'unclassified'::text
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
            WHEN open_pdf_burst THEN false
            WHEN interaction_actions > 0 THEN true
            WHEN corroborated_mobile_relay_activity THEN true
            WHEN is_cloud_infrastructure_org(as_organization) THEN false
            WHEN human_signals > 0 THEN true
            WHEN distinct_page_paths >= 3 AND active_span_seconds >= 30 THEN true
            WHEN distinct_page_paths >= 2 AND impressions > 0 AND active_span_seconds >= 10 THEN true
            ELSE NULL::boolean
        END AS counts_as_qualified_visitor
   FROM evidence;

-- Re-assert service_role-only access (no change if already so).
REVOKE ALL ON public.analytics_sessions_classified FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.analytics_sessions_classified TO service_role;

COMMIT;
