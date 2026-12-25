-- PDF activity, one row per kind of evidence. Read-only.
-- Use these names in any report built straight from analytics_events. In
-- particular, pdf_open is an automatic desktop preview, never an "open".
-- Raw counts for every non-internal event, bots included; the admin report
-- applies its likely-human filter and will show lower numbers.
-- Change the two timestamps to set the window.
with bounds as (
  select timestamptz '2026-12-25 00:00 America/New_York' as from_at,
         timestamptz '2026-12-25 08:32 America/New_York' as to_at
),
w as (
  select e.* from analytics_events e, bounds b
  where e.occurred_at >= b.from_at and e.occurred_at < b.to_at
    and not coalesce(e.is_internal, false)
),
-- Visits from the Claude desktop app's browser are test visits. New ones are
-- dropped at intake; this column shows any that were recorded before that.
test_sessions as (
  select distinct session_id from w where user_agent ~ 'Claude/[0-9]'
),
k as (
  select event_name,
         coalesce(metadata->>'action', '') as action,
         coalesce(metadata->>'action_id', id::text) as action_id,
         metadata->>'attempt_id' as attempt_id,
         metadata->>'http_status' as http_status,
         coalesce(session_id in (select session_id from test_sessions), false) as is_test
  from w
),
m(n, measure, is_test, key) as (
  select 1, 'Open PDF clicks (deliberate)', is_test, action_id from k
    where event_name = 'publication_click' and action = 'open_pdf'
  union all select 2, 'Open PDF redirects issued (not proof of delivery)', is_test, action_id from k
    where event_name = 'pdf_route_result' and http_status = '302'
  union all select 3, 'Automatic desktop preview loads (not opens)', is_test, action_id from k
    where event_name = 'pdf_open'
  union all select 4, 'Download PDF requests', is_test, action_id from k
    where event_name = 'download'
  union all select 5, 'Download redirects issued (not proof of a saved file)', is_test, action_id from k
    where event_name = 'download_served'
  union all select 6, 'Download requests with no redirect recorded', is_test, action_id from k d
    where event_name = 'download' and not exists (
      select 1 from k s where s.event_name = 'download_served' and s.action_id = d.action_id)
  union all select 7, 'Shabbos Table print copies ready', is_test, attempt_id from k
    where event_name = 'my_table_pdf' and action = 'ready'
  union all select 8, 'Shabbos Table print copies opened', is_test, attempt_id from k
    where event_name = 'my_table_pdf' and action = 'open'
  union all select 9, 'Shabbos Table Save PDF taps', is_test, attempt_id from k
    where event_name = 'my_table_pdf' and action = 'save'
),
names(n, measure) as (values
  (1, 'Open PDF clicks (deliberate)'),
  (2, 'Open PDF redirects issued (not proof of delivery)'),
  (3, 'Automatic desktop preview loads (not opens)'),
  (4, 'Download PDF requests'),
  (5, 'Download redirects issued (not proof of a saved file)'),
  (6, 'Download requests with no redirect recorded'),
  (7, 'Shabbos Table print copies ready'),
  (8, 'Shabbos Table print copies opened'),
  (9, 'Shabbos Table Save PDF taps')
)
(select names.measure,
       count(distinct m.key) as recorded,
       count(distinct m.key) filter (where m.is_test) as of_which_test_browser
from names left join m using (n)
group by names.n, names.measure
order by names.n)
union all
-- Saving or printing inside the phone's or browser's own PDF viewer, sharing
-- from it, and whether a file reached the device report nothing back.
select 'Device saves and native-viewer saves, prints or shares: cannot be measured', null, null;
