-- Read-only aggregate owner report. Sunday-to-now, America/New_York.
-- Change bounds to explicit timestamptz values for a historical period.
-- No visitor identifiers, IPs, search terms, or individual journeys in output.
with bounds as (
  select
    ((date_trunc('week', (current_timestamp at time zone 'America/New_York') + interval '1 day') - interval '1 day') at time zone 'America/New_York') as start_at,
    current_timestamp as end_at
),
qualified as (
  select s.session_id,s.visitor_id,s.city,s.region,s.country
  from public.analytics_sessions_classified s,bounds b
  where s.started_at>=b.start_at and s.started_at<b.end_at
    and s.counts_as_qualified_visitor is true and s.is_internal is not true
),
events as (
  select e.session_id,e.event_name,e.publication_id,e.path,e.metadata
  from public.analytics_events e join qualified q using(session_id),bounds b
  where e.occurred_at>=b.start_at and e.occurred_at<b.end_at
    and e.is_internal is not true
),
sessions as (
  select session_id,
    bool_or(event_name='page_view' and path='/') as homepage,
    bool_or(event_name='publication_click') as clicked,
    bool_or(event_name='pdf_open') as opened,
    bool_or(event_name='download') as download_requested,
    bool_or(event_name='download_served') as download_redirected,
    bool_or(event_name='share_click') as shared,
    bool_or(event_name='signup_attempt') as signup_attempt,
    bool_or(event_name='signup') as signup_event,
    bool_or(event_name='error') as error,
    coalesce(sum(case when event_name='heartbeat'
      and metadata->>'active_seconds' ~ '^[0-9]+(\.[0-9]+)?$'
      then least(20,(metadata->>'active_seconds')::numeric) else 0 end),0) as active_seconds
  from events group by session_id
),
pairs as (
  select session_id,publication_id,
    bool_or(event_name='publication_impression') as seen,
    bool_or(event_name='publication_click') as clicked
  from events where publication_id is not null
    and event_name in ('publication_impression','publication_click')
  group by session_id,publication_id
),
communities as (
  select city,region,country,count(*) as sessions,count(distinct visitor_id) as browser_ids
  from qualified where city is not null and region is not null and country is not null
  group by city,region,country having count(distinct visitor_id)>=10
),
publication_counts as (
  select publication_id,count(*) filter(where seen) as impressed_pairs,
    count(*) filter(where seen and clicked) as matched_click_pairs,
    count(*) filter(where clicked and not seen) as clicks_without_impression
  from pairs group by publication_id having count(*) filter(where seen)>=10
),
publication_ranking as (
  select p.title,c.impressed_pairs,c.matched_click_pairs,c.clicks_without_impression,
    round(100.0*c.matched_click_pairs/nullif(c.impressed_pairs,0),1) as matched_ctr_pct
  from publication_counts c join public.pdfs p on p.id::text=c.publication_id
  where p.published is true
  order by c.matched_click_pairs desc,c.impressed_pairs desc,p.title limit 20
)
select jsonb_build_object(
  'start_at',(select start_at from bounds),
  'end_at',(select end_at from bounds),
  'qualified_sessions',(select count(*) from qualified),
  'distinct_browser_ids',(select count(distinct visitor_id) from qualified),
  'homepage_sessions',count(*) filter(where homepage),
  'publication_click_sessions',count(*) filter(where clicked),
  'pdf_viewer_open_sessions',count(*) filter(where opened),
  'download_request_sessions',count(*) filter(where download_requested),
  'download_redirect_sessions',count(*) filter(where download_redirected),
  'share_click_sessions',count(*) filter(where shared),
  'signup_attempt_sessions',count(*) filter(where signup_attempt),
  'signup_event_sessions',count(*) filter(where signup_event),
  'error_sessions',count(*) filter(where error),
  'heartbeat_sessions',count(*) filter(where active_seconds>0),
  'median_sampled_active_seconds',round((percentile_cont(0.5) within group(order by active_seconds) filter(where active_seconds>0))::numeric,1),
  'impressed_pairs',(select count(*) from pairs where seen),
  'matched_clicked_pairs',(select count(*) from pairs where seen and clicked),
  'click_pairs_without_impression',(select count(*) from pairs where clicked and not seen),
  'matched_ctr_pct',(select case when count(*) filter(where seen)>=10 then round(100.0*count(*) filter(where seen and clicked)/nullif(count(*) filter(where seen),0),1) end from pairs),
  'zero_result_searches',(select count(*) from events where event_name='search' and metadata->>'result_count'='0'),
  'community_breakdown',coalesce((select jsonb_agg(to_jsonb(c) order by c.sessions desc,c.city) from communities c),'[]'::jsonb),
  'publication_ranking',coalesce((select jsonb_agg(to_jsonb(p) order by p.matched_click_pairs desc,p.impressed_pairs desc,p.title) from publication_ranking p),'[]'::jsonb)
) as report from sessions;
