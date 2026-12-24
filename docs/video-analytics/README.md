# Introductory video analytics

## Where the records live
- **Authoritative store:** `public.intro_video_events` in Lovable Cloud (first row 2026-12-23 13:17 UTC). Server-only, row security on, no policies. It never holds referral, campaign, location, IP or user-agent data.
- **Earlier records:** 17 `intro_video` rows written to `analytics_events` in the external analytics database before the dedicated table existed (2026-12-23 11:30–12:50 UTC). The site no longer writes video events there.
- **No double counting:** the Admin report reads Cloud first, then the earlier rows, and keeps one record per event id (`dedupeVideoRows`). Within a class each step counts once per playback attempt and once per session.

## What is recorded
| Action | Meaning |
| --- | --- |
| `impression` | Watch banner at least half on screen; once per placement per browser session |
| `click` | Player opened (one playback attempt id, `play_id`). Not playback |
| `start` | Browser reported the video really playing (`playing` event); once per attempt |
| `progress_25/50/75` | That share of the video's distinct seconds actually played |
| `complete` | Video ended and at least 99.5% of its distinct seconds were played (watched 100%) |
| `ended_skipped` | Video ended but was not watched through (reached by seeking) |
| `watch_time` | Actual viewing seconds since the last report (adjusted for playback speed). Paused, buffering and skipped time add nothing; each second is reported once however many flushes fire (pause, hidden tab, page leaving, close, end) |
| `error` | Playback failed; coarse category only (`aborted`, `network`, `decode`, `src_not_supported`, `unknown`) |

Replaying after the end, or reopening the player, starts a new attempt with a new `play_id`.

## Traffic classes (decided on the server, never taken from the browser)
| Class | Evidence |
| --- | --- |
| `owner` | Signed owner-device marker. Only the video row is stored; nothing reaches general analytics, so no visitor alert can fire |
| `automated_qa` | Network organization is exactly "Lovable Infra" or "Lovable Sandbox" |
| `preview` | Event sent from a preview or local address |
| `public` | Published site address, no owner marker, network known and not a hosting/security network |
| `unknown` | Anything else, and every record without a stored class (Unknown / Legacy) |
| `internal` | Report-time only: an unlabelled historical record whose visit record is flagged internal |

Unlabelled historical records can be set aside at report time (`internal`, `automated_qa`) from exact evidence in the same session's visit record. They are never promoted to `public`, and no stored row is rewritten.

## Database update (applied 2026-12-24)
Applied to Lovable Cloud as `drizzle/migrations/0009_intro_video_events_audit_columns.sql` (byte-for-byte copy of `pending_intro_video_events_audit.sql`): adds `play_id`, `traffic_class` (default `unknown`) and `error_code`, widens the allowed actions, adds one index. No existing row was changed; all 89 earlier rows read `unknown` (Unknown / Legacy). Row security stays on with no policies (server only).

The code still degrades safely if the columns are ever missing: it reads the original columns and stores only what the table can hold.

## Rollback
See `rollback.md`. A backup of the 89 pre-change rows is in Project Files (`backups/intro_video_events_before_2026-12-24.csv`).
