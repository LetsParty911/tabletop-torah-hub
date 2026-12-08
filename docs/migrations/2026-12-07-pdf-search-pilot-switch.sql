-- Additive, default OFF. External torah-by-the-table database only.
-- No changes to existing table/function privileges. No visitor identity stored.
CREATE TABLE public.tftt_pdf_search_pilot_config (
 id integer PRIMARY KEY CHECK (id = 1),
 enabled boolean NOT NULL DEFAULT false,
 minute_bucket bigint NOT NULL DEFAULT 0,
 attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 120)
);
INSERT INTO public.tftt_pdf_search_pilot_config(id) VALUES (1);
ALTER TABLE public.tftt_pdf_search_pilot_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tftt_pdf_search_pilot_config FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, UPDATE ON TABLE public.tftt_pdf_search_pilot_config TO service_role;

CREATE FUNCTION public.tftt_take_pdf_search_pilot_quota()
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE bucket bigint := floor(extract(epoch from clock_timestamp()) / 60)::bigint;
 allowed boolean;
BEGIN
 UPDATE public.tftt_pdf_search_pilot_config
 SET minute_bucket = bucket,
 attempts = CASE WHEN minute_bucket < bucket THEN 1 ELSE attempts + 1 END
 WHERE id = 1 AND enabled IS TRUE AND
 (minute_bucket < bucket OR (minute_bucket = bucket AND attempts < 120))
 RETURNING true INTO allowed;
 RETURN coalesce(allowed, false);
END;
$$;
REVOKE ALL ON FUNCTION public.tftt_take_pdf_search_pilot_quota() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.tftt_take_pdf_search_pilot_quota() TO service_role;
