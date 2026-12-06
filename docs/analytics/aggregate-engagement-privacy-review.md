# Aggregate engagement and privacy review

This is a staged, read-only reporting change. It does not deploy a tracker, change database permissions, delete data, or alter the live website. Run aggregate-weekly-engagement.sql in the authorized analytics database. The report uses canonical events and qualified external sessions, not legacy counters.

## Metric inventory

| Events | Recommended reporting or treatment |
|---|---|
| session_start, page_view, human_signal | Qualified sessions and browser IDs; no claim that an identifier is a person |
| heartbeat, scroll_depth | Sampled active time and aggregate scroll milestones, not proof of reading |
| publication_impression, publication_click | Matched session/publication CTR; separately count clicks without a captured impression |
| pdf_open, pdf_route_result | Viewer opens and route outcomes; distinguish a redirect from a successful render |
| download, download_served | Intent and server redirect, never completed transfers |
| share_click, outbound_click | Share method and aggregate outbound intent, not confirmation of successful sharing |
| filter_change, search | Aggregate filter usage and zero-result rate; do not expose raw free-text search strings |
| recommendation_click, recommendation_view, chooser_select | Aggregate recommendation performance |
| homepage_journey_start, section_impression, weekly_collection_cta_click | Aggregate homepage navigation and section performance |
| signup_attempt, signup, signup_failure | Aggregate form funnel; already-subscribed events are not necessarily new subscriptions |
| error | Sanitized error counts, by route/device where volume permits |
| bundle_diagnostic, bundle_download | Historical bundle audit only; public bundle trial is retired |
| noahide_footer_click | Aggregate footer resource engagement only; do not infer religious identity |

## Reporting semantics

All session counts in the SQL are independent indicators for sessions starting in the report window. They are not an ordered funnel, nor exhaustive measures of all events spanning the interval boundary. Browser IDs are pseudonymous and may not represent distinct people. The heartbeat sum is a proxy and may overcount simultaneous tabs; its median includes only sessions with positive valid samples. CTR is calculated from matched observed impression/click pairs, not unique people. A 10-pair denominator is a reporting guardrail, not a guarantee of anonymity. The community output omits groups with fewer than 10 distinct browser IDs and uses approximate network geography. Use a fixed weekly window to limit small-cell differencing; do not publish granular geographic or publication cross-tabs.

## Next implementation gates

1. **Privacy first.** Inventory storage/access technologies, including existing visitor cookies, local storage, legacy trackers, external tags, server-side PDF telemetry and the dormant enhanced fingerprint path. Confirm regional law, the lawful basis for personal data, processor use, and children's privacy obligations where applicable. Do not enable or extend fingerprinting, link visitor histories to email addresses, collect precise locations, record sessions, or profile readers. Disable dormant fingerprint collection at both client and server once regression-tested; verify old client requests cannot write new snapshots. Review historical record retention without silently deleting data.
2. **Choice and retention.** Implement a clear non-blocking privacy settings link with a working free analytics opt-out where an applicable aggregate-measurement exemption is established; otherwise obtain consent before non-exempt collection. Apply the preference consistently to client events, legacy trackers and external tags, with server checks where appropriate. Keep essential security logs purpose-separated. Specify and enforce short raw-event retention and aggregate-only long-term reporting; do not represent pseudonymous event logs as anonymous. Do not remove an existing consent mechanism merely to avoid a popup.
3. **Existing reporting.** Add aggregate section, filter, scroll, share, device, route-result and search-result metrics to the owner report using existing signals. Validate denominators, sampling, attribution, source/region confidence, bot/internal exclusions, and duplicate events. Keep low-volume cells suppressed, and use explicit unknown states.
4. **Missing signals.** Only after privacy gates pass, add coarse page-progress and viewer foreground activity samples if the embedded viewer exposes reliable page state; instrument print intent and sanitized viewer-ready/load-failed/timing outcomes where available. Never treat iframe load as proof of reading or a browser print dialog as proof of printing. Do not claim CDN redirect confirms delivery or transfer completion. Capture aggregate failure counts and performance bands without full URLs, raw IPs, free text, or new persistent identity. Instrument a sequential funnel only when ordered qualifying events and direct-entry paths are handled.
5. **Release validation.** Test privacy choices before initialization, after toggling, in multiple tabs, after reload, in regional and unknown-location cases, on direct PDF links, and with external scripts. Verify the report against canonical counts, historical/DST bounds, internal/bot exclusion, zero rows, missing metadata, and mobile/desktop behavior. Existing PDF and freshness regression suites must pass. Deploy only after verification; this draft itself is not a production deployment.

Official regulator guidance for review: UK ICO, Guidance on the use of storage and access technologies (finalized April 29, 2026), statistical purposes exception; FTC, Complying with COPPA FAQ, internal operations; relevant EU member-state audience-measurement rules. Jurisdiction-specific assessment is still required; no universal claim of consent exemption.
