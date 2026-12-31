-- Read-only. Visitors (browser IDs, not people) whose visit arrived through /aisleone, and who came back.
with first_touch as (
  select visitor_id, min(occurred_at) as first_at from public.analytics_events
  where utm_source = 'aisleone' group by 1),
counted as (
  select visitor_id, session_id, started_at from public.analytics_sessions_classified
  where counts_as_qualified_visitor)
select count(distinct f.visitor_id) as referral_browsers,
       count(distinct f.visitor_id) filter (where exists (
         select 1 from counted c where c.visitor_id = f.visitor_id
           and (c.started_at at time zone 'America/New_York')::date > (f.first_at at time zone 'America/New_York')::date)) as returned_on_a_later_day
from first_touch f where exists (select 1 from counted c where c.visitor_id = f.visitor_id);
