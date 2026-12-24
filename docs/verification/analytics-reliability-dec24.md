# TFTT analytics & visitor reliability — 2026-12-24 (owner review only)

Base: main 521f435f58b625337a4702d0befcdff040472fe7, inspected through GitHub. Live deployment equality has not been verified. No SQL writes, Lovable changes, production deploys or merges are authorized.

## Evidence, midnight–13:05 ET, qualified sessions
- 51 tagged Open PDF requests; 51 unique action UUIDs and 51 correlated HTTP 302 redirect rows. No recorded route errors.
- 26 embedded viewer events; none includes the Open PDF action UUID. Desktop 47 requests and 26 viewer events; mobile 4 requests and 0 viewer events.
- 26 desktop reader detail page views, 11 sessions; one mobile reader detail page view, one session. The detail page deliberately embeds only on desktop and records pdf_open on iframe load. The native viewer receives the redirect and is outside app JavaScript. Neither redirect nor iframe load proves a readable rendered PDF or a completed transfer.
- No download, download_served, print, packet preparation or add events in the raw canonical event window, including unqualified traffic. Legacy download_events and fsr_download_actions both contain zero rows in that time window. One my_table_open. Do NOT infer no one saved/printed from their native browser.
- Existing explicit Download PDF link is reader-detail-only; the collection uses direct Open PDF. Improve discoverability without replacing the native viewer or changing gates, storage, or published document bytes.

## Branch audit
- fix/pdf-delivery-critical-path-20261203 and feat/publication-pdf-activity: 0 commits ahead of main (141 and 648 behind respectively). Do not reapply.
- audit/pdf-legacy-reconciliation-1217: 2 ahead, 33 behind; admin reporting/evidence tests only. #297 corroborated redirects is closed; do not assume deployment.
- feature/my-shabbos-table: 1 ahead, 58 behind. Current main already includes selection ordering, sharing, packet generation, sticky review, search and list/card layout. Do not replace this with stale branch.
- analytics-accuracy-overhaul: 29 ahead, 1648 behind; broad historical divergence, not suitable to cherry-pick wholesale.
- codex/weekly-reliability-round3-dec20: 2 ahead, 27 behind; draft #305 covers catalogue recovery, not this project. #298 has prior Favorites/print-copy reporting; main contains the feature-adoption summary. Keep other branches intact.
 
## Candidate
- Keep direct Open PDF as the primary action; add a secondary Save or print options link to the existing reader in a separate tab so the collection stays open. New pdf_options_click reports options discovery only, not a download; allowlisted, sent immediately and separate from canonical open/qualification counters.
- Harden click correlation: crypto.getRandomValues fallback when secure randomUUID is unavailable, initialize visitor before session, reset stale anchor correlation, only tag same-origin PDF/download endpoints. If tagging fails, the original link continues and unkeyed intent is recorded. No new identifiers or cross-origin leakage.
- Preserve existing pdf_open, enrich future embedded events with edition, viewer_kind and evidence; no fabricated external viewer event.
- Make the My Table control more noticeable, explain the print packet, instrument existing section impression hook for visibility, record placement and correct post-add/import selection count. Report unique sessions exposed, adding, opening, opening with selections, and opening save/print options separately. Legacy exposure is unknown, not retroactively zero. Retain old event and packet counters. Existing report wording clarifies save requests versus completed saves.
- Vercel git.deploymentEnabled disables this specific review branch. Remove branch guard from any future merge candidate only by owner decision. Do not create PR or deploy.

## Test status
Local Node 24 isolated tests: 7/7 pass via node --test scripts/analytics-reliability.test.mjs. This tests pure helper code only, not browser UI or full framework build. Source retrieved by connector; git clone failed certificate/network checks and dependencies unavailable. Before approval run the full existing PDF and UX test suites with the frozen lockfile, plus mobile Safari/Android Chrome/WhatsApp/desktop via isolated environment with /api/events blocked or a dedicated test database. No test analytics to production. Confirm native open, 302, explicit download, failure handling, no double-counts, visibility, add/reorder/share, prepare/save intent, and empty state. Native save and print completion are not observable.
