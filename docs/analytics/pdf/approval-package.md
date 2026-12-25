# PDF analytics remediation: approval package (2026-12-24)

**Status: not ready to deploy.** Code repairs are tested on a branch. The database reconciliation, live device tests and dashboard screenshots are still open. Nothing was merged, deployed or written to any database.

## Branches
- `claude/pdf-analytics-remediation-dec24`, from `main` `18b1c5ae`: repairs, plus the earlier Dec 24 reliability commit `266a3880` with its visual changes removed.
- `claude/pdf-print-discovery-prototype`: the same repairs plus the card link "Save or print options", a more prominent My Shabbos Table button and one explanatory line. Design review only.
- `internal-tftt-analytics-reliability-dec24`: untouched.
- Both new branches have Vercel auto-deploy disabled in `vercel.json`; remove those two lines before any merge.

## Draft `ec8cbfb9`
Not on GitHub (no branch or pull request contains it), so it is **unreviewed**: `pdf-delivery-stages.ts`, `PdfDeliveryStages.tsx`, `middle-click.ts`, its logging and wording changes, and `docs/pdf-download-analytics/audit-2026-12-24.md`. The middle-click and logging fixes here were written independently; merging both would duplicate them.

## Verification of Lovable's assessment (code at `main` 18b1c5ae)
| Claim | Finding |
|---|---|
| Event triggers (section 1) | Confirmed in code |
| Clicks and viewer loads measure different actions | Confirmed. It explains why the totals need not match |
| 204:204 shows one-to-one recording | **Unverified**: equal totals are not matched rows |
| 23.5% and 26.5% reflect desktop share of visits | Unverified; not a valid ratio |
| Phones never emit `pdf_open` | Confirmed below 768px; wider phones in landscape can |
| Catalogue PDFs come from Supabase Storage, not R2 | Confirmed in code; deployed configuration not inspected |
| WhatsApp UA filter could drop readers | Code risk confirmed; real-device impact unverified. Repaired |
| `/preview/i` too broad | Unverified: no human UA containing it was identified. Left as is |
| Cookie mismatch moves requests to anonymous counts | Confirmed. Intentional security check, left as is |
| 250 ms fallback can cut off writes | Partially confirmed: only if no `waitUntil` exists. The build targets Cloudflare and the code has Cloudflare and Vercel hooks. No change |
| Silent `download_served` failure | Confirmed. Repaired (logged) |
| Only `session_start` retries | Confirmed. Clicks and downloads now retry, but only when the fetch fallback fails; a beacon reports nothing back |
| Middle-click not tracked on `main` | Confirmed. Repaired |
| Right-click / long-press not tracked | Confirmed. Still not counted as a request; lands in anonymous direct counts |
| Download button only on reader page | Confirmed |

### Found beyond Lovable's assessment
- A clicked link kept its action ID and visitor ID, so "open in new tab" reused it (the repeat was silently ignored) and "copy link" carried the visitor ID. Repaired.
- The returning-reader report counted automatic viewer loads and ignored Open PDF requests. Repaired.
- CUBOT-brand Android phones matched the `bot` filter. Repaired.

## Reconciliation and the unmatched download
**Not done:** no database access from this session. Run `reconcile-dec17-dec24.sql` (tested against synthetic rows in an in-memory Postgres, not against the real schema) and `direct-routes-cloud.sql`.

Cause of the missing `download_served`: **unknown**. Candidates: cancelled by a quick second tap (row 19 shows the gap), cookie mismatch, route failure (row 19 shows it), refused write, automation or internal filter.

## Historical visitor counts
The WhatsApp rule may have dropped readers whose browser names WhatsApp. Meta documents the preview fetcher as `WhatsApp/<version> A|I|N` ([link previews](https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews/)). Dropped events were never stored, so no corrected figure can be produced. The short-link handler already had an exception for this case; the other endpoints did not.

## Tests
| Check | Result |
|---|---|
| `vitest --config vitest.ux.config.ts` | 635 passed (85 files); `main` baseline 614 |
| `node --test scripts/analytics-reliability.test.mjs` | 7 passed |
| `tsc --noEmit` | 99 errors, same per-file counts as `main` |
| `vite build` | Succeeds (Cloudflare module preset) |
| Other vitest configs, lint | Not run |

The earlier reliability commit failed one existing test (a collection card must show only Open PDF). The card link therefore stays on the prototype branch.

## Browser and device matrix
| Case | Automated | Real device |
|---|---|---|
| iOS Safari, Android WebView, Facebook, Instagram, WhatsApp-named UA kept | Unit | Not run |
| WhatsApp, Meta, Google, Telegram, Skype crawlers excluded | Unit | Not run |
| Middle-click recorded once; link cleaned before context menu | Unit (handlers) | Not run |
| WhatsApp to Safari / Chrome handoff, long-press, external viewer | No | Not run |
| Vercel preview and Cloudflare runtime behaviour | Existing `waitUntil` unit tests | Not run |

For device tests use an isolated environment or a marked internal device, so production analytics stay clean.

## Download and print visibility (recommendation)
Keep Open PDF as the one main button on cards. The extra card link makes every phone card taller, which works against this week's compact two-column grid. Try My Shabbos Table visibility first and measure it (the new section-impression event), then decide. No C2-C design material was checked.

## Security, privacy, performance, cost
No change to access gates, cookie verification or storage. No new identifiers or fingerprinting; fewer visitor IDs left in copied links. The narrower crawler rule lets a browser-shaped UA naming WhatsApp be recorded; report-time qualification still applies, and `isAutomatedAgent` is also used by the VPN module (monitor mode). At most one extra request on a failed delivery. No paid services. The repository is public.

## Register
| # | Item | State |
|---|---|---|
| 1 | Run both SQL files; record results | Open |
| 2 | Obtain `ec8cbfb9` (push from Lovable) and reconcile | Open |
| 3 | Real-device tests | Open |
| 4 | Before/after dashboard screenshots | Open (needs admin sign-in) |
| 5 | Confirm live host and storage settings | Open |
| 6 | "Used Torah" includes automatic loads | Owner decision |
| 7 | Terminology: only the misleading labels were changed; not every requested label was added or every admin screen and query reviewed | Open |

## Owner approval checklist
- [ ] Reconciliation reviewed
- [ ] Returning-report definition change accepted
- [ ] WhatsApp/CUBOT filter change accepted
- [ ] `ec8cbfb9` overlap resolved
- [ ] Device tests passed
- [ ] Vercel branch guards removed
- [ ] Merge and publish approved
