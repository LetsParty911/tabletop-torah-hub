# TFTT PDF Analytics Metric Dictionary

Version 1 (2026-12-24, proposed; definitions marked **[branch]** apply only once the remediation branch is released).
Reporting assistants (ChatGPT, Claude, Darka and others): use these names and limits. Never call a redirect a rendered PDF or a finished download. Never divide automatic viewer loads by opening requests.

## Rules that apply to every metric
- **Stores:** canonical rows are `public.analytics_events` (analytics project). Anonymous direct counts are `public.pdf_direct_route_daily` (Lovable Cloud). Video data is separate.
- **Time zone:** America/New_York.
- **Deduplication:** unique `event_id` (retries collapse). Pair client and server rows by `metadata.action_id` plus `publication_id`.
- **Human qualification:** dashboards apply `classifySessions` (`src/lib/human-sessions.ts`) at report time. The SQL here does not: it only drops marked-internal rows. Always say which one a number uses.
- **Visitor:** a browser ID, not a person.

## Metrics

| Metric | Meaning and event | Trigger (file, function) | Proves / does not prove | Limits and denominator |
|---|---|---|---|---|
| PDF opening requests | A reader asked to open. `publication_click`, `metadata.action='open_pdf'` | Click on Open PDF, cover or shortcut; middle-click **[branch]** (`DownloadToPrintButton.tsx` `recordPdfAction`) | Intent. Not that anything loaded | Misses right-click and long-press opens. Per qualified visit |
| Unique visitors requesting PDFs | Distinct `visitor_id` among the above | Same | Browsers, not people | Denominator: qualified visitors in the same window |
| Successful PDF redirects | `pdf_route_result`, `http_status=302` | `view.$id.pdf.tsx` GET, `recordPdfRouteOutcome` | The app sent the browser to the file. Not delivery, rendering or reading | Needs a valid action ID and matching cookie. Denominator: opening requests, matched by action |
| Failed PDF routes | `pdf_route_result`, 404 or 500 | Same | The app refused or failed | Storage/CDN failures after a 302 are invisible. `storage_state`/`storage_reason` say what the check before the redirect found (see download-tracking.md) |
| Automatic desktop viewer loads | `pdf_open` | iframe `onLoad` on `/view/$id` at 768px and wider, once per PDF per page (`view.$id.tsx` `trackCanonicalPdfOpen`) | A frame finished loading (an error page also counts). Not a choice by the reader | Denominator: desktop/tablet reader-page views only |
| Download button clicks | `download` | Download PDF on the reader page | Intent | Button exists only on `/view/$id` |
| Download redirects issued | `download_served`, `event_id = served-<action>` | `view.$id.download.tsx` `recordDownloadServed` | Redirect with a filename was issued. Not a saved file | Denominator: download clicks, matched by action |
| Failed download routes | `download_route_failed` | `recordDownloadRouteFailure` | Route refused or failed | Correlated requests only |
| Anonymous direct PDF requests | `request_class='direct'` | `writeDirectRoute` | A request with no tracking parameters | Daily counts, no visitor. Never add to visitor totals |
| Unverified browser handoffs | `request_class='unverified_link'` | Same, when parameters fail validation | Tagged link without the matching cookie | Also includes blocked cookies and forged values; not all are handoffs |
| Combined PDFs prepared / ready / opened | `my_table_pdf`, `action` = prepare / ready / open (also failed, save) | My Shabbos Table; count distinct `attempt_id` | `ready`: the file was assembled in the browser. open/save are button requests | Denominator: prepared attempts. Printing is invisible |
| Unknown outcomes | Opening requests with no route result | Derived (SQL row 10) | Nothing | Causes: event kept but request cancelled, cookie mismatch, automation filter, failed write |

## Never observable
Native-viewer saves, printing, iOS Share actions, cached or bookmarked storage URLs, and whether anyone read anything.

## Definition changes **[branch]**
1. "Reached a PDF" is shown as "Redirect or viewer load". Same calculation.
2. "PDF viewer loads" is shown as "Automatic desktop viewer loads". Same calculation.
3. Returning-reader report "access" now means an Open PDF request or a download click. Before, it meant a download click or an automatic viewer load. It is recomputed from raw rows, so past periods shown after release change too. No stored data changes.
4. Automation filter: only a User-Agent beginning `WhatsApp/` is treated as the preview fetcher, and CUBOT phones are no longer read as bots. Applies from release onward; past events that were dropped cannot be recovered.

Unchanged, for owner review: "Used Torah" still includes automatic viewer loads.

## Canonical SQL (read-only)
`reconcile-dec17-dec24.sql` and `direct-routes-cloud.sql` sit beside this file. For any daily, Thursday-to-Thursday or weekly collection report, edit only the `w(day, lo, hi)` rows: one row per period, `lo` inclusive, `hi` exclusive, with the `-05` offset (`-04` in daylight time). The collection week in the dashboard is derived from uploads, so use its printed start and end times.
