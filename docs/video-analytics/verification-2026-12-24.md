# Introductory video analytics audit — preview only

## Scope and safety
Preview: https://id-preview--ecc2dc14-06c9-413d-8b78-6436ae57c98e.lovable.app

No publication, merge, draft acceptance, production schema change or production data write was performed for this audit. Video and poster assets, the homepage and About placements, and public card/player styling are unchanged. Existing historical rows were not rewritten or removed.

## Findings verified against records and code
- The earlier external analytics database has 17 legacy `intro_video` records. Sixteen are the eight clicks/eight starts at 12:46–12:50 UTC on December 23. All sixteen carry the exact network organization **Lovable Sandbox**. The alternating devices and placements alone were not used as evidence. The seventeenth record carries an existing internal flag. The new report sets these aside at report time only.
- The dedicated Cloud table began recording at 13:17 UTC. Later rows include two complete homepage desktop viewing sequences, with 89.9 and 90.0 watch seconds. Thus the claim that no progress or completion exists is true for the early legacy sequence, not for all of today's records.
- The previous receiver discarded the signed owner-device browser before storing video activity. Previous browser-session-wide action suppression also discarded later clicks/starts and could suppress About impressions after a homepage impression. Both are corrected for the new schema. The owner's exact recent click cannot be tied to a specific failure without their timestamp/browser evidence; the verified code paths explain how it can be absent, not proof of which one affected that click.

## Authoritative store and classification
Cloud `public.intro_video_events` is authoritative for new activity. Legacy `analytics_events` records are read only alongside it, Cloud first, deduplicated by event id. Unclassified records stay **Unknown / Legacy**, except exact session evidence can set them aside as internal or builder QA. They are never promoted to public.

Owner activity uses the signed owner-device marker and is written only to the video table. Canonical page/session rows from that marked browser are still excluded, so no visitor alert is queued. Known ordinary-network activity on the exact published site is Public; missing, hosting/security-network or otherwise uncertain evidence stays Unknown. Preview and exact builder QA networks are separate. This is evidence-based classification, not proof of a person's identity.

## Corrections
- Impression once per placement/session. Opening the player is a click, not playback.
- Each opened player and replay has its own attempt id. Actual start uses the browser `playing` event. Resuming does not create a second start.
- 25/50/75% depend on distinct video seconds played, not position or repeated viewing of one part.
- Completion needs the native ended event and 99.5% coverage (one-second coverage resolution; a small allowance for final media duration rounding). Seeking to the end without that coverage records `ended_skipped`, not complete.
- Actual viewing duration adjusts media elapsed time for playback speed; no paused, buffering or seeking time. Pause, hidden tab, pagehide, close and end flush only newly watched seconds.
- Coarse media errors, one per attempt; no raw error text.
- Admin: existing section extended with date controls, separate traffic classes, sessions/browsers/attempts/repeats, completion rates, average duration, errors, placement/device tables. Public is the default; Unknown / Legacy and all test/owner classes are separate.

## Tests and evidence
| Check | Result | Evidence |
| --- | --- | --- |
| Main UX regressions | PASS | 597 tests, 81 files; includes PDFs, My Table/Favorites, referral redirects and existing gates |
| Protected report handler | PASS | 5 isolated tests: auth before either database read, missing-column fallback, Cloud-first deduplication, exact QA evidence, legacy read outage |
| Geography | PASS | 75 tests |
| VPN handling | PASS | 30 tests |
| Weekly release / closure-related helpers | PASS | 44 tests |
| Hidden Gems | PASS | 15 tests |
| Newsletter | PASS | 94 tests, no real signup performed |
| Browser journey matrix | PASS | Earlier finished run: 60 checks, zero failures; homepage/About, desktop/phone, genuine playback, impressions, pause/resume, simultaneous flushes, seek-to-end, replay/reopen, errors; /api/events intercepted |
| Final full viewing matrix after all logic changes | PASS | Homepage/About × desktop/phone, actual 90-second media played at 4x; each start/milestone/complete once, actual viewing time 22.3–22.5s, one attempt id, no errors |
| Additional final normal-speed matrix | NOT TESTED | Supplemental run cancelled after it stalled; earlier 60-check run passed but predates final strict completion/duration tightening |
| Additive schema rehearsal | PASS | Isolated PGlite PostgreSQL only: old rows unchanged/unknown, old code insert retained, new rows accepted, event-id duplicate ignored, invalid action/class/error/attempt/time rejected, RLS retained |
| Live schema unchanged | PASS | Read-only query 00:24:56 UTC Dec 24: original 12 columns, RLS on, zero policies. 89 records then; ordinary live traffic continues |
| New-schema real Cloud storage | NOT TESTED | Shared production instance; schema and test writes explicitly withheld pending owner approval |
| Authenticated Admin browser journey | PASS | Existing owner session restored; Visitors tab, actual report read, default Public filter and Unknown / Legacy toggle exercised; screenshot inspected |
| Physical phones, real VPN, real Shabbos/maintenance toggles, newsletter delivery | NOT TESTED | No changes to production state or real subscriptions authorized |

## Exact changed files versus the starting preview revision 9851f0b0
- src/components/IntroVideoCta.tsx
- src/components/admin/VideoEngagementSection.tsx
- src/components/admin/VideoEngagementSection.test.tsx
- src/lib/intro-video.ts
- src/lib/intro-video.test.ts
- src/lib/video-engagement.ts
- src/lib/video-engagement.test.ts
- src/lib/video-engagement.functions.ts
- src/lib/video-engagement.functions.test.ts
- src/routes/api/events.ts
- src/routes/api/-events.video.test.ts
- src/lib/AGENTS.md
- vitest.ux.config.ts
- vitest.video.config.ts
- docs/video-analytics/README.md
- docs/video-analytics/pending_intro_video_events_audit.sql
- docs/video-analytics/verification-2026-12-24.md
- roadmap.md

Saved owner requirements in the existing video project memory as well. No promotional media or PDF-attribution-repair draft was changed.

## Production approval blocker
The pending SQL file is a proposal, not an applied migration. The preview and published app share a single Cloud database. Until the owner approves applying the additive schema, new owner/preview/test rows are deliberately not stored without labels, and new actions (errors/skipped-end) cannot be persisted. Existing-compatible public/unknown video rows can still be stored and read back as Unknown / Legacy. Full production readiness requires approved schema application, new-row storage verification before a separately approved publication. Publishing code alone is not enough.

Authenticated Admin check (Dec 24): the report visibly separated 23 builder QA sessions (8 with starts), 2 internal sessions and 43 Unknown / Legacy sessions (2 with starts). Public remained zero because classification columns are deliberately not yet applied. Historical rows stayed untouched.
