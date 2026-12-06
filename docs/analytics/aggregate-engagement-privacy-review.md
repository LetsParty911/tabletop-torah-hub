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

The weekly summary uses independent session indicators; the separate engagement funnel verifies event order and same-publication continuity. Both use sessions starting in the report window, and do not exhaustively cover sessions spanning interval boundaries. Browser IDs are pseudonymous and may not represent distinct people. The heartbeat sum is a proxy and may overcount simultaneous tabs; its median includes only sessions with positive valid samples. CTR is calculated from matched observed impression/click pairs, not unique people. A 10-pair denominator is a reporting guardrail, not a guarantee of anonymity. The community output omits groups with fewer than 10 distinct browser IDs and uses approximate network geography. Use a fixed weekly window to limit small-cell differencing; do not publish granular geographic or publication cross-tabs.

## Approved scope and release gates

1. **Preserve existing behavior.** The owner explicitly reversed the proposed fingerprint retirement. This reporting-only PR must not change tracking, consent behavior, privacy controls, historical data retention, database permissions, or the live website. It must not reactivate dormant collectors or add new tracking. Legal or privacy requirements that may affect future instrumentation should be evaluated separately and raised with the owner before implementation; no universal consent exemption is assumed.
2. **Existing reporting.** Use canonical aggregate events to measure homepage sections, filters, scroll milestones, shares, device differences, route outcomes and search-result counts. Validate denominators, sample sizes, attribution, bot/internal exclusions and duplicate events. Do not add raw identifiers or detailed search text to report output.
3. **Missing evidence.** Page turns, actual PDF reading, completed CDN transfers and physical printing are not established by existing telemetry. Record these as unmeasured, not zero actual usage. Any future instrumentation proposal must be evaluated individually, including its privacy requirements, before implementation.
4. **Release validation.** Verify each read-only query against canonical counts, fixed historical windows, DST, missing metadata, duplicate action IDs and zero rows. Keep existing site and PDF functionality unchanged. Dashboard integration and deployment are separate from these SQL files and are not completed by this PR.

## Report files

- aggregate-weekly-engagement.sql: current Sunday-to-now summary, matched publication CTR and coarse community counts.
- aggregate-engagement-funnel.sql: last completed Sunday-Saturday week, ordered homepage-to-publication funnel, scroll and device metrics.
- aggregate-pdf-engagement.sql: last completed Sunday-Saturday week, deduplicated viewer-or-redirect signal, action-level redirect evidence and publication detail-page activity.

The PDF report uses an existing canonical download evidence view; possible legacy overlap is not a separate confirmed download. Exact open-action matching is restricted to UUID action IDs observed in the reporting interval and matched within session and publication. Out-of-window or unobserved events may create unmatched actions. Heartbeat samples do not prove reading and simultaneous tabs can overcount. No tracking or consent changes are authorized by these reports.
