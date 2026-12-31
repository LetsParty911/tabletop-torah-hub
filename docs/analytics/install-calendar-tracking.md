# Install App and Thursday calendar reminder tracking (P23)

Admin view: `/admin-analytics` → **Readers** tab → **Install App and calendar reminder**.
Server function: `adminInstallCalendarAnalytics` (admin token, read-only, existing
`analytics_events` table; no schema change).

## Why the old numbers were missing (root cause)

| Gap                                                    | Cause                                                                                 | Status                                         |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Install App taps never stored                          | The install button's tracking callback was empty, so nothing was sent                 | Fixed in P16 (`app_install`), extended here    |
| Apple/Outlook calendar file taps never stored          | The `.ics` file is a `data:` link; the outbound-link watcher only records other hosts | `calendar_reminder` provider `ics` (P16), kept |
| No "saw the button" numbers                            | No impression event existed for either button                                         | New `cta_impression`                           |
| Visits from the calendar event could not be told apart | The event's link had no source tag                                                    | Link now tagged `utm_source=calendar`          |
| "Opened from the home screen" counted every page load  | `opened_from_app` fired on each route load                                            | Now once per visit                             |

History before each tracking start date is **unknown, not zero**. Nothing is backfilled.
Google Calendar taps can be read back to the button's launch (25 Dec 2026, 12:43 PM ET)
from existing `outbound_click` rows to `calendar.google.com`.

## Event spec

| Event                                                    | Metadata                                                                                                                                                                                                                                                                               | When                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cta_impression`                                         | `feature` = install_app / calendar_reminder, `placement` = header / homepage (install) or homepage / pdf_return (calendar), `tracking_version` = 1                                                                                                                                     | Button at least 50% visible for 1 second while the tab is visible; once per visit per feature+placement; only when a visit is already running (never starts one); stamped with its page view's time so it never changes a visit's length or bot/human classification; sent once, not retried |
| `app_install`                                            | `action` = button_click / instructions_shown / prompt_shown / prompt_accepted / prompt_dismissed / prompt_error / installed / opened_from_app (stored as click / instructions_open / … / browser_installed by the ingest adapter), `placement` header / signup (= homepage), `variant` | Unchanged from P16 except `opened_from_app` once per visit                                                                                                                                                                                                                                   |
| `calendar_reminder`                                      | `action` = click (options open) / provider_click, `provider` = google / ics, `placement` = homepage / pdf_return                                                                                                                                                                       | Unchanged from P16                                                                                                                                                                                                                                                                           |
| `outbound_click` to calendar.google.com                  | `target_host`                                                                                                                                                                                                                                                                          | Existing; counted as a Google tap only when no `calendar_reminder` google record exists in the same visit within 10 seconds                                                                                                                                                                  |
| `page_view` / `session_start` with `utm_source=calendar` | `utm_medium=reminder`, `utm_campaign=thursday_reminder`                                                                                                                                                                                                                                | A visit that came from the link inside a saved calendar event (only events saved after this update)                                                                                                                                                                                          |

What the numbers never claim:

- **Accepted is not installed.** `prompt_accepted` means the person accepted the browser's
  window. `browser_installed` is the browser's own report (Android/desktop Chrome and Edge only;
  iPhone never reports it).
- **A calendar choice is not a saved event.** The site cannot see whether the event was saved.
- No new personal data: metadata is a fixed list of words; anything else is stripped by
  `/api/events` and invalid impression records are dropped.
- Tracking failures never block the button, the install window, the how-to steps or the
  calendar file.

## Counting rules

- Same qualified-human rules as the rest of `/admin-analytics` (`classifySessions`, with these
  events added as intent only for this report). Internal/test devices (incl. 45.63.18.99),
  automated and unverified visitors are set aside and shown as a count; raw rows are kept.
- An impression alone never makes a visitor counted.
- Periods in Eastern Time: today, yesterday, this week, last week (weeks run Sunday to
  Shabbos), all time (from 25 Dec 2026).
- Visitors are unique browser ids; "taps" and "visits" lines say so.

- Conversion rates count unique exposed visitors who acted in the same visit at or after the recorded page-view time. Unmatched taps count in totals, not conversion.
- New = a counted first visit in the selected period, not any prior period. Tracking dates other than the Google launch are the first stored signals, not verified deployment times.
- The existing intake may discard internal or preview traffic before storage. Reporting never deletes stored rows.

## Rollback

Revert all P23-only commits in reverse order, stopping before P16 (fdb2aa47). There is no database change to undo. Stored `cta_impression` rows stay
harmless (no report reads them once reverted); the calendar link loses its tag; WhatsApp share
tracking and the P16 install/calendar events are untouched.
