-- Read-only check to run after 2026-12-28-newcomer-card-data.sql: the function
-- must list exactly the newcomers the view lists for the same weeks. Expect 0
-- in both "only_in" columns. It reads the view once, which takes a few seconds.
WITH since AS (SELECT now() - interval '25 days' AS at),
from_function AS MATERIALIZED (
  SELECT i->>'visitor_id' AS visitor_id, (i->>'first_seen_at')::timestamptz AS first_seen_at,
         (i->>'week_start_at')::timestamptz AS week_start_at, (i->>'week_end_at')::timestamptz AS week_end_at,
         i->>'first_source_group' AS first_source_group, i->>'first_utm_source' AS first_utm_source,
         i->>'first_device' AS first_device, i->>'first_city' AS first_city, i->>'first_region' AS first_region
  FROM since, jsonb_array_elements(public.tftt_newcomer_card_v1(since.at)->'identities') AS i
),
from_view AS MATERIALIZED (
  SELECT v.visitor_id, v.first_seen_at, v.week_start_at, v.week_end_at, v.first_source_group,
         v.first_utm_source, v.first_device, v.first_city, v.first_region
  FROM public.analytics_newcomer_cohorts_v1 v, since
  WHERE v.first_seen_at >= since.at
    AND v.week_start_at >= (SELECT min(week_start_at) FROM from_function)
)
SELECT (SELECT count(*) FROM from_function) AS listed,
       (SELECT count(*) FROM (SELECT * FROM from_function EXCEPT SELECT * FROM from_view) a) AS only_in_function,
       (SELECT count(*) FROM (SELECT * FROM from_view EXCEPT SELECT * FROM from_function) b) AS only_in_view;
