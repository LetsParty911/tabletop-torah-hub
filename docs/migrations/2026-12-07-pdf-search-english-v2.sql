-- External torah-by-the-table project only. Additive v2 staging index.
-- v1 remains untouched. No new privileges on existing tables or functions.
CREATE TABLE public.tftt_pdf_search_english_v2 (
  pdf_id uuid PRIMARY KEY REFERENCES public.tftt_pdf_search_index(pdf_id) ON DELETE CASCADE,
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  source_object_id uuid NOT NULL,
  source_object_version text NOT NULL,
  source_object_updated_at timestamptz NOT NULL,
  profile text NOT NULL DEFAULT 'english-body-v2' CHECK (profile = 'english-body-v2'),
  page_tokens jsonb NOT NULL CHECK (jsonb_typeof(page_tokens) = 'array' AND octet_length(page_tokens::text) <= 1048576),
  indexed_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz CHECK (reviewed_at >= indexed_at)
);
ALTER TABLE public.tftt_pdf_search_english_v2 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tftt_pdf_search_english_v2 FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tftt_pdf_search_english_v2 TO service_role;

-- Verify the complete immutable source identity before accepting derived tokens.
CREATE FUNCTION public.tftt_stage_pdf_search_english_v2(
 p_pdf_id uuid, p_sha256 text, p_object_id uuid, p_object_version text,
 p_object_updated_at timestamptz, p_pages jsonb
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE page jsonb; n integer;
BEGIN
 IF p_pdf_id IS NULL OR p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$'
 OR p_object_id IS NULL OR p_object_version IS NULL OR p_object_updated_at IS NULL
 OR p_pages IS NULL OR jsonb_typeof(p_pages) <> 'array'
 OR octet_length(p_pages::text) > 1048576 THEN RAISE EXCEPTION 'Invalid English index payload'; END IF;
 IF jsonb_array_length(p_pages) NOT BETWEEN 1 AND 12 THEN RAISE EXCEPTION 'Invalid page count'; END IF;
 FOR page IN SELECT value FROM jsonb_array_elements(p_pages) LOOP
  IF jsonb_typeof(page) <> 'array' THEN RAISE EXCEPTION 'Invalid page'; END IF;
  IF jsonb_array_length(page) NOT BETWEEN 20 AND 5000 THEN RAISE EXCEPTION 'Invalid token count'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(page) t
     WHERE jsonb_typeof(t) <> 'string' OR (t #>> '{}') !~ '^[a-z0-9]{1,100}$')
  OR (SELECT count(DISTINCT t) FROM jsonb_array_elements(page) t) <> jsonb_array_length(page)
  THEN RAISE EXCEPTION 'Invalid English tokens'; END IF;
 END LOOP;
 INSERT INTO public.tftt_pdf_search_english_v2(pdf_id,source_sha256,source_object_id,source_object_version,source_object_updated_at,page_tokens)
 SELECT i.pdf_id,i.indexed_sha256,o.id,o.version,o.updated_at,p_pages
 FROM public.tftt_pdf_search_index i
 JOIN public.pdfs d ON d.id=i.pdf_id AND d.published IS TRUE
  AND d.publication_id=i.approved_publication_id AND d.file_path=i.approved_file_path
  AND d.page_count=jsonb_array_length(p_pages)
 JOIN storage.objects o ON o.bucket_id='pdfs' AND o.name=d.file_path
  AND o.id=i.approved_object_id AND o.version=i.approved_object_version
  AND o.updated_at=i.approved_object_updated_at
 WHERE i.pdf_id=p_pdf_id AND i.indexed_sha256=p_sha256 AND i.indexed_at IS NOT NULL
  AND o.id=p_object_id AND o.version=p_object_version AND o.updated_at=p_object_updated_at
 ON CONFLICT (pdf_id) DO UPDATE SET
  source_sha256=EXCLUDED.source_sha256, source_object_id=EXCLUDED.source_object_id,
  source_object_version=EXCLUDED.source_object_version, source_object_updated_at=EXCLUDED.source_object_updated_at,
  page_tokens=EXCLUDED.page_tokens,indexed_at=now(),reviewed_at=NULL;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n <> 1 THEN RAISE EXCEPTION 'Unapproved, changed, or unindexed source'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.tftt_stage_pdf_search_english_v2(uuid,text,uuid,text,timestamptz,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.tftt_stage_pdf_search_english_v2(uuid,text,uuid,text,timestamptz,jsonb) TO service_role;

-- Internal RPC only. Return document IDs and matching page numbers, never tokens.
-- Basic deterministic coverage ordering, not semantic relevance.
-- Future public endpoint MUST use reviewed_only=true and enforce request bounds.
CREATE FUNCTION public.tftt_match_pdf_search_english_v2(
 p_tokens text[], p_reviewed_only boolean DEFAULT true, p_limit integer DEFAULT 20
) RETURNS TABLE(pdf_id uuid, page_numbers integer[], matching_pages integer)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
 IF p_tokens IS NULL OR cardinality(p_tokens) NOT BETWEEN 1 AND 8 OR p_reviewed_only IS NULL
 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
 OR EXISTS (SELECT 1 FROM unnest(p_tokens) t WHERE t IS NULL OR t !~ '^[a-z0-9]{1,100}$')
 THEN RAISE EXCEPTION 'Invalid English search query'; END IF;
 RETURN QUERY
 SELECT v.pdf_id, array_agg(page.ord::integer ORDER BY page.ord), count(*)::integer
 FROM public.tftt_pdf_search_english_v2 v
 JOIN public.tftt_pdf_search_index i ON i.pdf_id=v.pdf_id AND i.indexed_sha256=v.source_sha256
  AND i.approved_object_id=v.source_object_id AND i.approved_object_version=v.source_object_version
  AND i.approved_object_updated_at=v.source_object_updated_at
 JOIN public.pdfs d ON d.id=i.pdf_id AND d.published IS TRUE
  AND d.publication_id=i.approved_publication_id AND d.file_path=i.approved_file_path
  AND d.page_count=jsonb_array_length(v.page_tokens)
 JOIN storage.objects o ON o.bucket_id='pdfs' AND o.name=d.file_path
  AND o.id=v.source_object_id AND o.version=v.source_object_version
  AND o.updated_at=v.source_object_updated_at
 CROSS JOIN LATERAL jsonb_array_elements(v.page_tokens) WITH ORDINALITY page(tokens,ord)
 WHERE (NOT p_reviewed_only OR v.reviewed_at IS NOT NULL) AND page.tokens ?& p_tokens
 GROUP BY v.pdf_id ORDER BY count(*) DESC,v.pdf_id LIMIT p_limit;
END;
$$;
REVOKE ALL ON FUNCTION public.tftt_match_pdf_search_english_v2(text[],boolean,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.tftt_match_pdf_search_english_v2(text[],boolean,integer) TO service_role;
