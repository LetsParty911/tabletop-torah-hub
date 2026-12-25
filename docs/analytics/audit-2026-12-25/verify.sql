-- Read-only verification for the 2026-12-25 analytics audit.
-- Run in the Supabase SQL editor of the analytics project, one block at a time.
-- Nothing here writes. These are raw event counts: they include automated and
-- internal visits, which the admin reports set aside.
-- Window: New York midnight, Dec 18 2026, to now.

-- 1. Were the "153 explicit PDF opens" explicit, or automatic viewer loads?
select event_name, coalesce(metadata->>'action', '(none)') as action, count(*) as events,
       count(distinct visitor_id) as browsers
from analytics_events
where occurred_at >= timestamptz '2026-12-18 00:00 America/New_York'
  and (event_name = 'pdf_open'
       or (event_name = 'publication_click' and metadata->>'action' = 'open_pdf'))
group by 1, 2 order by 1, 2;

-- 2. My Favorites is stored as filter_change with filter = favorites.
select case
         when metadata->>'action' is not null then metadata->>'action'
         when metadata->>'value' = 'true' then 'open_view'
         else 'close_view'
       end as step,
       count(*) as events, count(distinct visitor_id) as browsers
from analytics_events
where occurred_at >= timestamptz '2026-12-18 00:00 America/New_York'
  and event_name = 'filter_change' and metadata->>'filter' = 'favorites'
group by 1 order by 1;

-- 3a. The two page-not-found records.
select occurred_at at time zone 'America/New_York' as ny_time, path, visitor_id, session_id,
       device_type, country, referrer_host, referrer_url, user_agent, as_organization, metadata
from analytics_events
where path like '%dfe9d4e2-958c-4814-866e-d07b94c07a09%'
order by occurred_at;

-- 3b. Is that identifier one we already know under another name?
select 'publication_id' as seen_as, count(*) from analytics_events where publication_id::text = 'dfe9d4e2-958c-4814-866e-d07b94c07a09'
union all select 'event_id', count(*) from analytics_events where event_id::text = 'dfe9d4e2-958c-4814-866e-d07b94c07a09'
union all select 'session_id', count(*) from analytics_events where session_id::text = 'dfe9d4e2-958c-4814-866e-d07b94c07a09'
union all select 'visitor_id', count(*) from analytics_events where visitor_id::text = 'dfe9d4e2-958c-4814-866e-d07b94c07a09'
union all select 'action_id', count(*) from analytics_events where metadata->>'action_id' = 'dfe9d4e2-958c-4814-866e-d07b94c07a09'
union all select 'pdfs.id', count(*) from pdfs where id::text = 'dfe9d4e2-958c-4814-866e-d07b94c07a09';

-- 3c. Everything that same visit did.
select occurred_at at time zone 'America/New_York' as ny_time, event_name, path, publication_title, metadata
from analytics_events
where session_id in (select session_id from analytics_events where path like '%dfe9d4e2-958c-4814-866e-d07b94c07a09%')
order by occurred_at;

-- 4. Shabbos Table print copies, once per attempt and step.
select metadata->>'action' as step, count(*) as raw_events,
       count(distinct metadata->>'attempt_id') as attempts,
       count(distinct visitor_id) as browsers
from analytics_events
where occurred_at >= timestamptz '2026-12-18 00:00 America/New_York' and event_name = 'my_table_pdf'
group by 1 order by 1;

-- 5. PDF requests matched to server responses by action_id.
with clicks as (
  select distinct metadata->>'action_id' as action_id,
         case when event_name = 'download' then 'download' else 'open_pdf' end as kind
  from analytics_events
  where occurred_at >= timestamptz '2026-12-18 00:00 America/New_York'
    and (event_name = 'download' or (event_name = 'publication_click' and metadata->>'action' = 'open_pdf'))
    and metadata->>'action_id' is not null
), results as (
  select metadata->>'action_id' as action_id,
         bool_or(event_name = 'download_served' or metadata->>'http_status' = '302') as redirected,
         bool_or((metadata->>'http_status')::int >= 400) as failed
  from analytics_events
  where occurred_at >= timestamptz '2026-12-18 00:00 America/New_York'
    and event_name in ('pdf_route_result', 'download_served')
  group by 1
)
select c.kind, count(*) as requests,
       count(*) filter (where r.redirected) as redirect_issued,
       count(*) filter (where r.failed and not coalesce(r.redirected, false)) as failed,
       count(*) filter (where r.action_id is null) as no_response_on_record
from clicks c left join results r using (action_id)
group by 1 order by 1;

-- 6. Events that came from preview or local copies of the site (the branch
-- stops new ones; history is left untouched).
select referrer_host, count(*) as events, min(occurred_at), max(occurred_at)
from analytics_events
where occurred_at >= timestamptz '2026-12-18 00:00 America/New_York'
  and (referrer_host ilike '%.vercel.app' or referrer_host ilike 'localhost%'
       or referrer_host ilike '%preview--%' or referrer_host ilike '%.lovableproject.com')
group by 1 order by 2 desc;

-- 7. Daily tracking check: last completed New York day against the same
-- weekday in the four weeks before. Raw counts.
with days as (
  select (date_trunc('day', now() at time zone 'America/New_York') - interval '1 day' - (n * interval '7 days'))::date as day, n
  from generate_series(0, 4) n
), counts as (
  select d.n, e.event_name, count(*) as events
  from days d join analytics_events e
    on e.occurred_at >= (d.day::timestamp at time zone 'America/New_York')
   and e.occurred_at <  ((d.day + 1)::timestamp at time zone 'America/New_York')
  group by 1, 2
)
select event_name,
       coalesce(max(events) filter (where n = 0), 0) as yesterday,
       percentile_cont(0.5) within group (order by events) filter (where n > 0) as usual_same_weekday
from counts group by 1 order by 1;
