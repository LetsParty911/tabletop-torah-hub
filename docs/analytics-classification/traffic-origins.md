# Telling test traffic from readers (2026-12-23)

Reporting-only. No analytics row is changed, stamped or deleted; every rule is
applied when a report is built, so it can be revised without rewriting history.

## Origins of an "Internal / test" session

| Origin | Evidence | Where |
| --- | --- | --- |
| Owner devices | Signed `tftt_internal` cookie set from Admin (server-verified; a visitor cannot fake it) | `internal-marker.server.ts`, `is_internal` on the row |
| Owner-confirmed test visits | Exact session IDs the owner identified | `KNOWN_OWNER_QA_SESSION_IDS` in `human-sessions.ts` |
| Builder QA and automated checks | Network organization is exactly `Lovable Infra` or `Lovable Sandbox` | `QA_TEST_ORGANIZATIONS` in `traffic-confidence.ts` |
| Editor preview | Referrer on lovable.dev / lovable.app, or the Lovable app user agent | `human-sessions.ts` |

One session gets one origin, strongest evidence first (the order above). The
split is shown in Admin under "What these labels mean" and always sums to the
Internal / test total. Other automation (bursts, scanners, cloud networks with
no deliberate action) stays under "Suspected automation" as before.

Never used: country, region, city, browser, device, or a partial network name.

## Running checks against the live site

- Plain page, PDF and download requests made without the site's visitor cookie
  write nothing to reports (`readCorrelation` discards them). The 20 Vayechi PDF
  requests of 2026-12-23 15:17 UTC were of this kind: no row exists for them in
  the event, download or attribution tables.
- Browser checks must stop `/api/events` from leaving the test browser, or run
  from a device marked internal in Admin.
- Anything that still gets through from the builder's network is set aside by
  the exact-organization rule above.
