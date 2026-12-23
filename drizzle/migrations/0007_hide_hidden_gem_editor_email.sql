REVOKE SELECT ON public.hidden_gem_editions FROM anon, authenticated;
GRANT SELECT (slug, parsha_key, reading_date, status, source_verified, question, content, updated_at) ON public.hidden_gem_editions TO anon, authenticated;
COMMENT ON COLUMN public.hidden_gem_editions.updated_by IS 'Editing admin email. Server-only: not readable by anon or authenticated.';