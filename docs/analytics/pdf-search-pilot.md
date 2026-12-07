# Protected full-text search pilot (issue #238)

## Scope
Eight published Miketz 5787 TFTT-owned PDFs were matched to their storage objects and recorded page counts and sizes on December 7, 2026. This read-only pilot downloads those exact public files, parses embedded text using Poppler, tests normalized page-level token matching, and reports quality counts. It does not use OCR, AI APIs, credentials, database writes, public indexing, or retain text/artifacts. It never retrieves other publications. Temporary directories are removed on completion. The CI job is not a deployment.

## Review gate
A successful job proves the extraction workflow ran, not the quality of all Hebrew or English text. Each text candidate needs visual/source comparison, especially Hebrew reading direction and font maps; inadequate-text pages are held for a later OCR review. Fixed probes report matched-edition counts, not expected source quotations. No raw PDF text or excerpts in public GitHub logs.

## Persistent index (not applied)
After the pilot, create a new service-only index, separately from public.pdfs, with a PDF ID, content-version/hash, page number, normalized tokens and index state. Use a separate restricted relation with RLS and no anon/authenticated grants (or a non-exposed private schema), an authorized server-side ingestion path, a bounded search endpoint returning only IDs/pages and existing public metadata, and an explicit publication-rights allowlist. Enforce published status and content version at search time; reindex replacements, remove unpublished/withdrawn entries, measure coverage and verify authorization with anonymous/authenticated/service tests. Do not populate public.pdfs.article_text: current published rows are publicly readable. Review third-party rights before indexing their editions. No security changes or production index are part of this patch.

Metadata search remains unchanged; do not advertise full-text search until production verification and coverage reporting.
