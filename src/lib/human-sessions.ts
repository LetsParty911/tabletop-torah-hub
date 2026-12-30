// Shared, reporting-only session classification used by every admin analytics
// report. Headline numbers count ONLY sessions whose confidence is
// high_confidence_human or likely_human. Everything else stays in the raw rows
// and is reported as a diagnostic exclusion — nothing is deleted.

import {
  classifySession,
  emptyConfidenceCounts,
  emptyInternalOriginCounts,
  isInfrastructureOrganization,
  isMobileRelayOrganization,
  isOwnerExcludedNetwork,
  isQaTestOrganization,
  strongerInternalOrigin,
  isSuspiciousEmailScannerOrigin,
  type ConfidenceCounts,
  type InternalOrigin,
  type InternalOriginCounts,
  type TrafficConfidence,
} from "./traffic-confidence";
import { isOpenPdfClick } from "./open-pdf-clicks";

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
  city?: string | null;
  region?: string | null;
  country?: string | null;
  metadata?: unknown;
  /**
   * Set only on a compacted row, which stands for several events that are alike
   * in every other classifier column: how many, and when the last one happened.
   * occurred_at is then the first.
   */
  event_count?: number;
  last_occurred_at?: string;
};

/**
 * Every analytics_events column the classifier reads. A loader that leaves one
 * out silently switches a rule off for its report, so loaders build their
 * select list with withClassifierColumns.
 */
export const CLASSIFIER_COLUMNS = [
  "event_name", "occurred_at", "path", "visitor_id", "session_id", "device_type",
  "source_group", "referrer_host", "user_agent", "is_internal", "as_organization",
  "city", "region", "country", "metadata",
] as const;

/** A select list holding every classifier column plus the report's own columns. */
export function withClassifierColumns(columns = ""): string {
  const own = columns.split(",").map((c) => c.trim()).filter(Boolean);
  return [...new Set([...own, ...CLASSIFIER_COLUMNS])].join(", ");
}

/** Passive reader: the viewer page stayed visible and focused this long after the load ... */
export const PASSIVE_READER_MIN_VIEW_MS = 15_000;
/** ... in a visit with no more than this many viewer loads. */
export const PASSIVE_READER_MAX_VIEWER_OPENS = 3;

/** Exact user agent of the 29 Dec 2026 unidentified automation cluster (P11). */
export const CLUSTER_152_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";

const DECLARED_AGENT_UA =
  /(chatgpt-user|chatgpt-agent|claude-user|claude-agent|perplexity-user|oai-searchbot|gptbot|claudebot|claude-searchbot|googlebot|bingbot|applebot|duckduckbot|yandex|facebookexternalhit|whatsapp|telegrambot|slackbot|discordbot|twitterbot|linkedinbot|headless|python|curl|wget|bot\b|crawl|spider)/i;

/** True when a user agent declares itself a crawler, link-preview fetcher or AI agent. */
export function isDeclaredAgentUserAgent(userAgent: string | null | undefined): boolean {
  return !!userAgent && DECLARED_AGENT_UA.test(userAgent);
}

/** Passive-reader evidence for one session (see ConfidenceInput.passivePdfReader). */
export function passiveReaderEvidence(session: SessionAgg): boolean {
  if (session.viewerOpens < 1 || session.viewerOpens > PASSIVE_READER_MAX_VIEWER_OPENS)
    return false;
  if (session.declaredAgentUserAgent || session.clusterSignature) return false;
  if (session.firstViewerOpenAt == null || session.lastHeartbeatAt == null) return false;
  return session.lastHeartbeatAt - session.firstViewerOpenAt >= PASSIVE_READER_MIN_VIEW_MS;
}

/** 10 or more different Open PDF taps inside one second ... */
export const OPEN_PDF_BURST_COUNT = 10;
export const OPEN_PDF_BURST_WINDOW_MS = 1_000;
/** ... in a visit with no human signal that lasted 3 seconds or less. */
export const OPEN_PDF_BURST_MAX_SPAN_SECONDS = 3;

