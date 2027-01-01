-- Review only. Run after deploying owner-alerts with a matching random
-- OWNER_ALERT_SECRET and SENDER_API_TOKEN. Store the shared secret separately
-- in Vault as owner_alert_secret. Never put a token in the cron command.
begin;
do $$ begin
 if not exists(select from vault.secrets where name='owner_alert_secret') then
   raise exception 'Missing owner_alert_secret';
 end if;
end $$;
-- Existing contacts are reconciled manually. Do not replay historical mail.
alter table public.contact_messages add column if not exists owner_accepted_at timestamptz;
create schema if not exists owner_notifications;
revoke all on schema owner_notifications from public,anon,authenticated;
create table if not exists owner_notifications.activation (
 id boolean primary key check(id), started timestamptz not null default now()
);
insert into owner_notifications.activation(id) values(true) on conflict do nothing;
create or replace function public.claim_owner_alerts()
returns table(kind text, message_id uuid)
language sql security definer set search_path='' as $$
 with cutoff as (select started from owner_notifications.activation where id),
 candidates as (
 select 'contact' as channel,id,created_at from public.contact_messages
 where owner_accepted_at is null and created_at >= (select started from cutoff)
 union all
 select 'feedback',id,created_at from public.visitor_feedback
 where alert_status in ('failed','not_configured','pending')
 and created_at >= (select started from cutoff)
 and created_at < now()-interval '2 minutes'
 and exists(select from public.visitor_feedback_settings where id=1 and email_alerts)
 )
 select channel,id from candidates order by created_at limit 10
$$;
revoke all on function public.claim_owner_alerts() from public,anon,authenticated;
grant execute on function public.claim_owner_alerts() to service_role;
select cron.schedule('owner-alerts','*/5 * * * *',$job$
 select net.http_post(
 url:='https://kwdeyzumetmjcvtbqnzl.supabase.co/functions/v1/owner-alerts',
 headers:=jsonb_build_object('Content-Type','application/json','x-owner-secret',
 (select decrypted_secret from vault.decrypted_secrets where name='owner_alert_secret')),
 body:='{}'::jsonb,timeout_milliseconds:=60000)
 where exists(select from public.claim_owner_alerts());
$job$);
commit;
-- Enable feedback alerts through the existing admin controls after testing.
-- Pause with select cron.unschedule('owner-alerts'); keep saved messages intact.
