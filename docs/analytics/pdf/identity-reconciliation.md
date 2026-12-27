# PDF action identity and reconciliation

Owner-review candidate; do not merge or publish without approval.

- A generic publication selection is not an Open PDF action. The explicit
  request is `publication_click` with `metadata.action = 'open_pdf'`.
- The PDF href now uses the identity of the **same queued analytics event**,
  instead of reading visitor/session storage independently before tracking.
  Repeated download taps retain the first action's complete correlated URL.
  Native navigation is unchanged if analytics is unavailable. There are no
  server authorization, maintenance, storage, PDF, or schema changes.
- Run `qualified-open-reconciliation.sql` read-only. Pair on action ID,
  publication, visitor and session, not timestamp ordering. Browser clocks
  and insertion order differ. Historical session mismatches are separate
  diagnostic evidence, not additional visitors or confirmed transfers.
- `pdf_open` is an automatic embedded frame load (normally desktop-sized);
  mobile Open PDF requests use native viewers and do not necessarily emit it.
  Do not calculate an opening success rate using this counter.
- When investigating delivery, use existing storage edge logs limited to
  the corresponding public object path and narrow time interval. Distinguish
  HEAD from GET, and inspect 200/206 status, PDF MIME type and response
  content-length/range. This is storage-side evidence, not a confirmed
  completed transfer, render or person-level match. Never sum range
  requests as additional readers/downloads or expose identity parameters.
- Native-viewer rendering, printing and saving remain unobservable by the
  site. An opt-in instrumented reader would require separate approval; do not
  change native routing or add proxy traffic merely to improve counts.

## Verification before release

Existing and new isolated tests; real iOS Safari, Android Chrome, in-app
browser handoff, desktop preview, and repeat download tests with no production
analytics writes. Verify dashboard and supplied SQL; confirm a deployed build
marker only after separately approved release. Branch-specific Vercel deployment
is disabled intentionally; no production changes authorized.
