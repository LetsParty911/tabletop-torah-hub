-- STAGED ONLY. Apply to the external torah-by-the-table DB only after approval.
-- Additive, default OFF; does not modify contact_messages or analytics_events.
begin;
set local lock_timeout = '3s';
create table if not exists public.visitor_feedback_settings (
  id integer primary key check (id = 1),
  enabled boolean not null default false,
  invite_enabled boolean not null default true,
  email_alerts boolean not null default false,
  audio_enabled boolean not null default false
);
insert into public.visitor_feedback_settings (id) values (1) on conflict (id) do nothing;
create table if not exists public.visitor_feedback (
  id uuid primary key,
  created_at timestamptz not null default now(),
  location text check (char_length(location) <= 160),
  source text check (source in ('friend','shul','whatsapp','email','ourkehilla','search','other')),
  message text check (char_length(message) <= 2000),
  name text check (char_length(name) <= 120),
  email text check (char_length(email) <= 254),
  status text not null default 'new' check (status in ('new','reviewed','responded')),
  alert_status text not null default 'pending' check (alert_status in ('pending','disabled','not_configured','accepted','failed')),
  check (coalesce(nullif(btrim(location),''),source,nullif(btrim(message),''),nullif(btrim(name),''),nullif(btrim(email),'')) is not null)
);
create index if not exists visitor_feedback_created_idx on public.visitor_feedback (created_at desc, id desc);
create table if not exists public.visitor_feedback_events (
  id uuid primary key,
  kind text not null check (kind in ('invitation_shown','form_opened','audio_played')),
  created_at timestamptz not null default now()
);
create index if not exists visitor_feedback_events_kind_idx on public.visitor_feedback_events (kind);
alter table public.visitor_feedback_settings enable row level security;
alter table public.visitor_feedback enable row level security;
alter table public.visitor_feedback_events enable row level security;
revoke all on public.visitor_feedback_settings, public.visitor_feedback, public.visitor_feedback_events from public, anon, authenticated;
grant select, insert, update, delete on public.visitor_feedback_settings, public.visitor_feedback, public.visitor_feedback_events to service_role;
-- Invoker privileges, no user data returned, callable only by service role.
create or replace function public.visitor_feedback_summary()
returns jsonb language sql security invoker set search_path = '' as $$
  select jsonb_build_object(
    'total', (select count(*) from public.visitor_feedback),
    'new', (select count(*) from public.visitor_feedback where status='new'),
    'sources', coalesce((select jsonb_object_agg(source,n) from (select source,count(*) n from public.visitor_feedback where source is not null group by source) s),'{}'::jsonb),
    'events', coalesce((select jsonb_object_agg(kind,n) from (select kind,count(*) n from public.visitor_feedback_events group by kind) e),'{}'::jsonb)
  );
$$;
revoke all on function public.visitor_feedback_summary() from public, anon, authenticated;
grant execute on function public.visitor_feedback_summary() to service_role;
-- A bounded, shared quota across server instances; no IP, cookie or visitor
-- identifier is stored. Cloudflare limits remain an additional best-effort layer.
create table if not exists public.visitor_feedback_limits (
  scope text primary key check (scope in ('visitor-feedback','visitor-feedback-metric','visitor-feedback-email-test')),
  window_start bigint not null,
  attempts integer not null check (attempts > 0)
);
alter table public.visitor_feedback_limits enable row level security;
revoke all on public.visitor_feedback_limits from public, anon, authenticated;
grant select, insert, update on public.visitor_feedback_limits to service_role;
create or replace function public.take_visitor_feedback_quota(p_scope text)
returns boolean language plpgsql security invoker set search_path = '' as $quota$
declare
  seconds_per_window integer;
  max_attempts integer;
  bucket bigint;
  allowed boolean;
begin
  case p_scope
    when 'visitor-feedback' then seconds_per_window := 3600; max_attempts := 30;
    when 'visitor-feedback-metric' then seconds_per_window := 3600; max_attempts := 600;
    when 'visitor-feedback-email-test' then seconds_per_window := 600; max_attempts := 3;
    else return false;
  end case;
  bucket := floor(extract(epoch from clock_timestamp()) / seconds_per_window)::bigint;
  insert into public.visitor_feedback_limits as limits(scope, window_start, attempts)
    values(p_scope, bucket, 1)
    on conflict (scope) do update
      set window_start = excluded.window_start,
          attempts = case when limits.window_start < excluded.window_start then 1 else limits.attempts + 1 end
      where limits.window_start < excluded.window_start
         or (limits.window_start = excluded.window_start and limits.attempts < max_attempts)
    returning true into allowed;
  return coalesce(allowed, false);
end;
$quota$;
revoke all on function public.take_visitor_feedback_quota(text) from public, anon, authenticated;
grant execute on function public.take_visitor_feedback_quota(text) to service_role;
commit;
