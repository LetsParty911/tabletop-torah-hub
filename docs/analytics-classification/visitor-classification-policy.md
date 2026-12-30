# Visitor classification policy

One policy decides whether a visit counts. It lives in
`src/lib/traffic-confidence.ts` (the rules) and `src/lib/human-sessions.ts`
(the evidence), and reports apply it through `classifySessions`. It is computed
when a report is read. Nothing is written back to event rows.

A visit is counted when it is `high_confidence_human` or `likely_human`.

## Rules, in order (the first match wins)

1. Owner devices, the owner-confirmed test visit, builder QA networks and editor
   preview: internal, not counted.
2. Microsoft Corporation in Des Moines, Iowa, US (the owner's exclusion), on any device: not counted.
3. Email-scanner referrer on a cloud network: not counted.
4. Open PDF burst (10+ different taps inside 1 second, no human signal, visit of
   3 seconds or less): not counted.
5. A deliberate action (tap, download, search, sign-up and so on): counted.
6. Cloud hosting networks without an action: not counted, except a phone behind a
   Cloudflare or Fastly privacy relay with a human signal, scrolling, a
   heartbeat, 2+ pages and 30+ seconds.
7. A human signal: counted.
8. Burst or incident automation patterns: not counted.
9. 3+ different pages over 30+ seconds, or 2+ pages with a card seen over 10+
   seconds: counted.
10. Anything else: not counted.

No country, region or browser is excluded, apart from rule 2. VPN and mobile
carrier networks are judged like any other.

## Loading events

A rule only works if the report loads the field it reads. Build select lists
with `withClassifierColumns`; `visitor-classification-policy.test.ts` checks this.

## What uses it

Admin dashboard, visitor activity, daily and collection reports, since-last,
engagement, health, retention and seven-week audience, newcomer card (first
visit and week still come from `analytics_newcomer_cohorts_v1`), WhatsApp link
report, song report (song play and download also count as actions) and engaged
visitor notifications.

## What does not

- `analytics_sessions_classified` and `traffic_quality_daily_v1` in the database
  apply their own, older version of these rules. No app report takes a verdict
  from them. Do not quote them as visitor counts.
- Video engagement separates records by its own stored class (public, internal,
  automated test, unknown).
- Download request logs (`download_events`) and raw `page_views` are request
  logs, not visitor counts.

## Engaged alerts (candidate R4)

Only the two qualified confidence labels (likely_human and high_confidence_human)
may enter the engaged-reader outbox; missing or uncertain classifications are
not eligible. Feature-only actions do not establish reading intent. A PDF click
or request is described as a request, not proof of rendering or saving.

The production Supabase direct HTTP webhook is a distinct delivery path and does
not yet share this candidate gate. Do not enable a second sender or infer that
changing this helper protects that webhook. A coordinated cutover requires a
reviewed bounded-session maturity delay, idempotency and explicit owner approval.
