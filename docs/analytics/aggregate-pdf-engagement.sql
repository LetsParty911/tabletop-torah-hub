-- Completed Sunday-Saturday week in America/New_York.
-- Read-only aggregate diagnostic; no new data collection.
-- Override bounds for historical tests. Counts are qualified sessions starting
-- in this interval, not unique people or proof of a completed PDF transfer.
with bounds as (
  select
    ((date_trunc('week',current_timestamp at time zone 'America/New_York' + interval '1 day') - interval '8 days') at time zone 'America/New_York') a,
    ((date_trunc('week',current_timestamp at time zone 'America/New_York' + interval '1 day') - interval '1 day') at time zone 'America/New_York') b
),
q as (
  select session_id,
    case when device_type in ('mobile','desktop','tablet') then device_type else 'other' end device
  from public.analytics_sessions_classified,bounds
  where started_at>=a and started_at<b and counts_as_qualified_visitor is true and is_internal is not true
),
e as (
  select a.session_id,a.event_name,a.occurred_at,a.path,a.publication_id,a.metadata
  from public.analytics_events a join q using(session_id),bounds
  where a.occurred_at>=bounds.a and a.occurred_at<bounds.b and a.is_internal is not true
),
session_signals as (
  select session_id,
    bool_or(event_name='publication_click' and metadata->>'action'='open_pdf') as open_click,
    bool_or(event_name='pdf_open') as viewer,
    bool_or(event_name='pdf_route_result' and metadata->>'outcome'='redirect_issued') as redirect,
    bool_or(event_name='pdf_route_result' and metadata->>'http_status' ~ '^[45][0-9][0-9]$') as route_error,
    bool_or(event_name='download') as download,
    bool_or(event_name='download_served') as served,
    bool_or(event_name='print_click') as print,
    bool_or(event_name='pdf_preview_focus') as focus
  from e group by 1
),
-- Count only known PDF route paths. The signal measures visible/focused
-- publication detail page time, not PDF reading, page turns or completion.
detail_samples as (
  select session_id,
    sum(least(20,(metadata->>'active_seconds')::numeric)) active_seconds
  from e
  where event_name='heartbeat'
    and path ~ '^/view/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/?$'
    and metadata->>'active_seconds' ~ '^[0-9]{1,5}(\.[0-9]{1,5})?$'
  group by 1
  having sum(least(20,(metadata->>'active_seconds')::numeric))>0
),
device_breakdown as (
  select q.device,count(*) sessions,
    count(*) filter(where s.open_click) open_click_sessions,
    count(*) filter(where s.viewer) embedded_viewer_sessions,
    count(*) filter(where s.redirect) redirect_sessions,
    count(*) filter(where s.viewer and s.redirect) both_sessions,
    count(*) filter(where s.viewer or s.redirect) either_access_signal_sessions,
    round(100.0*count(*) filter(where s.viewer or s.redirect)/nullif(count(*),0),1) either_access_signal_rate_pct,
    count(*) filter(where s.route_error) route_error_sessions,
    count(*) filter(where s.download) download_request_sessions,
    count(*) filter(where s.served) download_redirect_sessions,
    count(*) filter(where s.print) print_intent_sessions,
    count(*) filter(where s.focus) preview_focus_sessions,
    count(d.session_id) publication_detail_heartbeat_sessions,
    case when count(d.session_id)>=10 then round((percentile_cont(0.5) within group(order by d.active_seconds))::numeric,1) end median_sampled_detail_active_seconds
  from q left join session_signals s using(session_id)
  left join detail_samples d using(session_id)
  group by 1 having count(*)>=10
),
-- Use the existing action evidence view, which groups all recorded events
-- by action ID (with documented legacy fallback) before assigning a time.
-- These are observed actions attributed to qualified sessions in the window.
-- Possible legacy overlap is not an independent confirmed download.
download_evidence as (
  select v.evidence_status,count(*) actions
  from public.fsr_download_action_evidence v join q using(session_id),bounds
  where v.occurred_at>=bounds.a and v.occurred_at<bounds.b
  group by 1
),
open_action_evidence as (
  select e.session_id,e.publication_id,metadata->>'action_id' action_id,
    bool_or(event_name='publication_click' and metadata->>'action'='open_pdf') click,
    bool_or(event_name='pdf_route_result' and metadata->>'outcome'='redirect_issued') redirect,
    bool_or(event_name='pdf_route_result' and metadata->>'http_status' ~ '^[45][0-9][0-9]$') route_error
  from e where event_name in ('publication_click','pdf_route_result')
    and publication_id is not null and metadata->>'action_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  group by 1,2,3
)
select jsonb_build_object(
  'start_at',(select a from bounds),'end_at',(select b from bounds),
  'qualified_sessions',(select count(*) from q),
  'device_breakdown',coalesce((select jsonb_agg(to_jsonb(d) order by sessions desc,device) from device_breakdown d),'[]'::jsonb),
  'download_action_evidence',coalesce((select jsonb_agg(to_jsonb(d) order by evidence_status) from download_evidence d),'[]'::jsonb),
  'matched_open_actions',jsonb_build_object(
    'click_actions',count(*) filter(where click),
    'redirect_actions',count(*) filter(where redirect),
    'paired_click_redirect_actions',count(*) filter(where click and redirect),
    'click_with_error_actions',count(*) filter(where click and route_error),
    'click_without_recorded_outcome_actions',count(*) filter(where click and not redirect and not route_error),
    'redirect_without_click_actions',count(*) filter(where redirect and not click))
) as report from open_action_evidence;
