-- Read-only checks for the R5 candidate. Run only as:
--   BEGIN TRANSACTION READ ONLY; <one query>; ROLLBACK;
-- Never CREATE anything on production. Paste the candidate body (everything after
-- "AS" in 2026-12-30-r5-session-confidence.sql, without the final semicolon) where it says <CANDIDATE>.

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
