# R5 mature engaged-reader alerts — design (NOT DEPLOYED, mock sinks only)
Production HOLD. Nothing here is live. Every live step below needs Daniel's explicit approval.

## What runs today (read-only, 30 Dec 2026; evidence/prod_readonly_p3.json)
- visitor-alert v11 (ACTIVE, verify_jwt, ezbr 87260332…, unchanged since R4) serves two direct webhooks.
- First-load path (visitor_alert_queue): email-scanner check, then the **December Miami signature is suppressed**
  (`isDecemberAutomationCluster`), the Chrome-119 Cloudflare cluster is grouped to one alert per ET day, everything
  else is an "Unverified Visit" push. December: 378 of 2,876 first-load rows match the Miami signature; 15 other
  Miami rows still alert. **R5 keeps this path exactly as it is** (byte-exact snapshot + regression test).
- Engaged path (engaged_visitor_alert_queue): only the `is_internal` flag (always written FALSE by the trigger) and
  the email scanner are checked, then Pushover is called **at once, on the first click**, one attempt, no ledger.
  December: 739 engaged rows; judged with the full visit, 736 are readers, 2 are click bursts (Beijing Dec 28,
  Shanghai Dec 30) and 1 is a builder QA visit. At queue time all 3 still looked like readers, so the live path
  could not have held them back. Within 10 seconds of the queue row both bursts were complete and recognisable.
- The R4 outbox tables (notification_*) do not exist in production.

## Design
1. **Candidates** (`notification_engaged_candidates`, one per engaged queue row, PK session_id). Copied idempotently
   with a `(created_at, session_id)` cursor, so rows sharing a timestamp are never skipped and a lost cursor only
   re-copies (ON CONFLICT DO NOTHING).
2. **Maturation**: decide no earlier than **90 s after the queue row** (December arrival lag p99 12 s, p99.9 62 s;
   bursts finished within 2 s). Then re-read the **whole visit** and classify it with the same app classifier that
   now also drives the counting view (Phase 2). Only `high_confidence_human` / `likely_human` with a deliberate
   action alert. Uncertain (bursts, scanner with intent), suspected automation and internal/QA never alert.
3. **Fail closed**: a failed or partial evidence read decides nothing for the batch (backoff 30 s → 15 min, give up
   after 24 h as `evidence_unreadable`); no events yet → retry, then `missing_evidence` after 10 min. Both are recorded,
   never alerted. A reader first decided more than 6 h late (after an outage) is recorded as `stale`, not sent.
4. **Idempotency**: outbox `UNIQUE(event_key)`, keys `engaged_reader:<session>` or
   `campaign_engaged:<channel>:<session>` (campaign variant instead of, never in addition to, the generic one).
   Candidate decisions are final (`finish_engaged_candidate` updates only `waiting` rows).
5. **Delivery**: `claim_notifications_v2` (SKIP LOCKED + 2-min lease). `mark_notification_attempt` is written just
   before the Pushover request. Outcomes: accepted → `sent` (+ Pushover request id); 5xx / 429 / refused →
   `failed`, backoff 1, 2, 4, 8 min, `dead` after 5; other 4xx → `dead` at once; timeout or a crash after the
   request left → **`unknown`, never resent** (no duplicate on the phone; shown for review). Crash before the
   request → re-claimed. Expired lease at the attempt limit → `dead` (R4 could leave it stuck in `sending`).
6. **Rate cap**: at most 20 provider sends per category per rolling hour; the rest are held and sent when the window
   frees (never dropped). Quiet hours hold without burning an attempt; master off / dry run as in R4 (defaults off).
7. **Exactly one engaged sender**: the direct `engaged_visitor_push` webhook and the mature outbox are never live at
   the same time (`engagedSenders` guard). The first-load webhook is not part of this switch.
8. Device receipt is not available from Pushover for normal-priority messages: `sent` means Pushover accepted it.

## Files
- `src/lib/notifications/mature.ts` — pure engine (candidates, decide, matureBatch, outbox v2, dispatchMature,
  MockPushover, classifyPushoverResponse, engagedSenders). Not imported by any live route.
- `src/lib/notifications/mature.test.ts` — 23 tests; `visitor-alert-v11-miami.test.ts` — 13 tests.
- `docs/notifications/2026-12-30-r5-mature-alerts.sql` + `.rollback.sql` — additive, needs R4 Phase A first.
  Isolated PostgreSQL 17 test: `sqltest/notif.mjs`, 30/30.
- `docs/visitor-alert-live-v11/cluster.ts` — byte-exact copy of the deployed first-load rule.

## Cutover (each step only with Daniel's approval; not part of R5)
1. Apply R4 Phase A + R5 SQL (additive; cannot send). 2. Run ingest + maturation in dry run beside the live webhook;
compare decisions with the live sends for a week. 3. Disable `engaged_visitor_push` first, then turn the mature
sender live (never both). Rollback: turn the mature sender off, re-enable `engaged_visitor_push`; keys and cursors
stay, nothing historical is replayed.
