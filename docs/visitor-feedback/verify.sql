-- Run only on a disposable database. All fixture writes rolled back.
begin;
do $$
declare t text; r text;
begin
  foreach t in array array['visitor_feedback','visitor_feedback_settings','visitor_feedback_events','visitor_feedback_limits'] loop
    if not (select relrowsecurity from pg_class where oid=('public.'||t)::regclass) then raise exception 'RLS missing: %',t; end if;
    foreach r in array array['anon','authenticated'] loop
      if has_table_privilege(r,'public.'||t,'SELECT,INSERT,UPDATE,DELETE') then raise exception 'Public privileges: % %',r,t; end if;
    end loop;
  end loop;
  if has_function_privilege('anon','public.visitor_feedback_summary()','EXECUTE') or has_function_privilege('authenticated','public.visitor_feedback_summary()','EXECUTE') then raise exception 'Public summary access'; end if;
  if has_function_privilege('anon','public.take_visitor_feedback_quota(text)','EXECUTE') or has_function_privilege('authenticated','public.take_visitor_feedback_quota(text)','EXECUTE') then raise exception 'Public quota access'; end if;
  if (select enabled from public.visitor_feedback_settings where id=1) then raise exception 'Feature must default off'; end if;
end $$;
set local role service_role;
insert into public.visitor_feedback(id,source) values('11111111-1111-4111-8111-111111111111','shul');
insert into public.visitor_feedback_events(id,kind) values('22222222-2222-4222-8222-222222222222','invitation_shown');
do $$
begin
  if (public.visitor_feedback_summary()->>'total')::int <> 1 then raise exception 'Incorrect feedback count'; end if;
  if (public.visitor_feedback_summary()->'events'->>'invitation_shown')::int <> 1 then raise exception 'Incorrect metric count'; end if;
  begin
    insert into public.visitor_feedback(id) values('33333333-3333-4333-8333-333333333333');
    raise exception 'Blank feedback accepted';
  exception when check_violation then null; end;
end $$;
do $quota$
declare i integer;
begin
  if public.take_visitor_feedback_quota('invalid') then raise exception 'Invalid quota scope'; end if;
  for i in 1..30 loop
    if not public.take_visitor_feedback_quota('visitor-feedback') then raise exception 'Premature submission quota'; end if;
  end loop;
  if public.take_visitor_feedback_quota('visitor-feedback') then raise exception 'Submission quota bypass'; end if;
  if not public.take_visitor_feedback_quota('visitor-feedback-metric') then raise exception 'Quota scopes not independent'; end if;
  for i in 1..3 loop
    if not public.take_visitor_feedback_quota('visitor-feedback-email-test') then raise exception 'Premature admin test quota'; end if;
  end loop;
  if public.take_visitor_feedback_quota('visitor-feedback-email-test') then raise exception 'Admin test quota bypass'; end if;
  update public.visitor_feedback_limits set window_start=window_start-1 where scope='visitor-feedback';
  if not public.take_visitor_feedback_quota('visitor-feedback') then raise exception 'Quota did not reset'; end if;
  if (select attempts from public.visitor_feedback_limits where scope='visitor-feedback') <> 1 then raise exception 'Quota counter did not reset'; end if;
end $quota$;
rollback;
