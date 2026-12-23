// Shared, reporting-only session classification used by every admin analytics
// report. Headline numbers count ONLY sessions whose confidence is
// high_confidence_human or likely_human. Everything else stays in the raw rows
// and is reported as a diagnostic exclusion — nothing is deleted.

import {
  classifySession,
  emptyConfidenceCounts,
  emptyInternalOriginCounts,
  isInfrastructureOrganization,
  isQaTestOrganization,
  strongerInternalOrigin,
  isSuspiciousEmailScannerOrigin,
  type ConfidenceCounts,
  type InternalOrigin,
  type InternalOriginCounts,
  type TrafficConfidence,
} from "./traffic-confidence";

export type SessionEventRow = {
  event_name: string | null;
  occurred_at: string;
  path?: string | null;
  visitor_id: string | null;
  session_id: string | null;
  device_type?: string | null;
  source_group?: string | null;
  referrer_host?: string | null;
  user_agent?: string | null;
  is_internal?: boolean | null;
  as_organization?: string | null;
};

export type SessionAgg = {
  id: string;
  visitorId: string | null;
  source: string;
  /** Captured at first external entry; later clicks commonly lack a referrer. */
  referrerHost: string | null;
  device: string;
  pageviews: number;
  /** Distinct routes actually viewed; reloading one URL is not navigation. */
  pagePaths: Set<string>;
  events: number;
  engaged: boolean;
  accessedPdf: boolean;
  downloaded: boolean;
  firstAt: number;
  lastAt: number;
  heartbeats: number;
  impressions: number;
  humanSignal: boolean;
  meaningfulIntent: boolean;
  internalTestTraffic: boolean;
  markedInternal: boolean;
  /** Why the session is internal / test; null for every other session. */
  internalOrigin: InternalOrigin | null;
  asOrganization: string | null;
};

// Deliberate client actions. Passive viewer loads and server-side redirects are
// NOT intent evidence: they may be generated without any human interaction.
export const MEANINGFUL_INTENT = new Set([
  "download",
  "publication_click",
  "filter_change",
  "search",
  "share_click",
  "signup",
  "print_click",
  // human_signal is interaction evidence, but not a deliberate content action.
  // recommendation_view is intentionally absent: it is a render-time impression.
  "chooser_select",
  "recommendation_click",
  // Noahide footer navigation is tracked in its own analytics report but is
  // not evidence of Torah readership or a reason to send an engaged-reader alert.
  // A genuine pointer interaction is recorded separately as human_signal.
  "my_table_add",
  "my_table_remove",
  "my_table_open",
]);

// Explicit owner-confirmed quality-assurance sessions. These IDs are not
// identities or IP-based rules. Preserve all raw records for diagnostic audits.
// 2026-10-11: mobile incognito VPN test of Open PDF via New York VPN.
const KNOWN_OWNER_QA_SESSION_IDS: ReadonlySet<string> = new Set([
  "497fe6bd-d9d4-495c-a9a9-a0da36c012f0",
]);

// One-time cleanup for a known automated traffic spike on 2026-09-18.
const KNOWN_INCIDENT_START = Date.parse("2026-09-18T00:30:00.000Z");
const KNOWN_INCIDENT_END = Date.parse("2026-09-18T01:15:00.000Z");

/** Builds per-session stats from raw canonical rows. No filtering happens here. */
export function buildSessions(rows: SessionEventRow[]): Map<string, SessionAgg> {
  const sessions = new Map<string, SessionAgg>();

  for (const row of rows) {
    const sid = row.session_id?.trim();
    if (!sid) continue;
    const vid = row.visitor_id?.trim() || null;
    const at = Date.parse(row.occurred_at);
    const time = Number.isNaN(at) ? 0 : at;

    let session = sessions.get(sid);
    if (!session) {
      session = {
        id: sid,
        visitorId: vid,
        source: row.source_group?.trim() || "Direct",
        referrerHost: null,
        device: row.device_type?.trim() || "unknown",
        pageviews: 0,
        pagePaths: new Set<string>(),
        events: 0,
        engaged: false,
        accessedPdf: false,
        downloaded: false,
        firstAt: time,
        lastAt: time,
        heartbeats: 0,
        impressions: 0,
        humanSignal: false,
        meaningfulIntent: false,
        internalTestTraffic: KNOWN_OWNER_QA_SESSION_IDS.has(sid),
        markedInternal: KNOWN_OWNER_QA_SESSION_IDS.has(sid),
        internalOrigin: KNOWN_OWNER_QA_SESSION_IDS.has(sid) ? "owner_confirmed_qa" : null,
        asOrganization: null,
      };
      sessions.set(sid, session);
    }

    session.events += 1;
    if (!session.visitorId && vid) session.visitorId = vid;
    if (session.source === "Direct" && row.source_group?.trim()) session.source = row.source_group.trim();
    if (session.device === "unknown" && row.device_type?.trim()) session.device = row.device_type.trim();
    if (!session.asOrganization && row.as_organization?.trim()) session.asOrganization = row.as_organization.trim();

    // Server-verified internal/test device marker (signed HttpOnly cookie).
    if (row.is_internal === true) {
      session.internalTestTraffic = true;
      session.markedInternal = true;
      session.internalOrigin = strongerInternalOrigin(session.internalOrigin, "owner_device");
    }
    // The builder's own automated checks, identified by exact network name only.
    if (isQaTestOrganization(row.as_organization)) {
      session.internalTestTraffic = true;
      session.internalOrigin = strongerInternalOrigin(session.internalOrigin, "qa_automation");
    }
    // Lovable editor/preview traffic is internal testing, not public readership.
    const referrerHost = row.referrer_host?.trim().toLowerCase() ?? "";
    if (!session.referrerHost && referrerHost) session.referrerHost = referrerHost;
    const userAgent = row.user_agent?.toLowerCase() ?? "";
    if (
      referrerHost === "lovable.dev" ||
      referrerHost.endsWith(".lovable.dev") ||
      referrerHost === "lovable.app" ||
      referrerHost.endsWith(".lovable.app") ||
      userAgent.includes("lovableapp/")
    ) {
      session.internalTestTraffic = true;
      session.internalOrigin = strongerInternalOrigin(session.internalOrigin, "preview");
    }

    if (time) {
      if (!session.firstAt || time < session.firstAt) session.firstAt = time;
      if (time > session.lastAt) session.lastAt = time;
    }

    const name = row.event_name ?? "";
    if (name === "page_view") {
      session.pageviews += 1;
      if (row.path?.trim()) session.pagePaths.add(row.path.trim());
    }
    if (name === "heartbeat") session.heartbeats += 1;
    if (name === "publication_impression") session.impressions += 1;
    if (name === "human_signal") session.humanSignal = true;
    if (MEANINGFUL_INTENT.has(name)) {
      session.meaningfulIntent = true;
      session.engaged = true;
    }
    if (name === "pdf_open" || name === "download" || name === "download_served") session.accessedPdf = true;
    if (name === "download" || name === "download_served") session.downloaded = true;
  }

  return sessions;
}

