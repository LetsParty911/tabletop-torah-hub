-- READ ONLY. Set explicit ET bounds for the report (lo inclusive, hi exclusive).
-- Pair using action + visitor + publication + session, not time ordering.
-- A historical session mismatch is a separate diagnostic, not another visit.
-- A 302 does not confirm that the native PDF viewer rendered or saved a file.
with bounds as (
  select now() - interval '7 days' as lo, now() as hi
),
requests as materialized (
  select distinct on (
    e.visitor_id, e.session_id, e.publication_id,
    coalesce(nullif(e.metadata->>'action_id',''), e.event_id)
  )
    coalesce(nullif(e.metadata->>'action_id',''), e.event_id) as request_key,
    nullif(e.metadata->>'action_id','') as action_id,
    e.visitor_id, e.session_id, e.publication_id,
    coalesce(e.device_type,'unknown') as device
  from public.analytics_events e
  join public.analytics_sessions_classified s using (session_id)
  cross join bounds b
  where e.occurred_at >= b.lo and e.occurred_at < b.hi
    and s.counts_as_qualified_visitor is true
    and not coalesce(e.is_internal,false)
    and e.event_name='publication_click' and e.metadata->>'action'='open_pdf'
  order by e.visitor_id, e.session_id, e.publication_id,
    coalesce(nullif(e.metadata->>'action_id',''), e.event_id), e.occurred_at
),
routes as materialized (
  select metadata->>'action_id' as action_id, visitor_id, session_id,
    publication_id, metadata->>'http_status' as status
  from public.analytics_events
  where event_name='pdf_route_result' and not coalesce(is_internal,false)
    and nullif(metadata->>'action_id','') is not null
),
evidence as (
  select q.request_key,q.action_id,q.visitor_id,q.session_id,q.publication_id,q.device,
    coalesce(bool_or(r.status='302' and r.session_id=q.session_id),false) as exact_redirect,
    coalesce(bool_or(r.status='302' and r.session_id is distinct from q.session_id),false) as session_mismatch,
    coalesce(bool_or(r.status ~ '^[45][0-9]{2}$' and r.session_id=q.session_id),false) as exact_failure
  from requests q left join routes r using (action_id,visitor_id,publication_id)
  group by q.request_key,q.action_id,q.visitor_id,q.session_id,q.publication_id,q.device
)
select case when grouping(device)=1 then 'ALL' else device end as device_type,
  count(*) as opening_requests,
  count(*) filter (where exact_redirect) as exact_redirects,
  count(*) filter (where not exact_redirect and session_mismatch) as session_mismatch_redirects,
  count(*) filter (where not exact_redirect and not session_mismatch and exact_failure) as recorded_route_failures,
  count(*) filter (where action_id is null) as requests_without_id,
  count(*) filter (where action_id is not null and not exact_redirect
    and not session_mismatch and not exact_failure) as unknown_outcomes
from evidence
group by grouping sets ((device), ())
order by grouping(device),device;
