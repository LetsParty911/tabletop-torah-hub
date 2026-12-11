-- Subscriber acquisition: service-only attribution snapshots, not new visitor tracking.
-- Deploy before the application change. Existing signup and access policies are unchanged.
create table if not exists public.subscriber_acquisition (
  subscriber_id uuid primary key references public.subscribers(id) on delete cascade,
  attributed_at timestamptz not null default now(),
  attribution_method text not null check (attribution_method in ('signup_context','missing_context','historical_timestamp_match')),
  sender_already_subscribed boolean,
  first_seen_at timestamptz,
  first_channel text not null default 'Unknown',
  first_utm_source text,
  first_utm_medium text,
  first_utm_campaign text,
  first_referrer_host text,
  conversion_channel text not null default 'Unknown',
  conversion_utm_source text,
  conversion_utm_medium text,
  conversion_utm_campaign text,
  conversion_referrer_host text,
  visitor_status text not null default 'unknown' check (visitor_status in ('first_time_browser','returning_browser','unknown')),
  seconds_from_first_visit bigint check (seconds_from_first_visit >= 0),
  signup_publication_path text,
  last_publication_id text
);
alter table public.subscriber_acquisition enable row level security;
revoke all on public.subscriber_acquisition from public, anon, authenticated, service_role;
grant select, insert on public.subscriber_acquisition to service_role;

-- Deliberately exclude full URLs, query strings, emails, IPs, fingerprints,
-- and persistent visitor/session IDs from the acquisition table.
create or replace function public.acquisition_safe_tag_v1(v text)
returns text language sql immutable security invoker set search_path = ''
as $$ select case when v ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$' then v else null end $$;
revoke all on function public.acquisition_safe_tag_v1(text) from public, anon, authenticated;
grant execute on function public.acquisition_safe_tag_v1(text) to service_role;

-- Explicit campaign tags take precedence over the referring app/domain.
create or replace function public.acquisition_channel_v1(src text, med text, host text, known boolean)
returns text language sql immutable security invoker set search_path = ''
as $$
select case
  when not coalesce(known, false) then 'Unknown'
  when lower(src) = 'ourkehilla' then 'OurKehilla'
  when lower(src) in ('sender.net','sender') then 'Sender.net'
  when lower(src) in ('whatsapp','wa.me') then 'WhatsApp'
  when lower(src) = 'shul' and lower(med) = 'poster' then 'Shul poster'
  when lower(src) = 'google' then 'Google'
  when src is not null then 'Campaign: ' || lower(src)
  when lower(med) in ('email','newsletter','mail') then 'Email'
  when lower(host) ~ '(^|\.)(whatsapp\.com|wa\.me)$' or lower(host) = 'com.whatsapp' then 'WhatsApp'
  when lower(host) = 'com.google.android.gm' or lower(host) ~ '(^mail\.google\.|^mail\.|^webmail\.|^outlook\.)' then 'Email referral'
  when lower(host) ~ '(^|\.)google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$' then 'Google referral'
  when host is not null then 'Other referral'
  when med is not null then 'Other campaign'
  else 'Direct / unattributed'
end $$;
revoke all on function public.acquisition_channel_v1(text,text,text,boolean) from public, anon, authenticated;
grant execute on function public.acquisition_channel_v1(text,text,text,boolean) to service_role;

create or replace function public.snapshot_subscriber_acquisition_v1(
  p_subscriber_id uuid, p_converted_at timestamptz, p_sender_already_subscribed boolean,
  p_context jsonb, p_method text
) returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_vid text := p_context->>'visitor_id';
  v_sid text := p_context->>'session_id';
  v_known boolean := coalesce(p_context->>'source_known','false') = 'true';
  v_src text := public.acquisition_safe_tag_v1(p_context->>'utm_source');
  v_med text := public.acquisition_safe_tag_v1(p_context->>'utm_medium');
  v_campaign text := public.acquisition_safe_tag_v1(p_context->>'utm_campaign');
  v_host text := public.acquisition_safe_tag_v1(p_context->>'referrer_host');
  v_path text := case when p_context->>'path' ~ '^/view/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then p_context->>'path' else null end;
  f record;
  v_first_seen timestamptz;
  v_first_src text;
  v_first_med text;
  v_first_campaign text;
  v_first_host text;
  v_first_known boolean := false;
  v_status text := 'unknown';
  v_publication text;
