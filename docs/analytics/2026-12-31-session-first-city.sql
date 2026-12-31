-- CANDIDATE ONLY. Not applied. Session city/region/country = first event that has a city
-- (matches the app), instead of the alphabetical max(). No raw rows are touched.
begin;
do $$
declare def text := pg_get_viewdef('public.analytics_sessions_classified'::regclass);
        f constant text := ' ORDER BY e.occurred_at, e.id) FILTER (WHERE NULLIF(btrim(e.city), ''''::text) IS NOT NULL))[1]';
        col text;
begin
  if md5(def) <> '37c19460a588bad5ab8151a4070b7637' then raise exception 'live view changed; re-review'; end if;
  foreach col in array array['city','region','country'] loop
    if position(format('max(e.%s) AS %s', col, col) in def) = 0 then raise exception 'expected expression missing: %', col; end if;
    def := replace(def, format('max(e.%s) AS %s', col, col),
      format('COALESCE((array_agg(e.%s', col) || f || format(', max(e.%s)) AS %s', col, col));
  end loop;
  -- Save the exact previous definition for rollback, then replace.
  execute 'create table if not exists public._rollback_session_city_20261231 (def text not null)';
  execute 'alter table public._rollback_session_city_20261231 enable row level security';
  execute 'revoke all on public._rollback_session_city_20261231 from anon, authenticated';
  execute 'insert into public._rollback_session_city_20261231 values ($1)' using pg_get_viewdef('public.analytics_sessions_classified'::regclass);
  execute 'create or replace view public.analytics_sessions_classified as ' || def;
end $$;
commit;