/**
 * Burst / impossible-cadence automation. Sessions with real intent or an
 * explicit human_signal are skipped here, but note that on known cloud
 * infrastructure a human_signal without a deliberate action still cannot reach
 * the headline count (see classifySession in traffic-confidence.ts).
 */
export function classifyAutomation(sessions: SessionAgg[]): Set<string> {
  const automated = new Set<string>();
  const oneHitCandidates: SessionAgg[] = [];

  for (const session of sessions) {
    if (session.meaningfulIntent || session.humanSignal) continue;
    if (!(session.source === "Direct" && session.device === "desktop")) continue;
    const durationMs = Math.max(0, session.lastAt - session.firstAt);
    if (durationMs <= 60_000 && session.heartbeats >= 10) {
      automated.add(session.id);
      continue;
    }
    if (durationMs <= 2_000 && session.pageviews <= 1) oneHitCandidates.push(session);
  }

  const buckets = new Map<number, SessionAgg[]>();
  for (const session of oneHitCandidates) {
    const bucket = Math.floor(session.firstAt / 10_000);
    const list = buckets.get(bucket) ?? [];
    list.push(session);
    buckets.set(bucket, list);
  }
  for (const list of buckets.values()) {
    if (list.length < 8) continue;
    for (const session of list) automated.add(session.id);
  }
  return automated;
}

/** Narrow one-time cleanup for the 2026-09-18 incident window. */
export function classifyKnownIncident(sessions: SessionAgg[]): Set<string> {
  const automated = new Set<string>();
  for (const session of sessions) {
    if (session.firstAt < KNOWN_INCIDENT_START || session.firstAt >= KNOWN_INCIDENT_END) continue;
    if (session.source !== "Direct" || session.device !== "desktop") continue;
    if (session.meaningfulIntent || session.humanSignal) continue;
    if (session.pageviews > 1 || session.impressions !== 0 || session.heartbeats > 1) continue;
    automated.add(session.id);
  }
  return automated;
}

export const HEADLINE_CONFIDENCE: ReadonlySet<TrafficConfidence> = new Set([
  "high_confidence_human",
  "likely_human",
]);

export function isHeadlineConfidence(label: TrafficConfidence): boolean {
  return HEADLINE_CONFIDENCE.has(label);
}

export type SessionClassification = {
  sessions: Map<string, SessionAgg>;
  confidence: Map<string, TrafficConfidence>;
  counts: ConfidenceCounts;
  /** Internal / test sessions split by why they were set aside. Sums to counts.internal_test. */
  internalOrigins: InternalOriginCounts;
  /** Sessions counted in headline metrics. */
  humanIds: Set<string>;
  /** Sessions matching a burst, known incident, or narrow email-scanner signature. */
  ruleFlagged: Set<string>;
};

/** Classifies every session with the shared traffic-confidence classifier. */
export function classifySessions(rows: SessionEventRow[]): SessionClassification {
  const sessions = buildSessions(rows);
  const list = [...sessions.values()];
  const ruleFlagged = new Set([...classifyAutomation(list), ...classifyKnownIncident(list)]);
  const confidence = new Map<string, TrafficConfidence>();
  const counts = emptyConfidenceCounts();
  const internalOrigins = emptyInternalOriginCounts();
  const humanIds = new Set<string>();

  for (const session of list) {
    const suspectedEmailScanner = isSuspiciousEmailScannerOrigin(session.referrerHost, session.asOrganization);
    if (suspectedEmailScanner) ruleFlagged.add(session.id);
    const label = classifySession({
      internal: session.internalTestTraffic,
      flaggedAutomation: ruleFlagged.has(session.id),
      infrastructureNetwork: isInfrastructureOrganization(session.asOrganization),
      suspectedEmailScanner,
      humanSignal: session.humanSignal,
      meaningfulIntent: session.meaningfulIntent,
      pageviews: session.pageviews,
      distinctPagePaths: session.pagePaths.size || undefined,
      impressions: session.impressions,
      durationMs: Math.max(0, session.lastAt - session.firstAt),
    });
    confidence.set(session.id, label);
    counts[label] += 1;
    if (label === "internal_test") internalOrigins[session.internalOrigin ?? "owner_confirmed_qa"] += 1;
    if (isHeadlineConfidence(label)) humanIds.add(session.id);
  }

  return { sessions, confidence, counts, internalOrigins, humanIds, ruleFlagged };
}
