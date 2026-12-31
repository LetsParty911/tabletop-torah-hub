-- Rollback for 2026-12-30-r5-mature-alerts.sql. Restores the R4 Phase A objects exactly.
-- Rows in 'unknown' are moved to 'dead' first so the R4 status check can be restored.
begin;
set local lock_timeout = '3s';
drop function if exists public.finish_notification_v2(uuid, text, text, text, timestamptz);
drop function if exists public.mark_notification_attempt(uuid);
drop function if exists public.claim_notifications_v2(integer, integer);
drop function if exists public.finish_engaged_candidate(text, text, text, timestamptz);
drop function if exists public.claim_engaged_candidates(integer, integer);
drop function if exists public.ingest_engaged_candidates(jsonb, integer);
drop table if exists public.notification_engaged_candidates;
update public.notification_outbox set status = 'dead' where status = 'unknown';
alter table public.notification_outbox drop constraint if exists notification_outbox_status_check;
alter table public.notification_outbox add constraint notification_outbox_status_check
  check (status in ('pending','sending','sent','failed','dry_run','skipped','dead'));
alter table public.notification_outbox drop column if exists provider_request_id;
alter table public.notification_outbox drop column if exists provider_attempted_at;
commit;
