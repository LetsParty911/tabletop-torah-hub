-- External torah-by-the-table project only. Never run against the Lovable Cloud DB.
-- No edits to pdfs, storage objects, existing grants, or existing policies.
-- New service-only objects; apply atomically via the migration runner.
CREATE TABLE public.tftt_pdf_search_index (
  pdf_id uuid PRIMARY KEY REFERENCES public.pdfs(id) ON DELETE CASCADE,
  approved_publication_id uuid NOT NULL,
  approved_file_path text NOT NULL CHECK (length(approved_file_path) BETWEEN 1 AND 1024),
  approved_object_id uuid NOT NULL,
  approved_object_version text NOT NULL CHECK (length(approved_object_version) BETWEEN 1 AND 256),
  approved_object_updated_at timestamptz NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  indexed_sha256 text CHECK (indexed_sha256 ~ '^[0-9a-f]{64}$'),
  page_tokens jsonb,
  indexed_at timestamptz,
  reviewed_at timestamptz,
  CONSTRAINT tftt_search_index_state CHECK (
    (indexed_sha256 IS NULL AND page_tokens IS NULL AND indexed_at IS NULL AND reviewed_at IS NULL)
    OR
    (indexed_sha256 IS NOT NULL AND page_tokens IS NOT NULL AND indexed_at IS NOT NULL
     AND jsonb_typeof(page_tokens) = 'array'
     AND octet_length(page_tokens::text) <= 1048576
     AND (reviewed_at IS NULL OR reviewed_at >= indexed_at))
  )
);

ALTER TABLE public.tftt_pdf_search_index ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tftt_pdf_search_index FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tftt_pdf_search_index TO service_role;

-- Invoker-only; no SECURITY DEFINER and no new privileges on existing relations.
-- Atomic replacement of an explicitly approved, unchanged, published PDF.
-- Caller supplies sorted/deduplicated page tokens and verified byte hash.
-- A fresh extraction always clears quality approval.
CREATE FUNCTION public.tftt_store_pdf_search_index(
  p_pdf_id uuid, p_object_id uuid, p_object_version text, p_object_updated_at timestamptz,
  p_sha256 text, p_pages jsonb
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE n integer; pg jsonb;
BEGIN
  IF p_pdf_id IS NULL OR p_object_id IS NULL OR p_object_version IS NULL OR p_object_updated_at IS NULL
      OR p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$'
      OR p_pages IS NULL OR jsonb_typeof(p_pages) <> 'array'
      OR octet_length(p_pages::text) > 1048576 THEN
    RAISE EXCEPTION 'Invalid PDF search index payload';
  END IF;
  IF jsonb_array_length(p_pages) NOT BETWEEN 1 AND 12 THEN
    RAISE EXCEPTION 'PDF search index page limit exceeded';
  END IF;
  FOR pg IN SELECT value FROM jsonb_array_elements(p_pages) LOOP
    IF jsonb_typeof(pg) <> 'array' THEN RAISE EXCEPTION 'Invalid page token array'; END IF;
    IF jsonb_array_length(pg) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'Invalid page token count'; END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(pg) token
      WHERE jsonb_typeof(token) <> 'string' OR length(token #>> '{}') NOT BETWEEN 1 AND 100
         OR (token #>> '{}') ~ '[[:space:][:cntrl:]]'
    ) THEN RAISE EXCEPTION 'Invalid page token'; END IF;
  END LOOP;

  UPDATE public.tftt_pdf_search_index i
    SET indexed_sha256 = p_sha256, page_tokens = p_pages, indexed_at = now(), reviewed_at = NULL
    FROM public.pdfs d, storage.objects o
    WHERE i.pdf_id = p_pdf_id AND d.id = i.pdf_id AND d.published IS TRUE
      AND d.publication_id = i.approved_publication_id
      AND d.file_path = i.approved_file_path AND d.page_count = jsonb_array_length(p_pages)
      AND o.bucket_id = 'pdfs' AND o.name = d.file_path
      AND o.id = i.approved_object_id AND o.id = p_object_id
      AND o.version = i.approved_object_version AND o.version = p_object_version
      AND o.updated_at = i.approved_object_updated_at AND o.updated_at = p_object_updated_at;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Edition is unapproved, unpublished, or changed'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.tftt_store_pdf_search_index(uuid,uuid,text,timestamptz,text,jsonb)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.tftt_store_pdf_search_index(uuid,uuid,text,timestamptz,text,jsonb) TO service_role;

-- Admin-only query. Returns IDs/page numbers only, never extracted tokens.
-- Future public search must call a bounded server handler and require reviewed=true.
CREATE FUNCTION public.tftt_match_pdf_search_pages(p_tokens text[], p_reviewed_only boolean DEFAULT true, p_limit integer DEFAULT 50)
RETURNS TABLE (pdf_id uuid, page_number integer)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF p_tokens IS NULL OR cardinality(p_tokens) NOT BETWEEN 1 AND 8
    OR p_reviewed_only IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
    OR EXISTS (SELECT 1 FROM unnest(p_tokens) t WHERE t IS NULL OR length(t) NOT BETWEEN 1 AND 100 OR t ~ '[[:space:][:cntrl:]]')
  THEN RAISE EXCEPTION 'Invalid PDF search query'; END IF;
  RETURN QUERY
    SELECT i.pdf_id, page.ord::integer
    FROM public.tftt_pdf_search_index i
    JOIN public.pdfs d ON d.id = i.pdf_id
      AND d.published IS TRUE AND d.publication_id = i.approved_publication_id
      AND d.file_path = i.approved_file_path
      AND d.page_count = jsonb_array_length(i.page_tokens)
    JOIN storage.objects o ON o.bucket_id = 'pdfs' AND o.name = d.file_path
      AND o.id = i.approved_object_id AND o.version = i.approved_object_version
      AND o.updated_at = i.approved_object_updated_at
    CROSS JOIN LATERAL jsonb_array_elements(i.page_tokens) WITH ORDINALITY AS page(tokens,ord)
    WHERE i.indexed_at IS NOT NULL AND (NOT p_reviewed_only OR i.reviewed_at IS NOT NULL)
      AND page.tokens ?& p_tokens
    ORDER BY i.pdf_id, page.ord LIMIT p_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.tftt_match_pdf_search_pages(text[],boolean,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.tftt_match_pdf_search_pages(text[],boolean,integer) TO service_role;

COMMENT ON TABLE public.tftt_pdf_search_index IS 'Service-only edition approval and page-token index. No public API or full raw PDF text. Version changes invalidate results.';
