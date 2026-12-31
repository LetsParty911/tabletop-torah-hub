begin;
do $$
declare old text;
begin
  select def into strict old from public._rollback_session_city_20261231 limit 1;
  execute 'create or replace view public.analytics_sessions_classified as ' || old;
end $$;
commit;
