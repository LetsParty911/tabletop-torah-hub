# TFTT Round 3 — weekly/public read reliability candidate (20 December 2026)

Status: isolated development candidate stacked on PR #304 (ce9dab60677e00d5bc5fa7d8dc4e038f3fe7bdd2). Production baseline remains b64f0ee8b0a6ac9a04f3b10e388d3dabaf720238. No merges, production publication, settings changes, migrations, analytics writes, PDF replacements, or Lovable AI calls.

## Reconciliation
- #299: remove only the public list of expected names and its disclosure. Existing compact expected-count/status and deadline remain; admin checklist logic is unchanged.
- #300: preserve lean paginated published index, concurrent-unpublish identity check and previous-edition fallback based on live rows. Adopt error classification, narrow cancellable retries and sanitized operational logging. Remove module-scoped pending catalogue requests and shared failure cooldowns rather than carrying the unsafe coalescing implementation into this branch. Remove unresolved I/O sharing in the date-pinned calendar and thumbnail inventory as well; retain existing resolved-data cache lifetimes and calendar identity. A delayed thumbnail error cannot overwrite a fresh successful listing or resurrect old inventory after admin invalidation.
- #301: bounded archive and reader lookup retries; schema fallback only for confirmed missing columns. Archive reads the full historical catalogue in stable ordered pages rather than accepting a potentially capped first response. Errors reject; true empty searches return zero. Individual metadata includes the published predicate and retains the defensive check. No change to direct PDF gates or links.
- #303: reuse advisory warnings at exactly 3,000,000 and 10,000,000 bytes, for both initial uploads and replacements. The warnings neither recompress nor block saving; earlier pre-existing upload handling is unchanged.
- #304: retain edition labels/counts, discovery, route-state isolation, filters, and navigation. Polling avoids overlapping reads and immediate redundant reads after recent SSR; rechecks on return to visible tab and every minute. No tracking changes.
- #300 snapshot SQL and its dependent recovery path are deliberately excluded. A cross-request snapshot cannot grant access to stale or withdrawn material. A durable last-known-good strategy remains a separate approval-gated design/migration; on exhausted live reads the error is surfaced rather than disguised as an empty catalogue or an authorized stale edition. The existing prior-edition fallback when the live query succeeds is retained.
- Sitemap/SEO changes are excluded until current schema and exact social/hydration problems are independently verified. No changes to security, VPN, country, Shabbos, maintenance or analytics middleware.

## Verification
Local isolated Vitest fixtures:
- Weekly: 6 suites, 77 tests passed; retry classification/cancellation, quota/auth no retry, fresh index/details, suspended/independent requests, failed-read isolation, live previous-edition fallback, unpublished rows, archive >1,000 published rows, legitimate zero vs errors, reader draft/error, optional thumbnail stall.
- Signup/homepage: 8 suites, 94 tests passed; hidden checklist names, preserved expected count, release polling, Round 2 component/navigation regressions.
- UX: 70 suites, 496 tests passed; archive empty state, thumbnail cache concurrency/invalidation, PDF paths and gates, bundle generation, reporting, admin upload and warning boundaries, other existing regressions.
- Additional targeted admin replacement-editor run: 24 passed including new replacement test; 23 overlap with UX suite. Unique total across configs: 668 tests, 84 suites. No authenticated production upload/replace was attempted.
- All fixtures use mock requests/data; these results do not establish actual Cloudflare cross-request behavior or mobile responsiveness.

## Remaining release gates
- Protected Vercel preview: verify authenticated access and confirm database isolation before interactive browsing or any writes. Need desktop, Android/iPhone, location-specific, PDF opening/printing, combined workflow, Back/scroll, analytics qualification/attribution, newsletter, redirects, maintenance/VPN/country/Shabbos, performance and bandwidth tests. Existing isolated tests cover portions, not live end-to-end verification.
- Round 3 durable recovery: independent security/withdrawal, reading rollover, failure-mode and migration/rollback review, then explicit owner approval before any production schema work.
- Folk 15.9 MB two-page PDF: metadata yielded three nearly equal Torah From Ashdod candidates from Vayigash, Mikeitz and Vayishlach; exact audited edition not established. Do not choose by size alone, replace anything, or claim optimization. Obtain audit record/source identity and compare a separate optimized copy with original text, font, render and print quality.
- SEO/social sharing: diagnose actual failures before changing sitemap or canonicals. Keep crawler gates in place.
- Final owner approval required before merging or production publication; this branch does not replace other PRs automatically.
