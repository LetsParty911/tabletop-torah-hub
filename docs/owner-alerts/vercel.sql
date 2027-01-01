begin;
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
create table if not exists owner_notifications.tickets (
 token text primary key, expires timestamptz not null
);
create or replace function public.claim_owner_alerts(ticket text)
returns table(kind text, message_id uuid)
language plpgsql security definer set search_path='' as $$
begin
 delete from owner_notifications.tickets where token=ticket and expires>now();
 if not found then raise exception 'Invalid ticket'; end if;
 return query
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
 order by a.tries nulls first,c.created_at limit 5
 )
 insert into owner_notifications.attempts as a(channel,mid,tries,retry_at)
 select channel,id,1,now()+interval '5 minutes' from due
 on conflict(channel,mid) do update set tries=a.tries+1,
 retry_at=now()+interval '5 minutes'*power(2,least(a.tries,8))
 where a.retry_at<=now()
 returning a.channel,a.mid;
end;
$$;
revoke all on function public.claim_owner_alerts(text) from public,anon,authenticated;
grant execute on function public.claim_owner_alerts(text) to service_role;
create or replace function owner_notifications.dispatch() returns bigint
language plpgsql set search_path='' as $$
declare t text := replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
begin
 delete from owner_notifications.tickets where expires<=now();
 if not exists (
 select from public.contact_messages c,owner_notifications.activation a
 where c.created_at>=a.started and c.owner_accepted_at is null
 union all
 select from public.visitor_feedback f,owner_notifications.activation a
 where f.created_at>=a.started and f.alert_status in ('failed','pending','not_configured')
 and exists(select from public.visitor_feedback_settings where id=1 and email_alerts)
 ) then return null; end if;
 insert into owner_notifications.tickets values(t,now()+interval '90 seconds');
 return net.http_post(url:='https://tabletop-torah-hub.vercel.app/contact',
 headers:=jsonb_build_object('Content-Type','application/json','x-tftt-ticket',t),
 body:='{}'::jsonb,timeout_milliseconds:=45000);
end;
$$;
revoke all on function owner_notifications.dispatch() from public,anon,authenticated;
select cron.schedule('owner-alerts','*/5 * * * *','select owner_notifications.dispatch()');
update public.visitor_feedback_settings set email_alerts=true where id=1;
notify pgrst,'reload schema';
commit;