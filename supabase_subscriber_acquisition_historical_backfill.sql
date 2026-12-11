-- Optional historical reconciliation, run after subscriber acquisition migration
-- and privacy disclosure deployment. Never overwrite a previously saved snapshot.
-- Matching is inferred: a one-to-one signup event within five seconds of a
-- subscriber creation, identical form placement, Sender-reported new, and
-- no internal/known automated session. Do not match by email, IP or fingerprint.
do $$
declare
  r record;
begin
  for r in
    with events as materialized (
      select e.event_id, e.occurred_at, e.metadata->>'source_id' as placement,
             e.visitor_id, e.session_id, e.utm_source, e.utm_medium,
             e.utm_campaign, e.source_group,
             coalesce(e.metadata->>'first_touch_referrer_host',e.referrer_host) as host,
             e.path
        from public.analytics_events e
       where e.event_name='signup' and e.is_internal=false
         and e.metadata->>'already_subscribed'='false'
    ), pairs as materialized (
      select s.id as subscriber_id,s.created_at,e.*,
             count(*) over(partition by s.id) as per_sub,
             count(*) over(partition by e.event_id) as per_event
        from events e
        join public.subscribers s
          on s.created_at between e.occurred_at - interval '5 seconds' and e.occurred_at + interval '5 seconds'
         and s.source=e.placement
       where s.created_at <= timestamptz '2026-12-11 10:47:00-05'
    )
    select p.*
      from pairs p
     where p.per_sub=1 and p.per_event=1
       and p.session_id is not null and p.visitor_id is not null
       and not exists (
         select 1 from public.analytics_events x
          where x.session_id=p.session_id and x.visitor_id=p.visitor_id
            and (x.is_internal or (
              lower(coalesce(x.city,''))='des moines'
              and lower(coalesce(x.region,''))='iowa'
              and upper(coalesce(x.country,''))='US'
              and x.as_organization='Microsoft Corporation'
            ))
       )
       and not exists (
         select 1 from public.subscriber_acquisition a where a.subscriber_id=p.subscriber_id
       )
  loop
    perform public.snapshot_subscriber_acquisition_v1(
      r.subscriber_id, r.created_at, false,
      jsonb_build_object(
        'visitor_id',r.visitor_id,'session_id',r.session_id,
        'source_known',r.source_group is not null or r.utm_source is not null or r.utm_medium is not null or r.host is not null,
        'utm_source',r.utm_source,'utm_medium',r.utm_medium,
        'utm_campaign',r.utm_campaign,'referrer_host',r.host,'path',r.path
      ),
      'historical_timestamp_match'
    );
  end loop;
end $$;

-- Audit summary: unknown/unmatched stays unknown; no subscriber rows are created.
select attribution_method, conversion_channel, count(*) as local_records
  from public.subscriber_acquisition
 group by attribution_method, conversion_channel
 order by attribution_method, local_records desc, conversion_channel;
