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
commit;
