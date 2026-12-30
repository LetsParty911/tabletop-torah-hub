-- R5 MATURE ENGAGED-READER ALERTS — STAGED DESIGN, NOT EXECUTED.
-- Requires Daniel's explicit approval. Apply only after migration-notifications.sql (R4 Phase A),
-- which is itself NOT applied in production (read-only check 30 Dec 2026: no notification_* tables).
-- Purely additive: new table + new functions + two nullable columns + a wider status check.
-- No triggers, no webhooks, no HTTP; cannot send anything by itself. Does not touch analytics_events,
-- the first-load queue, its webhook or the live first-load function (Miami suppression stays as is).
-- Rollback: 2026-12-30-r5-mature-alerts.rollback.sql

begin;
set local lock_timeout = '3s';

-- One row per engaged queue row (that queue's primary key is session_id). Decided only after maturing.
create table if not exists public.notification_engaged_candidates (
  session_id        text primary key,
  queue_created_at  timestamptz not null,
  queue_row         jsonb not null,
  state             text not null default 'waiting' check (state in ('waiting','queued','suppressed','unresolved')),
  checks            integer not null default 0,
  next_check_at     timestamptz not null,
  lease_until       timestamptz,
  reason            text,
  decided_at        timestamptz,
  created_at        timestamptz not null default now()
);
create index if not exists notification_engaged_candidates_due_idx
  on public.notification_engaged_candidates (state, next_check_at);

alter table public.notification_outbox add column if not exists provider_attempted_at timestamptz;
alter table public.notification_outbox add column if not exists provider_request_id text;
alter table public.notification_outbox drop constraint if exists notification_outbox_status_check;
alter table public.notification_outbox add constraint notification_outbox_status_check
  check (status in ('pending','sending','sent','failed','dry_run','skipped','dead','unknown'));

alter table public.notification_engaged_candidates enable row level security;
revoke all on public.notification_engaged_candidates from public, anon, authenticated;
grant all on public.notification_engaged_candidates to service_role;

-- Copy new queue rows idempotently (the app passes rows read after its (created_at, session_id) cursor).
create or replace function public.ingest_engaged_candidates(p_rows jsonb, p_mature_seconds integer)
returns integer language sql security definer set search_path = '' as $$
  with ins as (
    insert into public.notification_engaged_candidates (session_id, queue_created_at, queue_row, next_check_at)
    select r->>'session_id', (r->>'created_at')::timestamptz, r,
           (r->>'created_at')::timestamptz + make_interval(secs => p_mature_seconds)
      from jsonb_array_elements(p_rows) r
     where coalesce(btrim(r->>'session_id'), '') <> ''
    on conflict (session_id) do nothing
    returning 1)
  select count(*)::int from ins;
$$;

-- Due, matured candidates; SKIP LOCKED + lease so two workers never decide the same visit.
create or replace function public.claim_engaged_candidates(p_limit integer, p_lease_seconds integer)
returns setof public.notification_engaged_candidates language sql security definer set search_path = '' as $$
  update public.notification_engaged_candidates c
     set lease_until = now() + make_interval(secs => p_lease_seconds), checks = c.checks + 1
   where c.session_id in (
     select session_id from public.notification_engaged_candidates
      where state = 'waiting' and next_check_at <= now() and (lease_until is null or lease_until < now())
      order by next_check_at
      limit greatest(1, least(p_limit, 100))
      for update skip locked)
  returning c.*;
$$;

create or replace function public.finish_engaged_candidate(p_session_id text, p_state text, p_reason text, p_next_check_at timestamptz)
returns void language sql security definer set search_path = '' as $$
  update public.notification_engaged_candidates
     set state = p_state, reason = left(p_reason, 120), lease_until = null,
         next_check_at = coalesce(p_next_check_at, next_check_at),
         decided_at = case when p_state = 'waiting' then null else now() end
   where session_id = p_session_id and state = 'waiting';
$$;

-- Outbox claim v2: an expired lease AFTER a provider attempt becomes 'unknown' (never resent);
-- an expired lease at the attempt limit becomes 'dead' instead of staying in 'sending'.
create or replace function public.claim_notifications_v2(p_limit integer, p_lease_seconds integer)
returns setof public.notification_outbox language plpgsql security definer set search_path = '' as $$
begin
  update public.notification_outbox set status = 'unknown', lease_until = null,
         last_error = 'lease_expired_after_provider_attempt', updated_at = now()
   where status = 'sending' and lease_until < now() and provider_attempted_at is not null;
  update public.notification_outbox set status = 'dead', lease_until = null,
         last_error = 'lease_expired_max_attempts', updated_at = now()
   where status = 'sending' and lease_until < now() and attempts >= 5;
  return query
  update public.notification_outbox o
     set status = 'sending', attempts = o.attempts + 1, provider_attempted_at = null,
         lease_until = now() + make_interval(secs => p_lease_seconds), updated_at = now()
   where o.id in (
     select id from public.notification_outbox
      where ((status in ('pending','failed') and next_attempt_at <= now())
          or (status = 'sending' and lease_until < now()))
        and attempts < 5
      order by created_at
      limit greatest(1, least(p_limit, 50))
      for update skip locked)
  returning o.*;
end $$;

-- Durable marker written immediately BEFORE the provider request.
create or replace function public.mark_notification_attempt(p_id uuid)
returns boolean language sql security definer set search_path = '' as $$
  with u as (update public.notification_outbox set provider_attempted_at = now(), updated_at = now()
              where id = p_id and status = 'sending' returning 1)
  select exists (select 1 from u);
$$;

create or replace function public.finish_notification_v2(p_id uuid, p_status text, p_error text, p_request_id text, p_hold_until timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.notification_outbox;
begin
  select * into r from public.notification_outbox where id = p_id and status = 'sending' for update;
  if not found then return; end if;
  if p_status = 'failed' then
    update public.notification_outbox set
      status = case when r.attempts >= 5 then 'dead' else 'failed' end, provider_attempted_at = null,
      next_attempt_at = now() + make_interval(secs => least(3600, 60 * power(2, greatest(0, r.attempts - 1))::int)),
      lease_until = null, last_error = left(p_error, 200), updated_at = now()
    where id = p_id;
  elsif p_status = 'hold' then  -- quiet hours / rate cap: keep, without burning an attempt
    update public.notification_outbox set status = 'pending', attempts = greatest(0, r.attempts - 1), provider_attempted_at = null,
      next_attempt_at = coalesce(p_hold_until, now() + interval '15 minutes'), lease_until = null,
      last_error = left(p_error, 200), updated_at = now() where id = p_id;
  elsif p_status in ('sent','dead','unknown','dry_run','skipped') then
    update public.notification_outbox set status = p_status, lease_until = null, last_error = left(p_error, 200),
      provider_request_id = case when p_status = 'sent' then left(p_request_id, 64) else provider_request_id end,
      sent_at = case when p_status = 'sent' then now() else sent_at end, updated_at = now() where id = p_id;
  else
    raise exception 'unknown status %', p_status;
  end if;
  insert into public.notification_delivery_log (outbox_id, event_key, category, outcome, detail)
  values (p_id, r.event_key, r.category, p_status, left(coalesce(p_error, p_request_id), 200));
end $$;

do $$ declare f text; begin
  foreach f in array array['public.ingest_engaged_candidates(jsonb, integer)','public.claim_engaged_candidates(integer, integer)',
    'public.finish_engaged_candidate(text, text, text, timestamptz)','public.claim_notifications_v2(integer, integer)',
    'public.mark_notification_attempt(uuid)','public.finish_notification_v2(uuid, text, text, text, timestamptz)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
