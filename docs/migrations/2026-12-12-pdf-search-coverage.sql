-- External torah-by-the-table database only.
-- Read-only coverage using the same source identity and review conditions as
-- tftt_match_pdf_search_english_v2. No existing privileges or data are changed.
CREATE FUNCTION public.tftt_pdf_search_pilot_coverage(p_pdf_ids uuid[])
RETURNS TABLE(pdf_id uuid, page_count integer)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
 IF p_pdf_ids IS NULL OR cardinality(p_pdf_ids) NOT BETWEEN 1 AND 50
 OR EXISTS (SELECT 1 FROM unnest(p_pdf_ids) id WHERE id IS NULL)
 THEN RAISE EXCEPTION 'Invalid PDF search coverage request'; END IF;
 RETURN QUERY
 SELECT v.pdf_id, d.page_count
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
 WHERE v.reviewed_at IS NOT NULL AND v.pdf_id=ANY(p_pdf_ids)
 ORDER BY v.pdf_id;
END;
$$;
REVOKE ALL ON FUNCTION public.tftt_pdf_search_pilot_coverage(uuid[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.tftt_pdf_search_pilot_coverage(uuid[]) TO service_role;