begin
  if p_method not in ('signup_context','missing_context','historical_timestamp_match') then
    raise exception 'Invalid acquisition method';
  end if;
  -- An invalid or missing source is unknown, never a fabricated direct visit.
  if (p_context->>'utm_source' is not null and v_src is null)
    or (p_context->>'utm_medium' is not null and v_med is null)
    or (p_context->>'utm_campaign' is not null and v_campaign is null)
    or (p_context->>'referrer_host' is not null and v_host is null) then
    v_known := false;
  end if;
  -- Use existing first-party records only; do not keep browser identifiers in the snapshot.
  if v_vid ~ '^[A-Za-z0-9_-]{1,128}$' and v_sid ~ '^[A-Za-z0-9_-]{1,128}$' then
    select e.occurred_at, e.session_id, e.is_new_visitor, e.utm_source, e.utm_medium,
           e.utm_campaign, e.source_group, coalesce(e.referrer_host, e.metadata->>'first_touch_referrer_host') as host
      into f
      from public.analytics_events e
      where e.visitor_id = v_vid and e.is_internal = false
        and e.event_name in ('session_start','page_view') and e.occurred_at <= p_converted_at
      order by e.occurred_at, e.event_id limit 1;
    if found then
      v_first_seen := f.occurred_at;
      v_first_src := public.acquisition_safe_tag_v1(f.utm_source);
      v_first_med := public.acquisition_safe_tag_v1(f.utm_medium);
      v_first_campaign := public.acquisition_safe_tag_v1(f.utm_campaign);
      v_first_host := public.acquisition_safe_tag_v1(f.host);
      v_first_known := (f.source_group is not null or f.utm_source is not null or f.utm_medium is not null or f.utm_campaign is not null or f.host is not null)
        and (f.utm_source is null or v_first_src is not null)
        and (f.utm_medium is null or v_first_med is not null)
        and (f.utm_campaign is null or v_first_campaign is not null)
        and (f.host is null or v_first_host is not null);
      if f.session_id <> v_sid then v_status := 'returning_browser';
      elsif f.is_new_visitor is true then v_status := 'first_time_browser';
      end if;
    end if;
    select e.publication_id into v_publication
      from public.analytics_events e
      where e.visitor_id = v_vid and e.session_id = v_sid and e.is_internal = false
        and e.occurred_at <= p_converted_at
        and e.event_name in ('publication_click','open_pdf_click','download','pdf_view','print_click')
        and e.publication_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}
      order by e.occurred_at desc, e.event_id desc limit 1;
  end if;
  insert into public.subscriber_acquisition (
    subscriber_id, attribution_method, sender_already_subscribed,
    first_seen_at, first_channel, first_utm_source, first_utm_medium, first_utm_campaign, first_referrer_host,
    conversion_channel, conversion_utm_source, conversion_utm_medium, conversion_utm_campaign, conversion_referrer_host,
    visitor_status, seconds_from_first_visit, signup_publication_path, last_publication_id
  ) values (
    p_subscriber_id, p_method, p_sender_already_subscribed,
    v_first_seen, public.acquisition_channel_v1(v_first_src,v_first_med,v_first_host,v_first_known),
    v_first_src,v_first_med,v_first_campaign,v_first_host,
    public.acquisition_channel_v1(v_src,v_med,v_host,v_known),
    v_src,v_med,v_campaign,v_host, v_status,
    case when v_first_seen is not null then greatest(0,floor(extract(epoch from p_converted_at-v_first_seen))::bigint) else null end,
    v_path,v_publication
  ) on conflict (subscriber_id) do nothing;