const ACTION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True when any rolling window (both ends included) holds the burst count. */
export function hasOpenPdfBurst(tapTimes: number[]): boolean {
  const times = [...tapTimes].sort((a, b) => a - b);
  for (let i = OPEN_PDF_BURST_COUNT - 1; i < times.length; i += 1) {
    if (times[i]! - times[i - OPEN_PDF_BURST_COUNT + 1]! <= OPEN_PDF_BURST_WINDOW_MS) return true;
  }
  return false;
}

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
  scrollSignals: number;
  /** Open PDF taps: first time seen per visitor and validated action ID. */
  openPdfTaps: Map<string, Map<string, number>>;
  /** At least one event came from the owner's excluded network location. */
  ownerExcludedNetwork: boolean;
  internalTestTraffic: boolean;
  markedInternal: boolean;
  /** Why the session is internal / test; null for every other session. */
  internalOrigin: InternalOrigin | null;
  asOrganization: string | null;
  /** Embedded viewer loads (pdf_open), first load time, and latest heartbeat time. */
  viewerOpens: number;
  firstViewerOpenAt: number | null;
  lastHeartbeatAt: number | null;
  /** A declared crawler, preview fetcher or AI agent user agent was seen. */
  declaredAgentUserAgent: boolean;
  /** The 29 Dec 2026 cluster signature: exact Windows Chrome 152 UA on a Cloudflare network. */
  clusterSignature: boolean;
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
export function buildSessions(rows: SessionEventRow[], options: ClassifyOptions = {}): Map<string, SessionAgg> {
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
        scrollSignals: 0,
        openPdfTaps: new Map(),
        ownerExcludedNetwork: false,
        internalTestTraffic: KNOWN_OWNER_QA_SESSION_IDS.has(sid),
        markedInternal: KNOWN_OWNER_QA_SESSION_IDS.has(sid),
        internalOrigin: KNOWN_OWNER_QA_SESSION_IDS.has(sid) ? "owner_confirmed_qa" : null,
        asOrganization: null,
        viewerOpens: 0,
        firstViewerOpenAt: null,
        lastHeartbeatAt: null,
        declaredAgentUserAgent: false,
        clusterSignature: false,
      };
      sessions.set(sid, session);
    }

    const count = row.event_count ?? 1;
    session.events += count;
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
      const last = row.last_occurred_at ? Date.parse(row.last_occurred_at) : time;
      if (last > session.lastAt) session.lastAt = last;
    }

    if (isDeclaredAgentUserAgent(row.user_agent)) session.declaredAgentUserAgent = true;
    if (
      row.user_agent === CLUSTER_152_USER_AGENT &&
      /cloudflare/.test(row.as_organization?.toLowerCase() ?? "")
    )
      session.clusterSignature = true;

    const name = row.event_name ?? "";
    if (name === "pdf_open" && time) {
      session.viewerOpens += count;
      if (session.firstViewerOpenAt == null || time < session.firstViewerOpenAt)
        session.firstViewerOpenAt = time;
    }
    if (name === "heartbeat" && time) {
      const last = row.last_occurred_at ? Date.parse(row.last_occurred_at) : time;
      if (session.lastHeartbeatAt == null || last > session.lastHeartbeatAt)
        session.lastHeartbeatAt = last;
    }
    if (name === "page_view") {
      session.pageviews += count;
      if (row.path?.trim()) session.pagePaths.add(row.path.trim());
    }
    if (name === "heartbeat") session.heartbeats += count;
    if (name === "publication_impression") session.impressions += count;
    if (name === "human_signal") session.humanSignal = true;
    if (name === "scroll_depth") session.scrollSignals += count;
    if (
      !session.ownerExcludedNetwork &&
      isOwnerExcludedNetwork({ city: row.city, region: row.region, country: row.country, organization: row.as_organization })
    )
      session.ownerExcludedNetwork = true;
    if (name === "publication_click" && time) {
      const meta = (row.metadata ?? null) as Record<string, unknown> | null;
      const actionId = meta?.["action_id"];
      if (isOpenPdfClick({ event_name: name, metadata: meta }) && typeof actionId === "string" && ACTION_ID.test(actionId)) {
        const taps = session.openPdfTaps.get(vid ?? "") ?? new Map<string, number>();
        const key = actionId.toLowerCase();
        taps.set(key, Math.min(time, taps.get(key) ?? time));
        session.openPdfTaps.set(vid ?? "", taps);
      }
    }
    if (MEANINGFUL_INTENT.has(name) || options.extraIntent?.has(name)) {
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
  /** Sessions rejected by the Open PDF burst rule, for diagnostics. */
  openPdfBursts: Set<string>;
  /** Headline sessions counted only by the passive desktop reader rule (a subset of humanIds). */
  passiveReaderIds: Set<string>;
};

