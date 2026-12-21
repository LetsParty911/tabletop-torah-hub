# Round 2 reader experience — verification and handoff

**Status:** isolated candidate, not approved for release. Base `b64f0ee8b0a6ac9a04f3b10e388d3dabaf720238` (merged #302). The owner authorized implementation on an isolated development branch only; explicit approval is required for any merge, production publication or database migration.

## Baseline and overlapping work

- GitHub main independently matched the specified #302 merge. Production `/api/site-version` returned build `mxwh8frx`, tracking release `tftt-tracking-pr19-20261011`, tracking anchor `25b04acccd222bc288fd76d39ac5447e80bdeec1`. An audit-bot HTTP GET of homepage showed the Vayigash 5787 fallback and Vayechi announcement. Supabase published rows independently confirmed 37 Vayigash 5787 selections and no Vayechi 5787 selections.
- #299 (public checklist) and #300 (weekly reliability) are open, unmerged, report conflicting with main; both overlap homepage files. #301 is a draft stacked on #300; #303 is a separate mergeable draft based on post-#302 main. All five prior PR head commits reported successful Vercel checks; these are not proof of release or runtime safety. Keep the existing fixes separate and reconcile three-way diffs after owner approval. Do not apply #300's migration. #303 source confirms decimal 3,000,000 and 10,000,000 byte advisory thresholds; full admin workflow still needs validation.
- Vercel project dashboard returned “Something went wrong”; Lovable dashboard remained loading. No Lovable prompts or settings changes. Production build marker checked independently; authenticated Lovable synchronization and preview isolation not confirmed.

## Implemented candidate

- Actual published edition year from available resource metadata, on both live and fallback collections; no fabricated year for mixed/unknown metadata. Label archive and year-collection counts with their actual selected scope. Retain existing count logic and published-only server reads. Protect the first render across route updates from pairing previous PDFs with a new heading.
- Keep actual cards and established editorial order; compact hero and auxiliary controls, remove redundant personalization announcement while retaining feature access, move ready-made selections and release countdown below the actual publication list. Retain audience/filter controls, weekly signup and release messaging.
- Promote actual canonical Illustrated Parsha issue as primary link (including correctly labeled fallback), retain available one-page recommendation when distinct; no repeated publication cards or tracking changes.
- Separate reviewed weekly discovery cohort of independent publications; deterministic rotation keyed to the actual displayed edition and canonical series IDs. Place one shortcut in its existing additional-publications group, not a duplicated card. Hide when filtered out or the edition cannot supply the selected issue; retain original editorial ranking and existing Hidden Gem rotation. Zero new runtime catalogue/analytics queries.
- Keep same-tab homepage entry-specific audience, length, type, publication, guide, favorites, expanded filters and scroll position on publication returns. Explicit reader Back uses original history only if a saved same-tab snapshot is available; fall back to validated edition-filter link. Browser storage unavailable: direct links continue to work. Reset stale filters on new edition. Archive/edition filters remain URL-based, and router scroll restoration remains enabled. No cross-device persistence or consent mechanism.

## Reviewed qualified engagement (read-only)

Window starts December 13, 2026 12:00 AM ET; query completed December 20 ET. Joined `analytics_events.session_id` to distinct sessions with `analytics_sessions_classified.counts_as_qualified_visitor=true`; counted distinct event `visitor_id` for `event_name='publication_click'` and `metadata.action='open_pdf'`, grouped by PDF ID then joined to the published Vayigash 5787 rows. Counts denote deliberate PDF opening visitors, not confirmed redirects, downloads, reading completion, or per-impression conversion. Not a cumulative all-time ranking. Existing qualified classification was used without altering definitions.

| Series (published Vayigash 5787) | Distinct qualified opening visitors |
|---|---:|
| Gibor HaChayil | 0 |
| Parsha Inspiration in Poetry | 1 |
| Peninei Mechkerei Eretz | 2 |
| The Parsha in Rhyme | 1 |
| Timely Torah Insights | 1 |
| Zichron Avinoam | 1 |
| The Illustrated Parsha (reference) | 31 |

Verified six series IDs through published PDF metadata and the `publications` table. Alphabetical editorial rotation, not ordering by clicks. Review this cohort again after future release weeks; evidence is a single-week snapshot, not proof of long-term underexposure.

## Verification executed

- Original isolated homepage/Shabbos Table baseline: 41 passing tests.
- Candidate full `vitest.signup.config.ts`: 94 passed / 8 suites; `vitest.weekly.config.ts`: 45 passed / 5 suites; `vitest.ux.config.ts`: 491 passed / 70 suites. Total 630 passed / 83 suites. Tests include mocked transitions, fallback/live counts, multi-page Illustrated priority, fixed rotations, restore/clear filters, same-tab scroll callback, archive zero-results recovery, PDF routes, PDF action correlation, favorites, My Shabbos Table, analytics/reporting, routing, and isolated admin upload cases. They do not prove physical-browser behavior or production permission isolation.
- `npm run build`: exit 0. No deployment called. `npm ci` failed on pre-existing package-lock mismatch (Lovable config 2.26.5 locked vs 2.28.0 declared); existing dependencies were installed locally with `--no-package-lock --ignore-scripts` and no dependency files were modified. Test runner resolved Vitest 5.1.2, not an exact frozen dependency replay. TypeScript full check failed with 100 diagnostics on both baseline and candidate (same normalized diagnostics; framework API types, etc.); no added diagnostics in the initial candidate comparison. CI uses the existing frozen Bun lockfile.
- Local visual QA fixture HTML generated for baseline and candidate from real homepage component with mocked 37-PDF edition, no production credentials. Full viewport measurements were blocked: the local Chromium binary is absent and the official Playwright browser installation CDN returned access denial. Do not claim actual mobile layout or physical browser tests passed.
- Production reads were HTTP GETs using an audit-bot UA explicitly matching the existing automated-agent classifier. No human-qualification definitions, API gates, PDF delivery, tracking links, schema, auth, settings, storage, document binaries or production release changed.

## Remaining approval gates / checklist

- [x] Verified base and PR statuses; local implementation against actual repo, tested and built.
- [ ] Verify protected Vercel preview runtime and preview-to-production database isolation. Browser-test mobile Android/iPhone and desktop with audit-classified or isolated traffic; verify physical scrolling, returning from a publication, printing, table combined PDFs, newsletter/redirects/short links, maintenance, geography/VPN, Shabbos closure, auth, performance and bandwidth. Do not test mutations against production.
- [ ] Round 3: reconcile and test #299, #300, #301, #303; identify actual 15.9 MB two-page PDF from verified metadata and optimize only an authorized separate copy, independently compare print/font/text/size; no replacement. Investigate specific SEO hydration/social-preview issues without changing crawler security.
- [ ] Confirm authenticated Lovable publication/synchronization and Vercel dashboard state.
- [ ] Owner review of isolated candidate; separate explicit approval for merge, production publication and any production migration or PDF replacement. No production action performed.
