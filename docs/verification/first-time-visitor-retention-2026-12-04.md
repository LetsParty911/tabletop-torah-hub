# First-time visitor retention preview QA — 2026-12-04

Scope: local preview only. No publication, migrations, edge functions, live settings, subscriber export/email, PDF route changes, security changes, or analytics-schema/semantics changes. The pending release hold and security findings remain unchanged.

## Baseline and resulting mobile measurements

Chromium, 844 CSS px viewport height, local preview. Timings are single-run development measurements, not production claims or causal evidence.

| Viewport | Homepage response end before/after | Load before/after | First direct PDF before/after | Taps before/after | Horizontal overflow |
| --- | --- | --- | --- | --- | --- |
| 360 px | 1285 / 1856 ms | 1592 / 2211 ms | y=546 / 681 | 1 / 1 | 0 / 0 px |
| 390 px | 861 / 961 ms | 1145 / 1632 ms | y=530 / 665 | 1 / 1 | 0 / 0 px |
| 430 px | 795 / 890 ms | 1092 / 1224 ms | y=530 / 665 | 1 / 1 | 0 / 0 px |

At 390 px, the publication landing became readable in 1893 ms before and 1748 ms after. The actual one-page PDF returned HTTP 200, `%PDF-`, 527,800 bytes; its measured new-tab open was 208 ms before and 199 ms after. These values vary with local development load.

The baseline already had one-tap PDF access and no mobile overflow or undersized above-fold homepage controls. Demonstrated friction was an unexplained generic shortcut, a signup beginning at y=818–834, and a 19 px-high publication link on the reader. The reader publication link now has a 44 px minimum target. The featured pick uses the existing Start Here section and actual issue thumbnail; its title, one-page fact, direct action, and all-selections action are visible within the 844 px-high viewport. One existing signup remains.

## Behavior verified in a real browser

- Current Vayeishev collection: 28 selections, with The Illustrated Parsha first and the approved eight-original order/actual issue covers unchanged.
- Children filter: 4 of 28; Clear filters restored all 28. See all selections scrolled to the real collection.
- Current one-page pick comes only from the supplied current collection. Editorial `featured_slot` wins when present; stable server order is the fallback. Empty/no-one-page and previous-week fallback states do not invent a current pick.
- Reader Open PDF and Download PDF retain canonical routes. Closing the real PDF tab returns to the reader with one non-modal reminder.
- Reminder text: New Divrei Torah every Thursday. Full collection available by 8 PM ET. It appears after deliberate PDF engagement, is suppressed after first display/dismissal for that browser/week, and is suppressed after a confirmed signup in that browser.
- Get weekly emails hides the reminder and reaches the existing signup. No form is duplicated and no automatic subscription occurs.
- Add to calendar downloaded a valid `tftt-weekly-collection.ics`; the next future Thursday 8 PM Eastern is calculated across DST. Calendar download does not subscribe.
- Signup without consent displayed the existing error and no success state. No email or subscriber write was made.
- 360/390/430 mobile stages had zero horizontal overflow and zero undersized visible mobile targets. Desktop 1280 px had no overflow; featured actions remain two columns.

## Automated verification

- Full public UX: 61 files, 396 tests passed.
- Signup/homepage/bot safeguards: 6 files, 64 tests passed.
- Weekly release/rollover/catalogue: 5 files, 42 tests passed.
- Total: 502 tests passed, zero failures.
- New-file ESLint passed; the latest automatic build/typecheck log reports `build OK`.
- Screenshot evidence: `/mnt/documents/tftt-mobile-retention-qa.png`.

## Analytics QA limitation

The initial baseline ran before the local device endpoint reported `internal: false`; it may have left ordinary local-preview telemetry. No records were deleted or altered. Subsequent browser QA intercepted `/api/events`, `/api/track-view`, `/api/track-search`, and `/api/track-download`; no production hostname was used and no artificial production events were created. Raw PDF route diagnostics can still be recorded by the unchanged canonical route.

## Remaining review boundary

This measures implementation behavior only. The supplied retention figures are observational; no retention lift or causal effect is claimed. Production remains unpublished and subject to the existing release hold and security review.
