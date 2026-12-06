-- Extended aggregate engagement, completed Sunday-Saturday ET window.
-- Read-only; no raw IDs, search strings, URLs, IPs, or geographic cross-tabs in output.
-- The same session and publication must be observed in order. Equal timestamps
-- are permitted at stage boundaries because events can be batched.
-- Embedded viewer opens and external PDF redirects are different signals.
with bounds as (
  select ((date_trunc('week',current_timestamp at time zone 'America/New_York' + interval '1 day') - interval '8 days') at time zone 'America/New_York') a,
         ((date_trunc('week',current_timestamp at time zone 'America/New_York' + interval '1 day') - interval '1 day') at time zone 'America/New_York') b
),
q as (
  select s.session_id,s.device_type
  from public.analytics_sessions_classified s,bounds
  where s.started_at>=a and s.started_at<b
    and s.counts_as_qualified_visitor is true and s.is_internal is not true
),
e as (
  select a.session_id,a.occurred_at,a.event_name,a.path,a.publication_id,a.metadata
  from public.analytics_events a join q using(session_id),bounds
  where a.occurred_at>=bounds.a and a.occurred_at<bounds.b and a.is_internal is not true
),
home as (
  select session_id,min(occurred_at) as home_at from e
  where event_name='page_view' and path='/' group by 1
),
clicks as (
  select e.session_id,e.publication_id,min(e.occurred_at) as click_at
  from e join home h using(session_id)
  where e.event_name='publication_click' and e.publication_id is not null
    and e.occurred_at>=h.home_at group by 1,2
),
access as (
  select c.session_id,c.publication_id,min(e.occurred_at) as access_at,
    bool_or(e.event_name='pdf_open') as embedded_open,
    bool_or(e.event_name='pdf_route_result') as redirected
  from clicks c join e using(session_id,publication_id)
  where e.occurred_at>=c.click_at
    and (e.event_name='pdf_open' or (e.event_name='pdf_route_result' and e.metadata->>'outcome'='redirect_issued'))
  group by 1,2
),
download_after as (
  select distinct a.session_id
  from access a join e using(session_id,publication_id)
  where e.occurred_at>=a.access_at and e.event_name='download'
),
viewer_before_home as (
  select distinct e.session_id from e left join home h using(session_id)
  where e.event_name='pdf_open' and (h.home_at is null or e.occurred_at<h.home_at)
),
session_metrics as (
  select session_id,
    bool_or(event_name='pdf_open') as viewer_open,
    bool_or(event_name='pdf_route_result' and metadata->>'outcome'='redirect_issued') as redirect,
    bool_or(event_name='error') as error,
    bool_or(event_name='share_click') as share,
    bool_or(event_name='print_click') as print,
    bool_or(event_name='signup' and metadata->>'already_subscribed'='false') as signup_not_already_subscribed,
    bool_or(event_name='search') as searched,
    bool_or(event_name='search' and metadata->>'result_count'='0') as zero_search
  from e group by 1
),
home_scroll as (
  select session_id,max((metadata->>'percent')::integer) as depth
  from e where event_name='scroll_depth' and path='/' and metadata->>'percent' in ('25','50','75','100')
  group by 1
),
-- Only known safe categorical values; omit unexpected values and small cells.
sections as (
  select metadata->>'section_id' as section,count(distinct session_id) sessions
  from e where event_name='section_impression' and metadata->>'section_id' in ('weekly_collection','originals')
  group by 1 having count(distinct session_id)>=10
),
filters as (
  select metadata->>'filter' as filter,count(distinct session_id) sessions
  from e where event_name='filter_change' and metadata->>'filter' in ('audience','content_type','publication','length')
  group by 1 having count(distinct session_id)>=10
),
device_counts as (
  select case when q.device_type in ('mobile','desktop','tablet') then q.device_type else 'other' end as device,
    count(*) sessions, count(*) filter(where m.viewer_open) as viewer_open_sessions
  from q left join session_metrics m using(session_id)
  group by 1 having count(*)>=10
),
route_counts as (
  select count(*) as events,
    count(*) filter(where metadata->>'outcome'='redirect_issued') as redirects,
    count(*) filter(where metadata->>'http_status' ~ '^[45][0-9][0-9]$') as http_errors
  from e where event_name='pdf_route_result'
)
select jsonb_build_object(
  'start_at',(select a from bounds),'end_at',(select b from bounds),
  'qualified_sessions',(select count(*) from q),
  'ordered_homepage_funnel',jsonb_build_object(
    'homepage_sessions',(select count(*) from home),
    'clicked_after_homepage_sessions',(select count(distinct session_id) from clicks),
    'same_publication_viewer_or_redirect_after_click_sessions',(select count(distinct session_id) from access),
    'same_publication_download_after_access_sessions',(select count(*) from download_after)),
  'viewer_open_before_or_without_homepage_sessions',(select count(*) from viewer_before_home),
  'pdf_route_results',(select to_jsonb(route_counts) from route_counts),
  'homepage_scroll',jsonb_build_object(
    'measured_sessions',(select count(*) from home_scroll),
    'reached_25',(select count(*) from home_scroll where depth>=25),
    'reached_50',(select count(*) from home_scroll where depth>=50),
    'reached_75',(select count(*) from home_scroll where depth>=75),
    'reached_100',(select count(*) from home_scroll where depth>=100)),
  'share_click_sessions',count(*) filter(where share),
  'print_click_sessions',count(*) filter(where print),
  'signup_not_already_subscribed_sessions',count(*) filter(where signup_not_already_subscribed),
  'search_sessions',count(*) filter(where searched),
  'zero_result_search_sessions',count(*) filter(where zero_search),
  'error_sessions',count(*) filter(where error),
  'sections',coalesce((select jsonb_agg(to_jsonb(s) order by s.sessions desc,s.section) from sections s),'[]'::jsonb),
  'filters',coalesce((select jsonb_agg(to_jsonb(f) order by f.sessions desc,f.filter) from filters f),'[]'::jsonb),
  'devices',coalesce((select jsonb_agg(to_jsonb(d) order by d.sessions desc,d.device) from device_counts d),'[]'::jsonb)
) as report from session_metrics;
