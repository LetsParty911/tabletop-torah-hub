# PDF reporting release-blocker audit — December 3, 2026

## Recommendation

**Do not publish yet.** The two confirmed counting/CI blockers are corrected and
verified locally. The completed deep security review has 15 unresolved warnings,
including confirmed actionable issues outside this targeted correction. Those
need scoped remediation or explicit owner risk acceptance before release approval.
No publishing, database writes/migrations, DNS, hosting, credentials, maintenance,
subscription logic, public delivery, design or publication-order changes were made.

## Exact correction

- Private reports fetch related download evidence by action ID and session in
  batches, with pagination and no time cutoff, after existing admin authorization.
- Attribution is resolved globally before counting window rows. The earliest
  recorded evidence instant owns an action, matching `fsr_download_action_evidence`.
  Explicit client requests determine action kind. IDs collapse delayed redirects
  and retries across sessions and periods. Ambiguous historical redirects remain
  audit-only; separate legacy clicks retain separate identities.
- No raw event, timestamp, metadata or Used Torah rule is rewritten. The projection
  is server-owned, separate from client analytics metadata. Query failure stops
  the report rather than silently reverting to window-local double counting.
- Main reports, comparisons, daily/weekly reports, since-last, health and visitor
  investigation use the same attribution. Visitor projection retains event IDs.
- Historical matching uses sorted context buckets and binary search instead of
  a quadratic full scan for each redirect.
- The UX allowlist now includes all formerly omitted PDF suites. CI emits JSON,
  verifies every required suite ran, and rejects absent, empty, failed or skipped
  required tests. Workflow path filters include its config and guard changes.

## Database consistency (read-only)

Inspected the existing external views and all 1,612 raw download/redirect records:
1,241 evidence rows, of which 1,173 are counted by the existing action view and
68 are `possible_legacy_overlap`. There are 729 legacy-client rows and 512 tagged
evidence rows. The corrected projection had **zero count/date mismatches across
all 512 tagged rows and zero count mismatches across all 729 legacy rows**.
Both views denied anonymous reads (401, zero rows). No view or raw record changed.

This is parity of action evidence, not a claim that the SQL action count equals
the human-qualified headline: the existing report additionally retains its own
human-session and identified-visitor exclusions. Additivity holds when using the
same qualifying evidence and half-open windows. Different classification windows
or later-arriving evidence can legitimately change historical qualified totals.
The earliest-evidence rule is deterministic for a fixed dataset, not a promise
that late-arriving earlier records never revise historical attribution.

## Performance

Measured locally with real download evidence and 21-run medians. Full canonical
event counts were approximately 10,088 / 43,556 / 119,661 for 7 / 30 / 90 days.

| Window | Download evidence | Previous match ms | Corrected match ms | Global attribution + summary ms |
| --- | ---: | ---: | ---: | ---: |
| 7 days | 17 | 0.014 | 0.013 | 1.663 |
| 30 days | 153 | 0.081 | 0.058 | 1.607 |
| 90 days | 1,612 | 0.509 | 0.532 | 3.852 |

The small 90-day difference is negligible; the adversarial 20,000-row same-context
benchmark improved from 160.518 ms to 7.268 ms (about 22× faster).

Actual added private context reads: 7 days, 2 requests / 0.971 s; 30 days,
3 requests / 0.369 s; 90 days, 15 requests / 2.970 s. These are single remote
samples, not guarantees; cold network effects explain the non-monotonic timings.
The correction deliberately trades extra private-report reads for correctness.
It adds **no work to homepage, public PDF delivery or analytics ingestion**.

## Verification

- Boundary tests cover Eastern midnight, Sunday, month end, spring DST gap,
  repeated autumn hour, delayed redirects across sessions, repeated legitimate
  clicks, retries, ambiguous historical matching, actual calendar-month windows
  and arbitrary custom subdivisions. All use concrete independent expected counts.
- Required-suite guard tested and separately exercised with missing/skipped JSON.
- Final full UX **380 tests / 58 files passed**, including all required suites
  and boundary integration; signup 62, weekly 42, tracking 83, country 86 and
  trusted VPN 22 passed (675 passing executions across these runs; some overlap).
  The final JSON coverage guard confirmed all four required PDF suites ran with
  no missing or skipped tests. Separate missing/skipped JSON fixtures were rejected.
- Automatic compilation reported `build OK`; no manual build or standalone
  TypeScript command was run because the managed harness owns compilation checks.
  A separate standalone TypeScript result is therefore not claimed.
- Signed-in real-data admin: Today, Last 7 Days and 30 Days loaded without observed
  report alerts/page errors; eight originals readership rows rendered. Initial
  admin check hit a transient timeout; fresh retries loaded in 5.11 seconds.
- Desktop 1280×1800 and mobile 390×844: all eight actual original covers loaded in
  unchanged order, no horizontal overflow; screenshots reviewed. No synthetic
  human actions or production analytics records were intentionally written.
- Final basic security recheck passed. Deep scan completed against pre-correction
  commit `87d49712`; it does not certify the unsaved correction itself.

## Deep-security concerns (existing; not silently dismissed)

15 warnings remain: five CSV formula-export sinks (VPN, counted PDF, publication
activity, PDF clicks, subscribers); unverified subscriber reactivation; fingerprint
session overwrite; chosen-IP VPN diagnostics; two admin upload validation gaps;
withdrawn PDFs and audio remaining available; unsigned download attribution;
public image debug stacks; falsifiable audio engagement. The review confirms
several actionable weaknesses but qualifies scanner claims: no demonstrated
private analytics disclosure from downloads, admin uploads remain admin-only,
VPN diagnostics target a fixed host, and spreadsheet impact requires opening an
export. None of these mechanisms was introduced by this targeted correction.

## Rollback and release boundary

All corrections are code-only. Before publishing they can be reversed by restoring
only the changed reporting/CI files from the preceding revision; raw analytics and
views require no rollback. Reversing attribution reintroduces the known boundary
double-counting bug. Existing public production remains at its previous release.