-- Read-only checks for the R5 candidate. Run only as:
--   BEGIN TRANSACTION READ ONLY; <one query>; ROLLBACK;
-- Never CREATE anything on production. Paste the candidate body (everything after
-- "VIEW public.analytics_sessions_classified AS" in 2026-12-30-r5-session-confidence.sql, up to
-- "btrim(s.session_id)", without the semicolon) where it says <CANDIDATE>.

-- 1. Live definition still the one the rollback restores.
SELECT md5(pg_get_viewdef('public.analytics_sessions_classified'::regclass, true)) = 'e94327eb81dfcb7f0087a39a55e40fa3' AS rollback_matches_live;

-- 2. Contract: same rows, same pairing, same types; transition matrix legacy -> candidate.
WITH cand AS (<CANDIDATE>), old AS (SELECT * FROM public.analytics_sessions_classified),
j AS (SELECT o.traffic_class oc, o.counts_as_qualified_visitor oq, c.traffic_class nc, c.counts_as_qualified_visitor nq,
             coalesce(o.session_id, c.session_id) session_id
        FROM old o FULL JOIN cand c ON c.session_id = o.session_id AND NOT c.visitor_id IS DISTINCT FROM o.visitor_id)
SELECT oc, oq, nc, nq, count(*) AS rows, count(DISTINCT session_id) AS sessions,
       count(*) FILTER (WHERE oc IS NULL OR nc IS NULL) AS unmatched
  FROM j GROUP BY 1, 2, 3, 4 ORDER BY rows DESC;

-- 3. Regressions (aggregates only, no identifiers): Beijing / Shanghai bursts leave the
--    count; ordinary Beijing, Shanghai and Miami readers and the Miami automated cluster keep their class.
WITH cand AS (<CANDIDATE>), old AS (SELECT * FROM public.analytics_sessions_classified)
SELECT lower(o.city) city, o.traffic_class old_class, c.traffic_class new_class,
       c.counts_as_qualified_visitor new_counts, count(*) n, max(o.interaction_actions) max_actions
  FROM old o JOIN cand c ON c.session_id = o.session_id AND NOT c.visitor_id IS DISTINCT FROM o.visitor_id
 WHERE lower(o.city) IN ('beijing', 'shanghai', 'miami')
 GROUP BY 1, 2, 3, 4 ORDER BY 1, n DESC;

-- 4. Uncertain is never human.
WITH cand AS (<CANDIDATE>)
SELECT count(*) AS unclassified_counted FROM cand WHERE traffic_class = 'unclassified' AND counts_as_qualified_visitor IS TRUE;

-- 5. Live quality view still the one the rollback restores.
SELECT md5(pg_get_viewdef('reporting.traffic_quality_daily_v1'::regclass, true)) = 'fe965c0874c9b3e6d5ed7543829eeba1' AS tq_rollback_matches_live;

-- 6. Quality report: sessions that move to 'internal' (leave the report) with the
--    candidate. Today the report hides only is_internal; the fix also hides
--    traffic_class 'internal' (builder QA networks, owner-confirmed QA sessions).
WITH cand AS (<CANDIDATE>),
fs AS (SELECT DISTINCT ON (e.session_id) e.session_id, e.visitor_id, e.occurred_at
         FROM public.analytics_events e WHERE e.event_name = 'session_start' AND e.session_id IS NOT NULL
        ORDER BY e.session_id, e.occurred_at, e.id)
SELECT (fs.occurred_at AT TIME ZONE 'America/New_York')::date >= DATE '2026-12-01' AS december,
       count(*) FILTER (WHERE coalesce(o.is_internal, false)) AS hidden_today,
       count(*) FILTER (WHERE coalesce(c.is_internal, false) OR c.traffic_class = 'internal') AS hidden_after_fix,
       count(*) FILTER (WHERE NOT coalesce(o.is_internal, false) AND (coalesce(c.is_internal, false) OR c.traffic_class = 'internal')) AS sessions_that_move
  FROM fs
  LEFT JOIN public.analytics_sessions_classified o ON o.session_id = fs.session_id AND NOT o.visitor_id IS DISTINCT FROM fs.visitor_id
  LEFT JOIN cand c ON c.session_id = fs.session_id AND NOT c.visitor_id IS DISTINCT FROM fs.visitor_id
 GROUP BY 1 ORDER BY 1;
