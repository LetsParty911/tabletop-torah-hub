CREATE TABLE public.pdf_direct_route_daily (
  day date NOT NULL,
  publication_id uuid NOT NULL,
  route text NOT NULL CHECK (route IN ('pdf','download')),
  outcome text NOT NULL CHECK (outcome IN ('redirect_issued','not_found','route_failed')),
  request_class text NOT NULL CHECK (request_class IN ('direct','unverified_link')),
  requests integer NOT NULL DEFAULT 0 CHECK (requests >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, publication_id, route, outcome, request_class)
);
COMMENT ON TABLE public.pdf_direct_route_daily IS 'Daily counts of /view/<id>/pdf and /download requests that carried no validated action correlation. Counts only: no visitor, session, IP, user-agent, referrer or location. A redirect_issued count is not a completed download or a reading. Unknown publication ids are stored as the nil UUID. Server (service role) only.';
GRANT ALL ON public.pdf_direct_route_daily TO service_role;
ALTER TABLE public.pdf_direct_route_daily ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.record_pdf_direct_route(p_day date, p_publication_id uuid, p_route text, p_outcome text, p_request_class text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  INSERT INTO public.pdf_direct_route_daily (day, publication_id, route, outcome, request_class, requests)
  VALUES (p_day, p_publication_id, p_route, p_outcome, p_request_class, 1)
  ON CONFLICT (day, publication_id, route, outcome, request_class)
  DO UPDATE SET requests = public.pdf_direct_route_daily.requests + 1, updated_at = now();
$$;
REVOKE ALL ON FUNCTION public.record_pdf_direct_route(date, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_pdf_direct_route(date, uuid, text, text, text) TO service_role;