-- Read-only reconciliation. Run in the SQL editor of the ANALYTICS project
-- (the one holding public.analytics_events). One SELECT, changes nothing.
-- Window: 00:00 to 22:56 America/New_York on Dec 17 and Dec 24, 2026.
-- Raw rows except marked-internal ones: NOT the dashboard's human filter, so
-- totals can be higher than the dashboard's.
with w(day, lo, hi) as (values
  ('2026-12-17', timestamptz '2026-12-17 00:00-05', timestamptz '2026-12-17 22:56-05'),
  ('2026-12-24', timestamptz '2026-12-24 00:00-05', timestamptz '2026-12-24 22:56-05')
),
e as (
  -- 10 minutes either side so a pair split by the window edge still matches.
  select w.day, a.occurred_at >= w.lo and a.occurred_at < w.hi as in_window,
         a.event_name, a.occurred_at, a.session_id, a.visitor_id, a.publication_id,
         a.device_type, a.user_agent,
         nullif(a.metadata->>'action_id','') as action_id,
         a.metadata->>'action' as action,
         a.metadata->>'http_status' as status
  from w join public.analytics_events a
    on a.occurred_at >= w.lo - interval '10 minutes' and a.occurred_at < w.hi + interval '10 minutes'
  where coalesce((to_jsonb(a)->>'is_internal')::boolean, false) = false
    and a.event_name in ('publication_click','pdf_route_result','pdf_open','download','download_served','download_route_failed')
),
req as (select * from e where event_name='publication_click' and action='open_pdf'),
res as (select * from e where event_name='pdf_route_result'),
dl  as (select * from e where event_name='download'),
srv as (select * from e where event_name='download_served'),
bad as (select * from e where event_name='download_route_failed'),
m(day, metric, value) as (
  select day, '01 open requests (events)', count(*)::text from req where in_window group by day
  union all select day, '02 open requests (distinct action ids)', count(distinct action_id)::text from req where in_window group by day
  union all select day, '03 open requests without action id', count(*) filter (where action_id is null)::text from req where in_window group by day
  union all select day, '04 route results (events)', count(*)::text from res where in_window group by day
  union all select day, '05 route results (distinct action ids)', count(distinct action_id)::text from res where in_window group by day
  union all select r.day, '06 requests matched to a result (action + publication)', count(*)::text from req r
    where r.in_window and exists (select 1 from res x where x.day=r.day and x.action_id=r.action_id and x.publication_id=r.publication_id) group by r.day
  union all select r.day, '07 matched, same session and visitor', count(*)::text from req r
    where r.in_window and exists (select 1 from res x where x.day=r.day and x.action_id=r.action_id and x.publication_id=r.publication_id
      and x.session_id=r.session_id and x.visitor_id=r.visitor_id) group by r.day
  union all select r.day, '08 matched with redirect 302', count(*)::text from req r
    where r.in_window and exists (select 1 from res x where x.day=r.day and x.action_id=r.action_id and x.publication_id=r.publication_id and x.status='302') group by r.day
  union all select day, '09 failed routes (404/500)', count(*)::text from res where in_window and status is distinct from '302' group by day
  union all select r.day, '10 requests with NO result (outcome unknown)', count(*)::text from req r
    where r.in_window and not exists (select 1 from res x where x.day=r.day and x.action_id=r.action_id and x.publication_id=r.publication_id) group by r.day
  union all select x.day, '11 results with NO request', count(*)::text from res x
    where x.in_window and not exists (select 1 from req r where r.day=x.day and r.action_id=x.action_id and r.publication_id=x.publication_id) group by x.day
  union all select day, '12 automatic viewer loads', count(*)::text from e where in_window and event_name='pdf_open' group by day
  union all select day, '13 viewer loads on phones', count(*)::text from e where in_window and event_name='pdf_open' and device_type='mobile' group by day
  union all select day, '14 download clicks', count(*)::text from dl where in_window group by day
  union all select day, '15 download redirects', count(*)::text from srv where in_window group by day
  union all select d.day, '16 download clicks matched to redirect', count(*)::text from dl d
    where d.in_window and exists (select 1 from srv s where s.day=d.day and s.action_id=d.action_id) group by d.day
  union all select day, '17 failed download routes', count(*)::text from bad where in_window group by day
  union all select day, '18 duplicate (event, action id) rows', sum(n-1)::text from (
      select day, event_name, action_id, count(*) n from e where in_window and action_id is not null group by 1,2,3) z group by day
  union all
  -- One line per download click with no redirect row, with the clues to why.
  select d.day, '19 UNMATCHED download click',
    concat_ws(' | ',
      'time ' || to_char(d.occurred_at at time zone 'America/New_York','HH24:MI:SS'),
      'action ' || coalesce(d.action_id,'none'),
      'publication ' || coalesce(d.publication_id,'none'),
      'device ' || coalesce(d.device_type,'?'),
      'in-app ' || case when d.user_agent ~* '(FBAN|FBAV|Instagram|WhatsApp|; wv\))' then 'yes' else 'not indicated' end,
      'failure row ' || case when exists (select 1 from bad b where b.day=d.day and b.action_id=d.action_id) then 'yes' else 'no' end,
      'nearest other download click in session (s) ' || coalesce((select round(min(abs(extract(epoch from o.occurred_at-d.occurred_at))))::text
          from dl o where o.day=d.day and o.session_id=d.session_id and o.action_id is distinct from d.action_id),'none'),
      'other redirect rows in session ' || (select count(*) from srv s where s.day=d.day and s.session_id=d.session_id),
      'open requests redirected in session ' || (select count(*) from res x where x.day=d.day and x.session_id=d.session_id and x.status='302'))
  from dl d where d.in_window and not exists (select 1 from srv s where s.day=d.day and s.action_id=d.action_id)
)
select day, metric, value from m order by day, metric;
