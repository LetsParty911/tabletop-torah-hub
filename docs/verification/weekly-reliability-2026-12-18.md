# December 18 2026 — weekly collection reliability candidate

**Draft only.** No production release, migration, maintenance change, security
change, or Lovable credit use is authorized by this document.

## Baseline and incident evidence

- GitHub main and Vercel production-target deployment
  `dpl_EuGQLe25c7F8EsRZe1njCLq85qTg`: `1076bc706964bf66cce62ceba137b3b7bf3f3b9e`.
- Public `/api/site-version` returned HTTP 200, build ID `mxruv0ev`,
  private/no-store. It returns a build marker, not the public host's Git SHA.
  Vercel lists only its own domains, so public production commit and deployment
  must be independently confirmed before a release.
- External project `kwdeyzumetmjcvtbqnzl` ACTIVE_HEALTHY; read-only SQL
  confirmed 35 published Vayigash 5787 PDFs (587 published across the library).
- Vercel runtime logs for 11:10–11:30 UTC returned no entries. Supabase logs
  10:50–11:40 UTC recorded 60 PostgREST timeout-related entries, including 49
  exact “Warp server error: Thread killed by timeout manager” records.
  Edge log search for HTTP 5xx in 11:10–11:30 UTC returned zero matches.
  These logs do not identify a unique visitor request or establish the cause.
  Timeout-manager messages may represent connection lifecycle or a request;
  more request-level correlation is required. No attribution to Israel,
  WhatsApp, VPN, sitemap, or specific provider is established.
- Live schema shows pdfs.created_at default now(), week_of date, no updated_at.
  Sitemap now reads one paginated published projection, derives dates from
  created_at (insertion, not subsequent modification), never from reading date.

## Candidate design

- Three bounded attempts per live catalogue projection, per-attempt abort,
  jitter, 6.5s per-projection budget, short transient circuit cooldown and
  single-flight keyed by source/projection/exact IDs. Authorization, quota,
  schema and unknown errors are not retried as transient. Only explicit
  missing-column errors permit a legacy projection. SDK retry disabled when
  available. Index, displayed details, archive and validation paths separate.
- Optional inventory, publisher ordering, canonical publisher metadata,
  expected titles, announcement, count, progress and Hidden Gem have deadlines;
  they cannot indefinitely hold a valid collection.
- Fresh SSR is not immediately re-fetched; visible/resumed tabs retain checks
  with staggered 60–70s intervals and one in-flight browser collection request.
- Snapshot is a durable transactionally maintained **published-only projection**,
  not cached browser/server memory. It is populated by a successful database
  snapshot at migration and updated in the same transaction as every publication
  change. The separate table is not directly readable by anon/authenticated.
  Fallback is only for transient primary failures, with verified reading/year,
  a fresh exact-ID published/identity read against the authoritative table,
  and fresh persistent maintenance checks before/after recovery. An actual
  total DB outage, unverifiable status, authorization, quota or schema denial
  fails closed. There is no offline metadata/PDF cache. Existing PDF routes
  retain their checks. Archived editions retain their actual key/year label.
- Structured operational logs include categorical event/stage/error/attempt,
  timestamp, build, request ID (edge or generated), browser/device category and
  country when available. No raw user agent, IP, cookies, URLs, credentials or
  visitor ID. Browser transport reporting is best-effort via a limited
  server function; it cannot guarantee delivery during total network loss.
  No visitor/PDF analytics event types or database analytics tables changed.
  Platform log retention/alerts remain an operational follow-up.

## Verification

Local dependencies installed using npm without writing either manifest or
lockfile because baseline npm ci failed (existing package lock mismatches
Lovable Vite config version). All unit tests and build are offline/mocked,
not production tests. Vitest baseline: 44 weekly + 37 homepage; candidate:
71 weekly + 37 homepage + 75 selected archive/PDF/analytics/seasonal/sitemap
regressions. Isolated PGlite migration harness tested backfill,
publish/withdraw, metadata/identity updates, transaction rollback, restricted
grants, delete and truncate. Actual Supabase staging migration has not run.
Baseline and candidate tsc both report pre-existing route server type errors
with dynamically resolved npm dependencies; build was separately successful.
No device or network access is claimed by these unit tests.

Re-run:
```
bunx vitest run --config vitest.weekly.config.ts
bunx vitest run --config vitest.signup.config.ts src/tests/homepage.smoke.test.tsx
bunx vitest run --config vitest.ux.config.ts src/lib/sitemap-lastmod.test.ts src/lib/seasonal-homepage.test.ts src/lib/pdf-download-route.test.ts src/lib/pdf-access.test.ts src/lib/pdf-middleware-timing.test.ts src/tests/archive.empty-state.test.tsx src/lib/open-pdf-clicks.test.ts src/lib/pdf-reporting.test.ts src/routes/api/-events.bundle.test.ts src/lib/download-served.test.ts src/components/DownloadToPrintButton.test.tsx
bun run build
# Install @electric-sql/pglite in an isolated temporary directory, point PGLITE_MODULE at its dist/index.js:
PGLITE_MODULE=/tmp/isolated/node_modules/@electric-sql/pglite/dist/index.js node tools/test-weekly-catalogue-snapshot.mjs supabase_weekly_catalogue_snapshot_migration.sql
```

## Release gates and rollback

- No production writes. The SQL is a proposal for the **external** project,
  not Lovable Cloud. Apply to disposable staging first, verify equality
  against pdfs incl. all published metadata, compare permissions and trigger
  behavior, estimate write lock/backfill and publication mutation costs.
- Confirm actual public host deployment SHA, actual automated Shabbos closure
  independent of maintenance (no separate repository or external pg_cron match),
  end-to-end preview with isolated DB, controlled failure injection,
  physical iPhone Safari/WhatsApp, Android Chrome, desktop Chrome/Safari,
  actual Israeli/US networks, slow mobile, cold starts/reloads, PDFs and
  printing and classified analytics. User approval is required before
  applying the migration or deploying production.
- Rollback: stop/revert the candidate application on the **actual production
  host** to the verified prior release (preserve other approved changes;
  Vercel rollback candidate dpl_EuGQLe25c7F8EsRZe1njCLq85qTg is Vercel only).
  If migration had been applied, leave the mirror in place until all instances
  run the old code, then after explicit separate migration rollback approval:
  ```sql
  BEGIN;
  DROP TRIGGER IF EXISTS sync_weekly_catalogue_snapshot_rows ON public.pdfs;
  DROP TRIGGER IF EXISTS sync_weekly_catalogue_snapshot_truncate ON public.pdfs;
  DROP FUNCTION IF EXISTS public.sync_weekly_catalogue_snapshot();
  DROP TABLE IF EXISTS public.weekly_catalogue_snapshot;
  COMMIT;
  ```
  This drops only the auxiliary copy and triggers, never publications,
  storage, settings, or analytics. Do not automatically roll back unrelated
  pending PR #298 (analytics/links) or PR #299 (expected publication UI).
