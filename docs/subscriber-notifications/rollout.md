# Subscriber notification rollout

## Phase 1 — Calendar + existing email
Replaces stale calendar PR #215 with the same recurring Thursday 8 PM America/New_York reminder alongside the existing email signup. The user initiates the reminder; the site does not receive calendar account data. Public canonical link uses channel-level UTM parameters, not subscriber IDs. The existing email form, subscription and unsubscribe behavior remain unchanged. The anchor /#stay-connected provides one stable invitation destination.

Release gates: current-main CI and preview build pass; inspect actual mobile UI; verify Google Calendar recurrence and reminder settings plus Apple/Outlook ICS imports before public rollout. Calendar alerts depend on each client's settings; holiday schedules may vary. Do not claim a calendar save or notification without user confirmation.

## Phase 2 — U.S. SMS
Confirm Sender.net account eligibility, registered sender, recurring charges, nonprofit discount, A2P registration and fees, opt-in/opt-out workflow, delivery and unsubscribe webhooks. No purchases or sending until account setup and applicable fees are approved. No telephone collection until privacy disclosures, secure storage or hosted provider form, consent evidence, suppression and opt-out workflow are ready. Use a separate unchecked affirmative consent, never inherit email consent. Do not add personal numbers from other sources. Do not collect phone numbers in analytics or UTMs. Initially one reminder per week after the collection is ready, respecting recipient local time, holiday schedules and quiet hours. Deduplicate by subscriber and weekly collection; test STOP, HELP and delivery before sending real messages. Use an aggregate SMS referral link. International audiences retain email and calendar.

## Phase 3 — Voluntary WhatsApp Channel
Use only an account in good standing and an official public channel link. Never auto-add subscribers or evade account restrictions. No mass unsolicited messaging. Publish a voluntary Follow button only after the channel is verified.

## Phase 4 — Outreach and measurement
Preserve email and unsubscribe/suppression history. Segment historical campaigns in Sender, distinguishing never-recorded opens, prior clicks, and recently subscribed addresses; open data is imperfect. Send one non-intrusive preference invitation to eligible subscribed recipients using the existing mailing platform and its opt-out handling. Never mention monitoring individuals' opens. Use the organizational sender and avoid bypassing suppression. Launch only the channels actually available.

Suggested subject: A simpler way to receive your weekly Divrei Torah

Suggested copy:
Hi,

Thank you for signing up for Torah For The Table! We're making it easier to receive a reminder when the week's Divrei Torah are ready. Choose the method that works best for you at https://torahforthetable.com/#stay-connected.

We would also appreciate any suggestions or feedback about our publications.

Thank you for being part of Torah For The Table.
Daniel Kaplan
Torah For The Table Inc.

Use aggregate referral tags for email, SMS, WhatsApp and calendar; compare actual returning visits, PDF engagement and opt-outs over four weeks, not raw email opens alone. No new paid services or automatic outreach from this PR.

Zero Lovable credits.