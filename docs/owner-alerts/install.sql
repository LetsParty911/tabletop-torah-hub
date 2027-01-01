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
create table if not exists owner_notifications.attempts (
 channel text, mid uuid, tries int not null, retry_at timestamptz not null,
 primary key(channel,mid)
);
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
  , due as (
 select c.channel,c.id from candidates c left join owner_notifications.attempts a
 on a.channel=c.channel and a.mid=c.id
 where a.retry_at is null or a.retry_at<=now()
 order by a.tries nulls first,c.created_at limit 10
 )
 insert into owner_notifications.attempts as a(channel,mid,tries,retry_at)
 select channel,id,1,now()+interval '5 minutes' from due
 on conflict(channel,mid) do update set tries=a.tries+1,
 retry_at=now()+interval '5 minutes'*power(2,least(a.tries,8))
 where a.retry_at<=now()
 returning a.channel,a.mid
$$;
revoke all on function public.claim_owner_alerts() from public,anon,authenticated;
grant execute on function public.claim_owner_alerts() to service_role;
select cron.schedule('owner-alerts','*/5 * * * *',$job$
 select net.http_post(
 url:='https://kwdeyzumetmjcvtbqnzl.supabase.co/functions/v1/owner-alerts',
 headers:=jsonb_build_object('Content-Type','application/json','x-owner-secret',
 (select decrypted_secret from vault.decrypted_secrets where name='owner_alert_secret')),
 body:='{}'::jsonb,timeout_milliseconds:=60000)
 where exists(
 select from public.contact_messages c,owner_notifications.activation a
 where c.created_at>=a.started and c.owner_accepted_at is null
 union all
 select from public.visitor_feedback f,owner_notifications.activation a
 where f.created_at>=a.started and f.alert_status in ('failed','pending','not_configured')
 and exists(select from public.visitor_feedback_settings where id=1 and email_alerts)
 );
$job$);
commit;
-- Enable feedback alerts through the existing admin controls after testing.
-- Pause with select cron.unschedule('owner-alerts'); keep saved messages intact.
