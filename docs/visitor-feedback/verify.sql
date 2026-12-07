-- Run only on a disposable database. All fixture writes rolled back.
begin;
do $$
declare t text; r text;
begin
  foreach t in array array['visitor_feedback','visitor_feedback_settings','visitor_feedback_events'] loop
    if not (select relrowsecurity from pg_class where oid=('public.'||t)::regclass) then raise exception 'RLS missing: %',t; end if;
    foreach r in array array['anon','authenticated'] loop
      if has_table_privilege(r,'public.'||t,'SELECT,INSERT,UPDATE,DELETE') then raise exception 'Public privileges: % %',r,t; end if;
    end loop;
  end loop;
  if has_function_privilege('anon','public.visitor_feedback_summary()','EXECUTE') or has_function_privilege('authenticated','public.visitor_feedback_summary()','EXECUTE') then raise exception 'Public summary access'; end if;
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
rollback;