export type ClassifyOptions = {
  /** Extra deliberate actions a single report recognises (e.g. song plays). */
  extraIntent?: ReadonlySet<string>;
};

/** Classifies every session with the shared traffic-confidence classifier. */
export function classifySessions(rows: SessionEventRow[], options: ClassifyOptions = {}): SessionClassification {
  const sessions = buildSessions(rows, options);
  const list = [...sessions.values()];
  const ruleFlagged = new Set([...classifyAutomation(list), ...classifyKnownIncident(list)]);
  const confidence = new Map<string, TrafficConfidence>();
  const counts = emptyConfidenceCounts();
  const internalOrigins = emptyInternalOriginCounts();
  const humanIds = new Set<string>();
  const openPdfBursts = new Set<string>();
  const passiveReaderIds = new Set<string>();

  for (const session of list) {
    const suspectedEmailScanner = isSuspiciousEmailScannerOrigin(session.referrerHost, session.asOrganization);
    if (suspectedEmailScanner) ruleFlagged.add(session.id);
    const durationMs = Math.max(0, session.lastAt - session.firstAt);
    const openPdfBurst =
      !session.humanSignal &&
      Math.round(durationMs / 1000) <= OPEN_PDF_BURST_MAX_SPAN_SECONDS &&
      [...session.openPdfTaps.values()].some((taps) => hasOpenPdfBurst([...taps.values()]));
    if (openPdfBurst) {
      openPdfBursts.add(session.id);
      ruleFlagged.add(session.id);
    }
    if (session.ownerExcludedNetwork) ruleFlagged.add(session.id);
    const corroboratedMobileRelay =
      isMobileRelayOrganization(session.asOrganization) &&
      session.device === "mobile" &&
      session.humanSignal &&
      Math.round(durationMs / 1000) >= 30 &&
      session.pageviews >= 2 &&
      session.pagePaths.size >= 2 &&
      session.scrollSignals > 0 &&
      session.heartbeats > 0;
    const input = {
      internal: session.internalTestTraffic,
      flaggedAutomation: ruleFlagged.has(session.id),
      infrastructureNetwork: isInfrastructureOrganization(session.asOrganization),
      suspectedEmailScanner,
      ownerExcludedNetwork: session.ownerExcludedNetwork,
      openPdfBurst,
      corroboratedMobileRelay,
      humanSignal: session.humanSignal,
      meaningfulIntent: session.meaningfulIntent,
      pageviews: session.pageviews,
      distinctPagePaths: session.pagePaths.size || undefined,
      impressions: session.impressions,
      durationMs,
    };
    const passivePdfReader = passiveReaderEvidence(session);
    const label = classifySession({ ...input, passivePdfReader });
    confidence.set(session.id, label);
    counts[label] += 1;
    if (label === "internal_test") internalOrigins[session.internalOrigin ?? "owner_confirmed_qa"] += 1;
    if (isHeadlineConfidence(label)) {
      humanIds.add(session.id);
      // Reported separately so dashboards can show how many readers the passive rule added.
      if (passivePdfReader && !isHeadlineConfidence(classifySession(input)))
        passiveReaderIds.add(session.id);
    }
  }

  return {
    sessions,
    confidence,
    counts,
    internalOrigins,
    humanIds,
    ruleFlagged,
    openPdfBursts,
    passiveReaderIds,
  };
}