end $$;
revoke all on function public.snapshot_subscriber_acquisition_v1(uuid,timestamptz,boolean,jsonb,text) from public, anon, authenticated;
grant execute on function public.snapshot_subscriber_acquisition_v1(uuid,timestamptz,boolean,jsonb,text) to service_role;

-- Insert the local subscriber and immutable acquisition snapshot in one transaction.
-- Only the server calls this after Sender.net accepts the subscription.
-- A duplicate or reactivation never rewrites acquisition.
create or replace function public.record_website_subscriber_v1(
  p_email text, p_form_source text, p_sender_already_subscribed boolean, p_context jsonb
) returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid;
  v_created timestamptz;
begin
  insert into public.subscribers(email,source) values (p_email,p_form_source)
    on conflict (email) do nothing returning id,created_at into v_id,v_created;
  if v_id is null then return null; end if;
  perform public.snapshot_subscriber_acquisition_v1(v_id,v_created,p_sender_already_subscribed,p_context,
    case when p_context is null then 'missing_context' else 'signup_context' end);
  return v_id;
end $$;
revoke all on function public.record_website_subscriber_v1(text,text,boolean,jsonb) from public, anon, authenticated;
grant execute on function public.record_website_subscriber_v1(text,text,boolean,jsonb) to service_role;

      order by e.occurred_at desc, e.event_id desc limit 1;
  end if;
  insert into public.subscriber_acquisition (
    subscriber_id, attribution_method, sender_already_subscribed,
    first_seen_at, first_channel, first_utm_source, first_utm_medium, first_utm_campaign, first_referrer_host,
    conversion_channel, conversion_utm_source, conversion_utm_medium, conversion_utm_campaign, conversion_referrer_host,
    visitor_status, seconds_from_first_visit, signup_publication_path, last_publication_id
  ) values (
    p_subscriber_id, p_method, p_sender_already_subscribed,
    v_first_seen, public.acquisition_channel_v1(v_first_src,v_first_med,v_first_host,v_first_known),
    v_first_src,v_first_med,v_first_campaign,v_first_host,
    public.acquisition_channel_v1(v_src,v_med,v_host,v_known),
    v_src,v_med,v_campaign,v_host, v_status,
    case when v_first_seen is not null then greatest(0,floor(extract(epoch from p_converted_at-v_first_seen))::bigint) else null end,
    v_path,v_publication
  ) on conflict (subscriber_id) do nothing;
end $$;
revoke all on function public.snapshot_subscriber_acquisition_v1(uuid,timestamptz,boolean,jsonb,text) from public, anon, authenticated;
grant execute on function public.snapshot_subscriber_acquisition_v1(uuid,timestamptz,boolean,jsonb,text) to service_role;

-- Insert the local subscriber and immutable acquisition snapshot in one transaction.
-- Only the server calls this after Sender.net accepts the subscription.
-- A duplicate or reactivation never rewrites acquisition.
create or replace function public.record_website_subscriber_v1(
  p_email text, p_form_source text, p_sender_already_subscribed boolean, p_context jsonb
) returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid;
  v_created timestamptz;
begin
  insert into public.subscribers(email,source) values (p_email,p_form_source)
    on conflict (email) do nothing returning id,created_at into v_id,v_created;
  if v_id is null then return null; end if;
  perform public.snapshot_subscriber_acquisition_v1(v_id,v_created,p_sender_already_subscribed,p_context,
    case when p_context is null then 'missing_context' else 'signup_context' end);
  return v_id;
end $$;
revoke all on function public.record_website_subscriber_v1(text,text,boolean,jsonb) from public, anon, authenticated;
grant execute on function public.record_website_subscriber_v1(text,text,boolean,jsonb) to service_role;
