# Personalized visitor experience — R1 owner-review checkpoint
Date: 2026-12-29. Base: 7c007c4ffa227bc96358fd863cd9a211c3b7ac00.
**Preview only. No production authorization.**

## Decision record
- Retain existing homepage, collection title, action links and gate logic. Integrate a compact greeting into the hero instead of adding a banner.
- Visitor display date/time uses browser Date and stays in the browser. Server render time provides a 15-minute sanity check with monotonic elapsed-time reference. No new analytics events, network calls or geolocation. No local clock use in access control.
- Returning-visit snapshot contains only catalogue edition date, reading key and public resource IDs. Same-week additions are computed as a distinct ID set difference. Stored IDs are merged monotonically, preserving newer editions and suppressing counts for same-date reading overrides. No identity, timezone, timestamp or cross-device correlation. Empty/fallback/holiday/stale lists cannot establish a new baseline.
- Site's existing Diaspora collection remains the authoritative label for the website. Do not suggest it is the visitor's local reading. Local holiday and Motzaei greetings require reliable local calendar evidence; no new location inference. Use neutral greeting when unavailable.
- The existing week-bound completion helper and authoritative expected-publication count remain intact. Thursday is a target only; no time-based declaration of completion.
- Existing feedback invitation, filters, search, favorites, table and publication order untouched.

## Greeting library
Morning: Good morning! We're glad you're here.
Afternoon: Good afternoon! We're glad you're here.
Evening: Good evening! We're glad you're here.
Sunday: Shavua Tov! We're glad you're here.
Friday morning: Good Erev Shabbos! We're glad you're here.
Returning: same greeting ending in Welcome back!
Unknown or invalid clock: Welcome! We're glad you're here. / Welcome back! We're glad you're here.
Known holiday collection: Wishing you a meaningful Yom Tov. (Not a local observance assertion.)
Same-week new catalogue IDs: 1 new publication since your last visit. / N new publications since your last visit.
Missing/corrupt storage, cross-week or zero additions: no count.
Cadence helper (not shown on the homepage since F-02; if used later, a render time more than 15 minutes from now gives the neutral Friday/unknown sentence):
Sunday–Monday: A new week of Torah begins. Selections usually start arriving Tuesday.
Tuesday: Our weekly selections usually start arriving on Tuesdays.
Wednesday: More selections arrive throughout the week, starting Tuesday.
Thursday: Selections usually arrive from Tuesday through Thursday.
Friday / unknown: New selections usually arrive from Tuesday.
The existing status text, eyebrow and fallback target sentence are unchanged from main (owner decision, 29 Dec 2026: no copy changes). The welcome only adds the greeting, date and new-publications line above them.

## Alternatives
A — Integrated greeting (recommended): centered warm serif line and subtle date above the existing eyebrow; uses existing status.
B — Editorial band: left-aligned text and a gold rule, more editorial presence but more height.
C — Navy welcome: high contrast and warm premium appearance, but competes with the existing navy announcement and introduction.
Prefer A for mobile discovery. No new navigation, floating banners or calls to action.

## Verification and approval
- Run pure helper tests and browser fixture checks. Run full repository build and acceptance suites prior to release.
- Capture current and candidate desktop/mobile at equivalent widths with preview analytics off or isolated. Validate no live production writes.
- Independent reviewer should challenge accuracy of availability and ID diffs, clock/timezone semantics, holiday neutral fallbacks, keyboard and screen-reader behavior, contrast, and first PDF position. Real iPhone Safari and Android checks remain required.
- Obtain owner approval before merge or deployment to production.
- Rollback: abandon isolated branch; if later released, revert only the candidate commit, preserving unrelated changes; verify correct build marker, homepage, PDF access and gates.
