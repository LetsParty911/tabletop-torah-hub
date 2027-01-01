import { summarizeFeatureAdoption, summarizeInstallCalendar } from "@/lib/feature-adoption";
import { buildCollectionWindowsR3, comparisonUnavailableText, findCollectionIndex, matchedCollectionComparison, type CollectionUpload, type CollectionWindowR3 } from "@/lib/collection-windows";
import { summarizePdfReachByDevice } from "@/lib/pdf-device-reach";
import { summarizePdfDeliveryStages } from "@/lib/pdf-delivery-stages";
import { buildPdfLifecycle, type LifecycleRow } from "@/lib/pdf-lifecycle";
import { publicationPdfActivity, type PdfCatalogEntry } from "@/lib/publication-pdf-activity";
import { repairPublicationIdentity } from "@/lib/pdf-title-repair";
import { summarizeBundleDownloads } from "@/lib/bundle-reporting";
import { summarizeOriginalsReadership } from "@/lib/originals-readership";
import { isClientNewVisitorEvidence, isClientReturningEvidence } from "@/lib/visitor-return-evidence";
import { summarizeNoahideResources } from "@/lib/noahide-resources-analytics";
import { countSukkahSignDownloads } from "@/lib/sukkah-sign-downloads";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { evaluateDailyHealth } from "@/lib/analytics-health-daily";
import { channelReport, comparisonWindows, firstSeenByVisitor, reconcilePdfActions, summarizeWindow } from "@/lib/engagement-report";
import {
  CONFIDENCE_EXPLANATIONS,
  CONFIDENCE_LABELS,
  INTERNAL_ORIGIN_LABELS,
  classifySession,
  emptyConfidenceCounts,
  type TrafficConfidence,
} from "@/lib/traffic-confidence";
import {
  computeCohorts,
  computeWeeklyLoyalty,
  qualifiedRetentionTimelines,
  loadCompleteRetentionRows,
} from "@/lib/retention-cohorts";
import { aggregatePublications } from "@/lib/publication-funnel";
import { weeklyReaderLoyalty } from "@/lib/weekly-reader-loyalty";
import { sevenWeekAudience } from "@/lib/seven-week-audience";
import { isOpenPdfClick, openPdfClicksForReport, shapeOpenPdfClickDetails } from "@/lib/open-pdf-clicks";
import { describeRecentStoryAction } from "@/lib/recent-story";
import { pdfEventLabel } from "@/lib/pdf-reporting";
import { reconcilePdfRoutes, pdfAccessActions, summarizePdfAccess, pdfOpenRate, type PdfAccessSummary } from "@/lib/pdf-access";
import { withGlobalPdfAttribution } from "@/lib/pdf-attribution-context.server";
import { DEFAULT_MAX_ROWS, eachPage, mapInOrder, readAllRows, sharedStrings } from "@/lib/read-all-rows";
import { buildOverview } from "@/lib/overview-analytics";
import { summarizeVisitorInsights } from "@/lib/visitor-insights";
import { summarizeGeoInsights } from "@/lib/geo-insights";
import { summarizeHomepageSharing } from "@/lib/homepage-sharing";
import { buildReadingJourney } from "@/lib/reading-journey";
import { summarizeAggregateEngagement } from "@/lib/aggregate-engagement";
import { summarizeBehavioralIntelligence } from "@/lib/behavioral-intelligence";
import {
  classifyAutomation,
  classifyKnownIncident,
  classifySessions,
  CLASSIFIER_COLUMNS,
  withClassifierColumns,
} from "@/lib/human-sessions";
import { BOT_PATTERN_EXPLANATIONS, BOT_PATTERN_LABELS, BOT_PATTERNS, summarizeBotPatternsByDay } from "@/lib/bot-patterns";
import { missingColumnName } from "@/lib/missing-column";
import { qualifyNewcomers } from "@/lib/newcomer-qualification";
import { loadNewcomerData, publishingWeekStart } from "@/lib/newcomer-data.server";
import {
  weekToDatePair,
  buildChangeObservations,
  buildObservations,
  formatDayLabel,
  formatWindowLabel,
  hasComparableBaseline,
  newYorkDayWindow,
  addDaysToDayKey,
  newYorkDayKey,
  startOfNewYorkDay,
  previousCompletedDayKey,
  priorWeekDayKey,
  recentCompletedDayKeys,
  selectCollectionReportWindows,
} from "@/lib/admin-reports";

export type EventRow = {
  event_id?: string | null;
  event_name: string | null;
  occurred_at: string;
  visitor_id: string | null;
  session_id: string | null;
  is_new_visitor: boolean | null;
  path: string | null;
  publication_id: string | null;
  publication_title: string | null;
  publication_series?: string | null;
  publisher?: string | null;
  parsha?: string | null;
  device_type: string | null;
  source_group: string | null;
  country?: string | null;
  region?: string | null;
  city?: string | null;
  postal_code?: string | null;
  referrer_host?: string | null;
  referrer_url?: string | null;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  is_internal?: boolean | null;
  geo_source?: string | null;
  geo_provider?: string | null;
  geo_reliability?: string | null;
  network_type?: string | null;
  as_organization?: string | null;
  asn?: number | null;
  metadata?: Record<string, unknown> | null;
  pdfAccessAttribution?: import("@/lib/pdf-access").PdfAccessRow["pdfAccessAttribution"];
  user_agent?: string | null;
  accept_language?: string | null;
};

type WindowDef = CollectionWindowR3;



async function requireAnalyticsAdmin(accessToken: string) {
  const { createClient } = await import("@supabase/supabase-js");
  const cloudUrl = process.env.SUPABASE_URL;
  const cloudKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!cloudUrl || !cloudKey) throw new Error("Server misconfigured: Supabase credentials missing");

  const cloud = createClient(cloudUrl, cloudKey, {
    auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const { data, error } = await cloud.auth.getUser(accessToken);
  if (error || !data.user) throw new Error("Not authenticated");

  const email = (data.user.email ?? "").toLowerCase();
  const allow = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  if (!email || !allow.includes(email)) throw new Error("Forbidden");
}

// R3: year-safe collection identity, ordered by first upload (see lib/collection-windows).
function buildCollectionWindows(rows: readonly CollectionUpload[]): WindowDef[] {
  return buildCollectionWindowsR3(rows);
}

const BASE_COLUMNS =
  "event_id, event_name, occurred_at, visitor_id, session_id, is_new_visitor, path, publication_id, publication_title, publication_series, publisher, device_type, source_group, country, region, city, postal_code, referrer_host, referrer_url, utm_source, utm_medium, utm_campaign, metadata, user_agent";

// Newer columns. Some environments may not have every one of them yet, so the
// first query probes once and the answer is cached for the worker instance.
const EXTRA_COLUMNS =
  "utm_content, is_internal, geo_source, geo_provider, geo_reliability, network_type, as_organization, accept_language, ip_address, asn";

// Only these may be left out, and only when the database says the column does
// not exist. Everything the classifier reads is required.
const OPTIONAL_COLUMNS: ReadonlySet<string> = new Set(
  ["utm_content", "geo_source", "geo_provider", "geo_reliability", "network_type", "accept_language", "parsha"],
);

let cachedColumns: string | null = null;

async function eventColumns(): Promise<string> {
  if (cachedColumns) return cachedColumns;
  const admin = getSupabaseAdmin();
  let wanted = `${BASE_COLUMNS}, ${EXTRA_COLUMNS}, parsha`.split(", ");
  // Bounded: each extra round removes one optional column.
  for (;;) {
    const probe = await admin.from("analytics_events").select(wanted.join(", ")).limit(1);
    if (!probe.error) {
      cachedColumns = wanted.join(", ");
      return cachedColumns;
    }
    const missing = missingColumnName(probe.error);
    // A timeout, a refusal or a missing required column: cache nothing and fail,
    // rather than report counts that skipped a rule.
    if (!missing || !OPTIONAL_COLUMNS.has(missing) || !wanted.includes(missing))
      throw new Error(probe.error.message);
    wanted = wanted.filter((column) => column !== missing);
  }
}

async function fetchEventsBetween(start: string, end: string): Promise<EventRow[]> {
  const admin = getSupabaseAdmin();
  const out: EventRow[] = [];
  const pageSize = 1000;
  const columns = await eventColumns();

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin
      .from("analytics_events")
      .select(columns)
      .gte("occurred_at", start)
      .lt("occurred_at", end)
      .order("occurred_at", { ascending: true })
      .order("event_id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as EventRow[];
    out.push(...page);
    if (page.length < pageSize) break;
  }
  return withGlobalPdfAttribution(out, admin);
}

export type UsedTorahReason = "Opened a PDF" | "Requested a download" | "Clicked Open PDF" | "Shared Torah" | "Signed up";

type UsedTorahEvent = string | { event_name: string | null; metadata?: Record<string, unknown> | null };

/** True when an event record itself is a Used Torah qualifying action. */
export function isUsedTorahEvent(event: { event_name: string | null; metadata?: Record<string, unknown> | null }): boolean {
  const name = event.event_name ?? "";
  return ["download", "download_served", "pdf_open", "share_click", "signup"].includes(name) || isOpenPdfClick({ event_name: name, metadata: event.metadata ?? null });
}

/**
 * Used Torah reason from actual event records. Accepts bare event names for
 * backwards compatibility (a bare name can never be a tagged Open PDF click,
 * since that requires metadata.action === "open_pdf").
 */
export function usedTorahQualification(events: UsedTorahEvent[]): UsedTorahReason | null {
  const recs = events.map((e) => (typeof e === "string" ? { event_name: e, metadata: null } : e));
  const names = recs.map((r) => r.event_name ?? "");
  if (names.includes("download") || names.includes("download_served")) return "Requested a download";
  if (names.includes("pdf_open")) return "Opened a PDF";
  if (recs.some((r) => isOpenPdfClick({ event_name: r.event_name, metadata: r.metadata ?? null }))) return "Clicked Open PDF";
  if (names.includes("share_click")) return "Shared Torah";
  if (names.includes("signup")) return "Signed up";
  return null;
}

/** Distinct visitors with at least one Used Torah session (each visitor counted once). */
export function usedTorahVisitorIds(sessions: Array<{ visitorId: string | null; events: UsedTorahEvent[] }>): Set<string> {
  const out = new Set<string>();
  for (const s of sessions) if (s.visitorId && usedTorahQualification(s.events)) out.add(s.visitorId);
  return out;
}

function visitorIds(rows: EventRow[]): string[] {
  return [
    ...new Set(rows.map((row) => row.visitor_id?.trim()).filter((id): id is string => Boolean(id))),
  ];
}

async function fetchPriorVisitors(ids: string[], before: string): Promise<Set<string>> {
  const admin = getSupabaseAdmin();
  const prior = new Set<string>();
  const pageSize = 1000;

  for (let index = 0; index < ids.length; index += 75) {
    const batch = ids.slice(index, index + 75);
    if (!batch.length) continue;

    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await admin
        .from("analytics_events")
        .select("visitor_id, occurred_at")
        .in("visitor_id", batch)
        .lt("occurred_at", before)
        .order("occurred_at", { ascending: true })
        .order("event_id", { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (error) throw new Error(error.message);
      const page = (data ?? []) as Array<{ visitor_id: string | null; occurred_at: string }>;
      for (const row of page) {
        if (row.visitor_id) prior.add(row.visitor_id);
      }
      if (page.length < pageSize || batch.every((id) => prior.has(id))) break;
    }
  }
  return prior;
}


/** Flat Counted-PDF-open figures shared by every report surface. */
export function pdfAccessFigures(s: PdfAccessSummary, humanSessions: number) {
  return {
    countedPdfOpens: s.counted,
    countedPdfOpenVisitors: s.visitors,
    countedPdfOpenSessions: s.sessionsWithAccess.size,
    countedUniquePdfs: s.uniquePublications,
    pdfOpenRate: pdfOpenRate(s.sessionsWithAccess.size, humanSessions),
    pdfAccessRaw: s.rawActions,
    pdfAccessExcludedNonHuman: s.excludedNonHuman,
    pdfAccessExcludedNoVisitorId: s.excludedNoVisitorId,
    pdfAccessMissingPublicationId: s.countedMissingPublicationId,
    pdfAccessByKind: s.byKind,
  };
}

export function summarizeCanonical(rows: EventRow[], priorVisitors = new Set<string>()) {
  // Headline counts use ONLY high_confidence_human + likely_human sessions.
  const classified = classifySessions(rows);
  const allSessions = classified.sessions;
  const excluded = new Set([...allSessions.keys()].filter((id) => !classified.humanIds.has(id)));
  const allAutomated = new Set([...allSessions.keys()].filter((id) => classified.confidence.get(id) === "suspected_automation"));
  const internalOnly = new Set([...allSessions.keys()].filter((id) => classified.confidence.get(id) === "internal_test"));
  const uncertain = new Set([...allSessions.keys()].filter((id) => classified.confidence.get(id) === "uncertain"));

  const rawSessions = allSessions.size;
  const rawVisitors = new Set<string>();
  for (const session of allSessions.values()) {
    if (session.visitorId) rawVisitors.add(session.visitorId);
  }

  const kept = [...allSessions.values()].filter((session) => !excluded.has(session.id));
  const keptIds = new Set(kept.map((session) => session.id));
  const openPdf = openPdfClicksForReport(rows, keptIds);
  const pdfAccess = summarizePdfAccess(rows, keptIds);
  const keptRows = rows.filter((row) => {
    const sid = row.session_id?.trim();
    return sid ? keptIds.has(sid) : false;
  });

  const visitors = new Set<string>();
  const returningVisitors = new Set<string>();
  const sourceSessions = new Map<string, Set<string>>();
  const deviceSessions = new Map<string, Set<string>>();
  const pageMap = new Map<string, { pageviews: number; sessions: Set<string> }>();
  const uniquePdfDownloads = new Set<string>();
  const downloadActionIds = new Set<string>();

  for (const row of keptRows) {
    const sid = row.session_id?.trim();
    if (!sid) continue;
    const vid = row.visitor_id?.trim() || null;
    if (vid) {
      visitors.add(vid);
      if (priorVisitors.has(vid) || isClientReturningEvidence(row)) returningVisitors.add(vid);
    }

    const name = row.event_name ?? "";
    if (name === "page_view") {
      const path = row.path?.trim() || "/";
      const page = pageMap.get(path) ?? { pageviews: 0, sessions: new Set<string>() };
      page.pageviews += 1;
      page.sessions.add(sid);
      pageMap.set(path, page);
    }
    if (name === "download" || name === "download_served") {
      const publication = row.publication_id?.trim() || row.publication_title?.trim() || "unknown";
      const rawActionId = row.metadata?.["action_id"];
      const actionId = typeof rawActionId === "string" ? rawActionId.trim() : "";
      downloadActionIds.add(actionId || `${name}::${sid}::${publication}`);
      uniquePdfDownloads.add(`${sid}::${publication}`);
    }
  }

  for (const session of kept) {
    const sourceSet = sourceSessions.get(session.source) ?? new Set<string>();
    sourceSet.add(session.id);
    sourceSessions.set(session.source, sourceSet);

    const deviceSet = deviceSessions.get(session.device) ?? new Set<string>();
    deviceSet.add(session.id);
    deviceSessions.set(session.device, deviceSet);
  }

  const downloadingSessions = kept.filter((session) => session.downloaded).length;
  const pdfAccessingSessions = kept.filter((session) => session.accessedPdf).length;
  const engagedSessions = kept.filter(
    (session) => session.engaged || session.pageviews >= 2,
  ).length;

  return {
    pageviews: keptRows.filter((row) => row.event_name === "page_view").length,
    sessions: kept.length,
    uniqueVisitors: visitors.size,
    rawSessions,
    rawUniqueVisitors: rawVisitors.size,
    filteredAutomationSessions: allAutomated.size,
    filteredInternalSessions: internalOnly.size,
    filteredUncertainSessions: uncertain.size,
    returningVisitors: returningVisitors.size,
    engagedSessions,
    pdfAccessingSessions,
    downloadingSessions,
    uniquePdfDownloads: uniquePdfDownloads.size,
    downloadActions: downloadActionIds.size,
    openPdfClicks: openPdf.total,
    uniquePdfsOpened: openPdf.uniquePublications,
    uniquePdfClickVisitors: openPdf.uniqueVisitors,
    rawOpenPdfClicks: openPdf.rawTotal,
    /** Historical audit only — kept for compatibility, not a headline. */
    downloadConversion: kept.length ? downloadingSessions / kept.length : 0,
    ...pdfAccessFigures(pdfAccess, kept.length),
    sources: [...sourceSessions.entries()]
      .map(([label, set]) => ({ label, sessions: set.size }))
      .sort((a, b) => b.sessions - a.sessions),
    devices: [...deviceSessions.entries()]
      .map(([label, set]) => ({ label, sessions: set.size }))
      .sort((a, b) => b.sessions - a.sessions),
    topPages: [...pageMap.entries()]
      .map(([path, value]) => ({ path, pageviews: value.pageviews, sessions: value.sessions.size }))
      .sort((a, b) => b.pageviews - a.pageviews || b.sessions - a.sessions)
      .slice(0, 10),
  };
}

export type AnalyticsReportRange = "week" | "1h" | "4h" | "24h" | "today" | "yesterday" | "collection" | "7d" | "30d" | "custom";

type ReportDetail = {
  sessionId: string;
  visitorId: string | null;
  at: string;
  event: string;
  path: string | null;
  publication: string | null;
  source: string;
  reason: string | null;
  publicationId?: string | null;
  device?: string | null;
  location?: string | null;
  referrer?: string | null;
};

function reportWindow(range: AnalyticsReportRange, collection: WindowDef | null, custom?: { start?: string; end?: string }) {
  const end = new Date(Date.now() + 60_000).toISOString();
  if (range === "custom" && custom?.start) {
    const cEnd = custom.end && Date.parse(custom.end) < Date.parse(end) ? custom.end : end;
    const fmt = (v: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(v));
    return { start: custom.start, end: cEnd, label: `${fmt(custom.start)} – ${fmt(cEnd)} ET` };
  }
  if (range === "collection" && collection) return { start: collection.start, end, label: collection.parsha };
  if (range === "today") return { start: startOfTodayNewYork(), end, label: "Today" };
  if (range === "yesterday") {
    // DST-safe completed New York calendar day (23h/25h on change days).
    const day = previousCompletedDayKey();
    const w = newYorkDayWindow(day);
    return { start: w.start, end: w.end, label: "Yesterday" };
  }
  const hours = range === "1h" ? 1 : range === "4h" ? 4 : range === "24h" ? 24 : range === "30d" ? 24 * 30 : 24 * 7;
  return {
    start: new Date(Date.now() - hours * 60 * 60 * 1000).toISOString(),
    end,
    label: range === "1h" ? "Last hour" : range === "4h" ? "Last 4 hours" : range === "24h" ? "Last 24 hours" : range === "30d" ? "Last 30 days" : "Last 7 days",
  };
}

/** The immediately preceding comparable period. */
function priorReportWindow(range: AnalyticsReportRange, window: { start: string; end: string }) {
  if (range === "yesterday") return newYorkDayWindow(addDaysToDayKey(previousCompletedDayKey(), -1));
  if (range === "today") {
    // Yesterday from its New York midnight up to the same elapsed time.
    const start = newYorkDayWindow(addDaysToDayKey(previousCompletedDayKey(), 0)).start;
    const elapsed = Date.now() - Date.parse(window.start);
    return { start, end: new Date(Math.min(Date.parse(start) + elapsed, Date.parse(window.start))).toISOString() };
  }
  const end = Math.min(Date.now(), Date.parse(window.end));
  const duration = end - Date.parse(window.start);
  return { start: new Date(Date.parse(window.start) - duration).toISOString(), end: window.start };
}

/**
 * Approximate, network-derived location wording. Never presented as an exact
 * address: a carrier, VPN or datacentre exit produces a plausible-looking city
 * that is not where the reader is sitting.
 */
export function describeLocation(place: string, row: Pick<EventRow, "geo_reliability" | "network_type" | "geo_source">): string {
  const network = row.network_type?.trim().toLowerCase() ?? "";
  const reliability = row.geo_reliability?.trim().toLowerCase() ?? "";
  if (network && network !== "standard" && network !== "unknown")
    return `${place} — ${network} network location, low reliability`;
  if (reliability === "low") return `${place} — network location, low reliability`;
  if (row.geo_source === "country_only") return `${place} — country only`;
  return `${place} — approximate network location`;
}

export function buildAnalyticsReport(rows: EventRow[], priorVisitors: Set<string>, window?: { start: string; end: string }, catalog: PdfCatalogEntry[] = []) {
  // Shared classifier: only high_confidence_human + likely_human count.
  const classified = classifySessions(rows);
  const allSessions = classified.sessions;
  const confidenceBySession = classified.confidence;
  const confidenceCounts = classified.counts;
  const keptSessions = [...allSessions.values()].filter((session) => classified.humanIds.has(session.id));
  const keptIds = classified.humanIds;
  const markedInternalSessions = [...allSessions.values()].filter((s) => s.markedInternal).length;
  const keptRows = rows.filter((row) => Boolean(row.session_id && keptIds.has(row.session_id.trim())));
  const canonical = summarizeCanonical(rows, priorVisitors);
  const pdfAccess = summarizePdfAccess(rows, keptIds);
  const countedRows = new Set<EventRow>(pdfAccess.countedActions.map((a) => a.row));
  const rowsBySession = new Map<string, EventRow[]>();
  for (const row of keptRows) {
    const sid = row.session_id?.trim();
    if (!sid) continue;
    const list = rowsBySession.get(sid) ?? [];
    list.push(row);
    rowsBySession.set(sid, list);
  }

  const detailFor = (row: EventRow, reason: string | null = null): ReportDetail => ({
    sessionId: row.session_id?.trim() ?? "",
    visitorId: row.visitor_id?.trim() || null,
    at: row.occurred_at,
    event: row.event_name ?? "unknown",
    path: row.path,
    publication: row.publication_title?.trim() || row.publication_id?.trim() || null,
    source: row.source_group?.trim() || "Direct",
    reason: reason ?? (["publication_click", "pdf_open", "download", "download_served", "pdf_route_result", "print_click"].includes(row.event_name ?? "") ? pdfEventLabel(row.event_name ?? "", row.metadata) : null),
    publicationId: row.publication_id?.trim() || null,
    device: row.device_type?.trim() || null,
    location: [row.city, row.region, row.country].map((part) => part?.trim()).filter(Boolean).join(", ") || null,
    referrer: row.referrer_host?.trim() || null,
  });

  const sessionDetails = keptSessions.map((session) => {
    const events = rowsBySession.get(session.id) ?? [];
    const reason = usedTorahQualification(events);
    return {
      sessionId: session.id,
      visitorId: session.visitorId,
      startedAt: new Date(session.firstAt).toISOString(),
      source: session.source,
      device: session.device,
      pageviews: session.pageviews,
      engaged: session.engaged || session.pageviews >= 2,
      usedTorah: Boolean(reason),
      usedTorahReason: reason,
      events: events.map((row) => detailFor(row, reason)),
    };
  });
  const usedSessions = sessionDetails.filter((session) => session.usedTorah);
  const usedVisitors = usedTorahVisitorIds(keptSessions.map((session) => ({ visitorId: session.visitorId, events: rowsBySession.get(session.id) ?? [] })));
  const returning = new Set<string>();
  for (const row of keptRows) {
    const vid = row.visitor_id?.trim();
    if (vid && (priorVisitors.has(vid) || isClientReturningEvidence(row))) returning.add(vid);
  }

  const publications = aggregatePublications(keptRows, priorVisitors);
  const campaigns = new Map<string, { sessions: Set<string>; variants: Map<string, Set<string>> }>();
  const utmSources = new Map<string, Set<string>>();
  const locations = new Map<string, Set<string>>();
  const searches: Array<{ term: string; at: string; sessionId: string; ledToContent: boolean }> = [];

  for (const row of keptRows) {
    const sid = row.session_id?.trim();
    if (!sid) continue;

    const utmSource = row.utm_source?.trim().toLowerCase();
    if (utmSource) {
      const label = row.utm_medium?.trim()
        ? `${utmSource} / ${row.utm_medium.trim().toLowerCase()}`
        : utmSource;
      const set = utmSources.get(label) ?? new Set<string>();
      set.add(sid);
      utmSources.set(label, set);
    }

    // Same source/medium/campaign always groups together; utm_content is kept
    // as a variant breakdown underneath it, never as a separate campaign.
    const campaignParts = [row.utm_source, row.utm_medium, row.utm_campaign]
      .map((part) => part?.trim()).filter(Boolean);
    if (campaignParts.length) {
      const label = campaignParts.join(" / ");
      const entry = campaigns.get(label) ?? { sessions: new Set<string>(), variants: new Map<string, Set<string>>() };
      entry.sessions.add(sid);
      const variant = row.utm_content?.trim();
      if (variant) {
        const variantSet = entry.variants.get(variant) ?? new Set<string>();
        variantSet.add(sid);
        entry.variants.set(variant, variantSet);
      }
      campaigns.set(label, entry);
    }
    const place = [row.city, row.region, row.country].map((part) => part?.trim()).filter(Boolean).join(", ");
    if (place) {
      const location = describeLocation(place, row);
      const set = locations.get(location) ?? new Set<string>();
      set.add(sid);
      locations.set(location, set);
    }
    if (row.event_name === "search") {
      const metadata = row.metadata ?? {};
      const value = metadata["query"] ?? metadata["term"] ?? metadata["q"];
      if (typeof value === "string" && value.trim()) {
        const laterContent = (rowsBySession.get(sid) ?? []).some(
          (event) => event.occurred_at >= row.occurred_at && ["publication_click", "pdf_open", "download"].includes(event.event_name ?? ""),
        );
        searches.push({ term: value.trim(), at: row.occurred_at, sessionId: sid, ledToContent: laterContent });
      }
    }
  }

  // Correlate user-initiated download actions with served download requests.
  const actionId = (row: EventRow): string | null => {
    const value = (row.metadata ?? {})["action_id"];
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };
  const actionIds = new Set<string>();
  const servedActions = new Set<string>();
  for (const row of keptRows) {
    const id = actionId(row);
    if (!id) continue;
    if (row.event_name === "download") actionIds.add(id);
    if (row.event_name === "download_served") servedActions.add(id);
  }
  const matchedActions = new Set([...actionIds].filter((id) => servedActions.has(id)));

  // Click-correlated PDF route results are *server validation*, not verified
  // CDN transfer or document reading. Kept separate from PDF open headlines.
  const pdfRouteResults = keptRows.filter((row) => row.event_name === "pdf_route_result");
  const pdfRedirectsIssued = pdfRouteResults.filter((row) => row.metadata?.["http_status"] === 302).length;
  const pdfRouteFailures = pdfRouteResults.filter((row) => [404, 500].includes(Number(row.metadata?.["http_status"]))).length;

  // Plain-English, factual sentences about recent meaningful visits.
  const recentStories = sessionDetails
    .filter((session) => session.usedTorah || session.engaged)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, 8)
    .map((session) => {
      const events = session.events;
      const titles = [...new Set(events.map((event) => event.publication).filter(Boolean))].slice(0, 2);
      const did = describeRecentStoryAction({
        usedTorahReason: session.usedTorahReason,
        pageviews: session.pageviews,
        events: session.events,
      });
      const confidenceLabel = CONFIDENCE_LABELS[confidenceBySession.get(session.sessionId) ?? "uncertain"];
      return {
        at: session.startedAt,
        text: `A ${session.device} visitor arriving from ${session.source} ${did}${titles.length ? ` (${titles.join(", ")})` : ""}. Classified ${confidenceLabel.toLowerCase()}.`,
      };
    });

  const openPdf = openPdfClicksForReport(rows, keptIds);
  const metricDetails = {
    openPdfClicks: shapeOpenPdfClickDetails(openPdf.keptRows, (row) => detailFor(row, "Clicked the Open PDF button")),
    people: keptRows.filter((row, index, list) => row.visitor_id && list.findIndex((other) => other.visitor_id === row.visitor_id) === index).map((row) => detailFor(row)),
    usedTorah: usedSessions.flatMap((session) => (rowsBySession.get(session.sessionId) ?? []).filter((row) => row.event_name !== "download_served" && isUsedTorahEvent(row)).map((row) => detailFor(row, session.usedTorahReason))),
    pdfOpens: keptRows.filter((row) => row.event_name === "pdf_open").map((row) => detailFor(row)),
    downloads: keptRows.filter((row) => row.event_name === "download").map((row) => detailFor(row)),
    returning: keptRows.filter((row, index, list) => row.visitor_id && returning.has(row.visitor_id) && list.findIndex((other) => other.visitor_id === row.visitor_id) === index).map((row) => detailFor(row)),
    engaged: sessionDetails.filter((session) => session.engaged).flatMap((session) => session.events.slice(0, 1)),
    downloadsServed: keptRows.filter((row) => row.event_name === "download_served").map((row) => detailFor(row, "PDF redirect issued (not confirmed download or reading)")),
    countedPdfOpens: [...pdfAccess.countedActions].reverse().map((a) => detailFor(a.row, a.kind === "open_pdf_click" ? "Clicked Open PDF (attempted open)" : a.kind === "download_served" ? "Historical PDF redirect issued (not confirmed download)" : "Historical download request/action")),
  };

  // Attribution of counted PDF opens by grouped source and named campaign.
  const pdfBySource = new Map<string, number>();
  const pdfByCampaign = new Map<string, number>();
  for (const a of pdfAccess.countedActions) {
    const src = a.row.source_group?.trim() || "Direct";
    pdfBySource.set(src, (pdfBySource.get(src) ?? 0) + 1);
    const camp = [a.row.utm_source, a.row.utm_medium, a.row.utm_campaign].map((p) => p?.trim()).filter(Boolean).join(" / ");
    if (camp) pdfByCampaign.set(camp, (pdfByCampaign.get(camp) ?? 0) + 1);
  }
  const toCountRows = (m: Map<string, number>) => [...m.entries()].map(([label, opens]) => ({ label, opens })).sort((a, b) => b.opens - a.opens || a.label.localeCompare(b.label));

  const overview = buildOverview({
    rows: keptRows,
    sessions: keptSessions,
    returningVisitors: returning,
    windowStart: window?.start ?? rows[0]?.occurred_at ?? new Date().toISOString(),
    windowEnd: window?.end ?? new Date().toISOString(),
    countedPdfAccess: countedRows,
  });

  return {
    overview,
    visitorInsights: summarizeVisitorInsights(keptRows, countedRows, returning),
    geoInsights: summarizeGeoInsights(keptRows),
    noahideResources: summarizeNoahideResources(rows, priorVisitors, classified),
    homepageSharing: summarizeHomepageSharing(keptRows, countedRows),
    bundleDownloads: summarizeBundleDownloads(keptRows),
    featureAdoption: summarizeFeatureAdoption(keptRows, (() => {
      // R3: sessions with a Used Torah qualifying action, to separate feature-only use.
      const qualified = new Set<string>();
      for (const [sid, list] of rowsBySession) if (usedTorahQualification(list)) qualified.add(sid);
      return qualified;
    })()),
    // Uncertain, non-rule-flagged activity stays a diagnostic, never a reader count.
    unqualifiedInstallCalendar: summarizeInstallCalendar(rows.filter(row => {
      const sid = row.session_id?.trim();
      return !!sid && confidenceBySession.get(sid) === "uncertain" && !classified.ruleFlagged.has(sid);
    })),
    originalsReadership: summarizeOriginalsReadership(
      keptRows,
      new Set([...confidenceBySession.entries()].filter(([, level]) => level === "high_confidence_human").map(([id]) => id)),
      pdfAccess.countedActions,
    ),
    readingJourney: buildReadingJourney(rows, keptIds),
    aggregateEngagement: summarizeAggregateEngagement(keptRows, keptSessions),
    behavioralIntelligence: summarizeBehavioralIntelligence(keptRows, keptSessions, catalog),
    metrics: {
      people: canonical.uniqueVisitors,
      usedTorah: usedVisitors.size,
      pdfOpens: metricDetails.pdfOpens.length,
      openPdfClicks: openPdf.total,
      openPdfClicksRaw: openPdf.rawTotal,
      uniquePdfsOpened: openPdf.uniquePublications,
      ...pdfAccessFigures(pdfAccess, canonical.sessions),
      /** Historical audit only: user-initiated download actions (uncapped). */
      downloads: canonical.downloadActions,
      sessions: canonical.sessions,
      engagedSessions: canonical.engagedSessions,
      returningReaders: returning.size,
      signups: keptRows.filter((row) => row.event_name === "signup").length,
      // Visitor-level partition, not a sum of first/returning session flags:
      // a browser with both session types in this window belongs to returning only.
      newVisitors: canonical.uniqueVisitors - returning.size,
      // A served download request means the application validated the
      // publication and issued the redirect. It is not proof the file finished.
      downloadsServed: servedActions.size,
      downloadActionsMatched: matchedActions.size,
      downloadActionsUnmatched: Math.max(0, actionIds.size - matchedActions.size),
      servedWithoutAction: [...servedActions].filter((id) => !actionIds.has(id)).length,
      pdfRedirectsIssued,
      pdfRouteFailures,
      pdfRouteTracked: pdfRouteResults.length,
      chooserSelections: keptRows.filter((row) => row.event_name === "chooser_select").length,
      recommendationClicks: keptRows.filter((row) => row.event_name === "recommendation_click").length,
      myTableAdds: keptRows.filter((row) => row.event_name === "my_table_add").length,
      myTableOpens: keptRows.filter((row) => row.event_name === "my_table_open").length,
    },
    confidence: {
      counts: confidenceCounts,
      labels: CONFIDENCE_LABELS,
      explanations: CONFIDENCE_EXPLANATIONS,
      markedInternalSessions,
      internalOrigins: classified.internalOrigins,
      internalOriginLabels: INTERNAL_ORIGIN_LABELS,
    },
    // P36: every set-aside session carries one bot pattern; a daily card
    // shows them side by side (New York days, newest first).
    botPatterns: {
      order: BOT_PATTERNS,
      labels: BOT_PATTERN_LABELS,
      explanations: BOT_PATTERN_EXPLANATIONS,
      totals: classified.patternCounts,
      byDay: summarizeBotPatternsByDay(
        [...classified.patterns].map(([id, pattern]) => ({ firstAt: allSessions.get(id)?.firstAt ?? 0, pattern })),
      ),
    },
    recentStories,
    raw: { sessions: canonical.rawSessions, visitors: canonical.rawUniqueVisitors },
    filteredAutomationSessions: canonical.filteredAutomationSessions,
    filteredInternalSessions: canonical.filteredInternalSessions,
    filteredUncertainSessions: canonical.filteredUncertainSessions,
    details: metricDetails,
    sessions: sessionDetails,
    recentActivity: keptRows.slice(-20).reverse().map((row) => detailFor(row)),
    sources: canonical.sources,
    devices: canonical.devices,
    publications,
    utmSources: [...utmSources.entries()].map(([label, set]) => ({ label, sessions: set.size })).sort((a, b) => b.sessions - a.sessions),
    campaigns: [...campaigns.entries()]
      .map(([label, entry]) => ({
        label,
        sessions: entry.sessions.size,
        variants: [...entry.variants.entries()]
          .map(([content, set]) => ({ content, sessions: set.size }))
          .sort((a, b) => b.sessions - a.sessions),
      }))
      .sort((a, b) => b.sessions - a.sessions),
    locations: [...locations.entries()].map(([label, set]) => ({ label, sessions: set.size })).sort((a, b) => b.sessions - a.sessions).slice(0, 20),
    searches: searches.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50),
    publicationActivity: publicationPdfActivity(rows, keptIds, catalog, window),
    pdfAccess: {
      counted: pdfAccess.counted,
      byPublication: pdfAccess.byPublication,
      bySource: toCountRows(pdfBySource),
      byCampaign: toCountRows(pdfByCampaign),
      automaticPreviews: pdfAccess.automaticPreviews,
      routeAudit: reconcilePdfRoutes(pdfRouteResults, pdfAccess.countedActions),
      byDevice: summarizePdfReachByDevice(keptSessions, keptRows, pdfAccess.sessionsWithAccess),
      // Requests, redirects, automatic loads and assembled print copies, kept apart.
      stages: summarizePdfDeliveryStages(keptSessions, keptRows, returning),
      // P42: lifecycle stages paired by action ID, retries collapsed (kept, non-internal sessions only).
      lifecycle: buildPdfLifecycle(keptRows as unknown as LifecycleRow[]),
      byKind: pdfAccess.byKind,
      possibleLegacyOverlapRedirects: pdfAccess.possibleLegacyOverlapRedirects,
      legacyDownloadRequestsWithoutActionId: pdfAccess.legacyDownloadRequestsWithoutActionId,
    },
    openPdfClicks: {
      total: openPdf.total,
      rawTotal: openPdf.rawTotal,
      excluded: openPdf.excluded,
      uniqueSessions: openPdf.uniqueSessions,
      uniqueVisitors: openPdf.uniqueVisitors,
      uniquePublications: openPdf.uniquePublications,
      rawUniquePublications: openPdf.rawUniquePublications,
      clicksMissingPublicationId: openPdf.clicksMissingPublicationId,
      byPublication: openPdf.byPublication,
      byPage: openPdf.byPage,
    },
  };
}

export const adminAnalyticsReport = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; range?: AnalyticsReportRange; customStart?: string; customEnd?: string }) =>
    z
      .object({
        accessToken: z.string().min(10),
        range: z.enum(["week", "1h", "4h", "24h", "today", "yesterday", "collection", "7d", "30d", "custom"]).optional(),
        customStart: z.string().datetime().optional(),
        customEnd: z.string().datetime().optional(),
      })
      .refine((v) => v.range !== "custom" || (v.customStart && (!v.customEnd || Date.parse(v.customEnd) > Date.parse(v.customStart)) && Date.parse(v.customEnd ?? new Date().toISOString()) - Date.parse(v.customStart) <= 92 * 86400000), "Custom range needs a start before its end, up to 92 days.")
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAnalyticsAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const [pdfResult, seriesResult] = await Promise.all([
      admin.from("pdfs").select("id, title, parsha_key, publication, created_at, publication_id, jewish_year, published"),
      admin.from("publications").select("id, publisher"),
    ]);
    if (pdfResult.error) throw new Error(pdfResult.error.message);
    const publisherById = new Map<string,string | null>(((seriesResult.data ?? []) as Array<{ id: string; publisher: string | null }>).map(row => [row.id, row.publisher]));
    const catalog: PdfCatalogEntry[] = ((pdfResult.data ?? []) as PdfCatalogEntry[]).map(row => ({
      ...row, series_publisher: row.publication_id ? publisherById.get(row.publication_id) ?? null : null,
    }));
    const windows = buildCollectionWindows((pdfResult.data ?? []) as CollectionUpload[]);
    const range = data.range ?? "collection";
    const week = range === "week" ? weekToDatePair(new Date()) : null;
    const window = week?.current ?? reportWindow(range, windows[0] ?? null, { start: data.customStart, end: data.customEnd });
    // R3: a collection is compared with the previous collection over the same
    // elapsed time since its first upload; with no baseline it is unavailable.
    // Clock ranges keep the immediately preceding equal period.
    const matched = range === "collection" && windows[0] ? matchedCollectionComparison(windows, 0) : null;
    const priorWindow: { start: string; end: string } | null = week ? week.previous : matched
      ? (matched.available ? matched.prior : null)
      : priorReportWindow(range, window);
    const [fetchedRows, fetchedPriorRows] = await Promise.all([
      fetchEventsBetween(window.start, window.end),
      priorWindow ? fetchEventsBetween(priorWindow.start, priorWindow.end) : Promise.resolve([] as EventRow[]),
    ]);
    // Older PDF link records were stored without a title. Fill it in memory
    // from the catalogue row with exactly the same id; stored rows are untouched.
    const repaired = repairPublicationIdentity(fetchedRows, catalog);
    const rows = repaired.rows;
    const priorRows = repairPublicationIdentity(fetchedPriorRows, catalog).rows;
    const [priorVisitors, comparisonPriorVisitors] = await Promise.all([
      fetchPriorVisitors(visitorIds(rows), window.start),
      priorWindow ? fetchPriorVisitors(visitorIds(priorRows), priorWindow.start) : Promise.resolve(new Set<string>()),
    ]);
    const comparisonBasis = week ? { available: Boolean(priorWindow), basis: "prior_week_elapsed" as const } : matched
      ? matched.available
        ? { available: true as const, basis: matched.basis, baseline: matched.baselineParsha, baselineKey: matched.baselineKey, commonElapsedMs: matched.commonElapsedMs, capped: matched.capped, currentComparableWindow: matched.current }
        : { ...matched }
      : { available: Boolean(priorWindow), basis: "immediately_preceding_equal_period" as const };
    return {
      range,
      rangeLabel: window.label,
      windowStart: window.start,
      windowEnd: window.end,
      titleRepair: repaired.stats,
      report: buildAnalyticsReport(rows, priorVisitors, window, catalog),
      collectionKey: range === "collection" ? windows[0]?.key ?? null : null,
      comparisonBasis,
      ...(() => {
        if (!priorWindow) return { comparison: undefined, comparisonHeadline: undefined, comparisonWindow: null };
        const prior = buildAnalyticsReport(priorRows, comparisonPriorVisitors, priorWindow);
        // When the previous collection was shorter, the like-for-like current
        // figure is the same elapsed span, offered alongside the full one.
        const comparableCurrent = matched?.available && matched.capped
          ? buildAnalyticsReport(rows.filter((row) => (row.occurred_at ?? "") < matched.current.end), priorVisitors, matched.current, catalog).overview.headline
          : undefined;
        return { comparison: prior.metrics, comparisonHeadline: prior.overview.headline, comparisonWindow: priorWindow, comparableCurrentHeadline: comparableCurrent };
      })(),
    };
  });

export const adminCanonicalCollectionTraffic = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; parsha?: string | null }) =>
    z
      .object({ accessToken: z.string().min(10), parsha: z.string().nullable().optional() })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAnalyticsAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const pdfResult = await admin.from("pdfs").select("parsha_key, created_at, jewish_year");
    if (pdfResult.error) throw new Error(pdfResult.error.message);

    const windows = buildCollectionWindows(
      (pdfResult.data ?? []) as CollectionUpload[],
    );
    // R3: pick by year-safe key (or parsha label, newest first); unknown -> newest.
    const found = findCollectionIndex(windows, data.parsha ?? null);
    const selectedIndex = found >= 0 ? found : windows.length ? 0 : -1;
    const selected = selectedIndex >= 0 ? windows[selectedIndex]!.parsha : null;
    const currentWindow = selectedIndex >= 0 ? windows[selectedIndex]! : null;
    // The previous collection over the same elapsed time since its first upload.
    const matched = selectedIndex >= 0 ? matchedCollectionComparison(windows, selectedIndex) : null;
    const previousWindow: WindowDef | null = matched?.available
      ? { ...windows[selectedIndex + 1]!, start: matched.prior.start, end: matched.prior.end }
      : null;

    if (!currentWindow) {
      const empty = summarizeCanonical([]);
      return {
        parshas: [] as string[],
        selectedParsha: null as string | null,
        previousParsha: null as string | null,
        currentWindow: null,
        previousWindow: null,
        current: empty,
        previous: empty,
        currentSubscribers: 0,
        previousSubscribers: 0,
        subscriberConversion: 0,
        previousSubscriberConversion: 0,
      };
    }

    const [currentRows, previousRows] = await Promise.all([
      fetchEventsBetween(currentWindow.start, currentWindow.end),
      previousWindow
        ? fetchEventsBetween(previousWindow.start, previousWindow.end)
        : Promise.resolve([] as EventRow[]),
    ]);
    const [currentPrior, previousPrior] = await Promise.all([
      fetchPriorVisitors(visitorIds(currentRows), currentWindow.start),
      previousWindow
        ? fetchPriorVisitors(visitorIds(previousRows), previousWindow.start)
        : Promise.resolve(new Set<string>()),
    ]);

    const current = summarizeCanonical(currentRows, currentPrior);
    const previous = summarizeCanonical(previousRows, previousPrior);

    const countSubscribers = async (window: WindowDef | null) => {
      if (!window) return 0;
      const { count, error } = await admin
        .from("subscribers")
        .select("id", { count: "exact", head: true })
        .gte("created_at", window.start)
        .lt("created_at", window.end);
      if (error) throw new Error(error.message);
      return count ?? 0;
    };

    const [currentSubscribers, previousSubscribers] = await Promise.all([
      countSubscribers(currentWindow),
      countSubscribers(previousWindow),
    ]);

    return {
      parshas: windows.map((window) => window.parsha),
      collectionKeys: windows.map((window) => window.key),
      selectedKey: currentWindow.key,
      comparisonBasis: matched?.available
        ? { available: true as const, basis: matched.basis, commonElapsedMs: matched.commonElapsedMs, capped: matched.capped, currentComparableWindow: matched.current }
        : matched && !matched.available
          ? { ...matched }
          : { available: false as const, basis: "matched_elapsed_since_first_upload" as const, reason: "unknown_collection" as const },
      selectedParsha: selected,
      previousParsha: previousWindow?.parsha ?? null,
      currentWindow,
      previousWindow,
      current,
      previous,
      currentSubscribers,
      previousSubscribers,
      subscriberConversion: current.uniqueVisitors
        ? currentSubscribers / current.uniqueVisitors
        : 0,
      previousSubscriberConversion: previous.uniqueVisitors
        ? previousSubscribers / previous.uniqueVisitors
        : 0,
    };
  });

export const adminCanonicalSinceLast = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; since: string }) =>
    z
      .object({
        accessToken: z.string().min(10),
        // Accept any parseable timestamp, not only strict Zod datetime format.
        since: z
          .string()
          .min(1)
          .refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid date")
          .transform((v) => new Date(v).toISOString()),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAnalyticsAdmin(data.accessToken);
    const rows = await fetchEventsBetween(data.since, new Date().toISOString());
    const prior = await fetchPriorVisitors(visitorIds(rows), data.since);
    return summarizeCanonical(rows, prior);
  });

function newYorkParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

export function startOfTodayNewYork(now = new Date()): string {
  const today = newYorkParts(now);
  const targetWallClock = Date.UTC(today.year, today.month - 1, today.day, 0, 0, 0);

  // Start with UTC midnight for the New York calendar date, then iteratively
  // correct until that instant formats to 00:00:00 in New York. This resolves
  // the offset that applies at local midnight itself, including DST-change days.
  let candidate = targetWallClock;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const shown = newYorkParts(new Date(candidate));
    const shownWallClock = Date.UTC(
      shown.year,
      shown.month - 1,
      shown.day,
      shown.hour,
      shown.minute,
      shown.second,
    );
    const correction = targetWallClock - shownWallClock;
    candidate += correction;
    if (correction === 0) break;
  }

  return new Date(candidate).toISOString();
}

export const adminDownloadActionsTodayEt = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAnalyticsAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    // Conservative action evidence, not completed downloads. Exact shared IDs
    // count once; possible legacy overlaps remain audit-only. Internal traffic
    // is excluded by the view. Do not use legacy download_events for headlines.
    const { count, error } = await admin
      .from("fsr_download_actions")
      .select("action_id", { count: "exact", head: true })
      .gte("occurred_at", startOfTodayNewYork());
    if (error) throw new Error(error.message);
    return { count: count ?? 0 };
  });

/* ------------------------------------------------------------------ */
/* Visitor Activity (admin-only investigation view)                     */
/* ------------------------------------------------------------------ */

type VisitorEventRow = EventRow & {
  country: string | null;
  region: string | null;
  city: string | null;
  postal_code: string | null;
  metadata: Record<string, unknown> | null;
  ip_address: string | null;
  user_agent: string | null;
  accept_language: string | null;
  sec_ch_ua: string | null;
  sec_ch_platform: string | null;
  sec_ch_mobile: string | null;
  asn: number | null;
  as_organization: string | null;
  referrer_host: string | null;
  referrer_url: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  geo_provider?: string | null;
  geo_reliability?: string | null;
  network_type?: string | null;
};

// is_internal comes in with the classifier columns, so owner and test devices
// are set aside here exactly as they are on the main dashboard.
const VISITOR_SELECT_BASE = withClassifierColumns(
  "event_id, event_name, occurred_at, visitor_id, session_id, is_new_visitor, path, publication_id, publication_title, source_group, device_type, country, region, city, postal_code, metadata, ip_address, user_agent, accept_language, sec_ch_ua, sec_ch_platform, sec_ch_mobile, asn, as_organization, referrer_host, referrer_url, utm_source, utm_medium, utm_campaign",
);

// Extended geo columns may not exist yet in the analytics project; the fetcher
// falls back to the base projection when they are missing.
const VISITOR_SELECT = `${VISITOR_SELECT_BASE}, geo_provider, geo_reliability, network_type`;

/** Admin-only view of the enhanced fingerprint snapshot for a session. */
export type FingerprintRow = {
  session_id: string;
  visitor_id: string | null;
  captured_at: string | null;
  consent_mode: string | null;
  fingerprint_version: string | null;
  fingerprint_hash: string | null;
  canvas_hash: string | null;
  font_hash: string | null;
  font_count: number | null;
  webgl_hash: string | null;
  webgl_vendor: string | null;
  webgl_renderer: string | null;
  audio_hash: string | null;
  hardware_concurrency: number | null;
  device_memory: number | null;
  screen_width: number | null;
  screen_height: number | null;
  pixel_ratio: number | null;
  color_depth: number | null;
  timezone: string | null;
  timezone_offset: number | null;
  language: string | null;
  languages: unknown;
  platform: string | null;
  max_touch_points: number | null;
  connection_effective_type: string | null;
  connection_downlink: number | null;
  connection_rtt: number | null;
  connection_save_data: boolean | null;
  ua_ch_platform: string | null;
  ua_ch_mobile: boolean | null;
  ua_ch_brands: unknown;
  ua_high_entropy: unknown;
  asn: number | null;
  as_organization: string | null;
};

const FINGERPRINT_SELECT =
  "session_id, visitor_id, captured_at, consent_mode, fingerprint_version, fingerprint_hash, canvas_hash, font_hash, font_count, webgl_hash, webgl_vendor, webgl_renderer, audio_hash, hardware_concurrency, device_memory, screen_width, screen_height, pixel_ratio, color_depth, timezone, timezone_offset, language, languages, platform, max_touch_points, connection_effective_type, connection_downlink, connection_rtt, connection_save_data, ua_ch_platform, ua_ch_mobile, ua_ch_brands, ua_high_entropy, asn, as_organization";

/**
 * Fingerprint snapshots for the sessions seen in the range. Missing rows are
 * normal: historical sessions predate the feature, and visitors who declined
 * enhanced analytics never have one.
 */
async function fetchFingerprints(sessionIds: string[]): Promise<Map<string, FingerprintRow>> {
  const out = new Map<string, FingerprintRow>();
  if (!sessionIds.length) return out;
  const admin = getSupabaseAdmin();
  const chunkSize = 400;
  for (let i = 0; i < sessionIds.length; i += chunkSize) {
    const chunk = sessionIds.slice(i, i + chunkSize);
    const { data, error } = await admin
      .from("visitor_fingerprints")
      .select(FINGERPRINT_SELECT)
      .in("session_id", chunk);
    // Never let a fingerprint lookup break the whole visitor view.
    if (error) {
      console.error("[adminVisitorActivity] fingerprint lookup failed", error.message);
      return out;
    }
    for (const row of (data ?? []) as FingerprintRow[]) out.set(row.session_id, row);
  }
  return out;
}

const RANGE_HOURS = { "1h": 1, "6h": 6, "24h": 24, "7d": 24 * 7, "30d": 24 * 30 } as const;
export type VisitorActivityRange = keyof typeof RANGE_HOURS;

const VISITOR_CAP = 100;

// Totals and verdicts need every event in the range, but only the listed
// visitors need their full rows. Loading the two separately keeps a wide range
// complete without holding every column of every event.
const VISITOR_SCAN_SELECT = withClassifierColumns("event_id, publication_id, ip_address");
const VISITOR_BATCH = 25;
const RANGE_TOO_LARGE =
  "This range holds more events than one report can read in full. Choose a shorter range.";

type VisitorScanRow = Pick<
  VisitorEventRow,
  | "event_id" | "event_name" | "occurred_at" | "visitor_id" | "session_id" | "path"
  | "publication_id" | "source_group" | "device_type" | "country" | "region" | "city"
  | "metadata" | "is_internal" | "as_organization" | "referrer_host" | "user_agent" | "ip_address"
>;

// A range of more than a day is cut into equal parts and a few are read at
// once, so a long range is not one round trip after another.
const SCAN_PARTS = 6;
const SCAN_AT_ONCE = 3;

/** Every event in the range, newest first, each one once. */
async function fetchVisitorScan(start: string, end: string): Promise<VisitorScanRow[]> {
  const admin = getSupabaseAdmin();
  const seen = new Set<string>();
  const keep = sharedStrings();
  const first = Date.parse(start);
  const span = Date.parse(end) - first;
  const count = span > 2 * 86_400_000 ? SCAN_PARTS : 1;
  const cuts = [start];
  for (let i = 1; i < count; i++) cuts.push(new Date(first + Math.round((span * i) / count)).toISOString());
  cuts.push(end);
  // Newest part first, so joining the parts keeps the newest-first order.
  const newestFirst = Array.from({ length: count }, (_, i) => [cuts[count - 1 - i]!, cuts[count - i]!] as const);

  let total = 0;
  const parts = await mapInOrder(newestFirst, SCAN_AT_ONCE, async ([partStart, partEnd]) => {
    const rows: VisitorScanRow[] = [];
    await eachPage<VisitorScanRow>(
      (from, to) =>
        admin
          .from("analytics_events")
          .select(VISITOR_SCAN_SELECT)
          .gte("occurred_at", partStart)
          .lt("occurred_at", partEnd)
          .order("occurred_at", { ascending: false })
          .order("event_id", { ascending: false })
          .range(from, to),
      (page) => {
        total += page.length;
        if (total > DEFAULT_MAX_ROWS) throw new Error(RANGE_TOO_LARGE);
        for (const row of page) {
          // An event arriving during the load shifts the pages and repeats a row.
          if (row.event_id) {
            if (seen.has(row.event_id)) continue;
            seen.add(row.event_id);
          }
          rows.push(keep(row));
        }
      },
      { tooLarge: RANGE_TOO_LARGE },
    );
    return rows;
  });
  return withGlobalPdfAttribution(parts.flat(), admin);
}

/** Full rows for the listed visitors only, oldest first. */
async function fetchVisitorEvents(
  visitorIdValues: string[],
  start: string,
  end: string,
): Promise<VisitorEventRow[]> {
  const admin = getSupabaseAdmin();
  const out: VisitorEventRow[] = [];
  let projection = VISITOR_SELECT;

  for (let i = 0; i < visitorIdValues.length; i += VISITOR_BATCH) {
    const batch = visitorIdValues.slice(i, i + VISITOR_BATCH);
    const read = () =>
      readAllRows<VisitorEventRow>(
        (from, to) =>
          admin
            .from("analytics_events")
            .select(projection)
            .in("visitor_id", batch)
            .gte("occurred_at", start)
            .lt("occurred_at", end)
            .order("occurred_at", { ascending: true })
            .order("event_id", { ascending: true })
            .range(from, to),
        { tooLarge: RANGE_TOO_LARGE },
      );
    let rows: VisitorEventRow[];
    try {
      rows = await read();
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (projection === VISITOR_SELECT_BASE || !/geo_provider|geo_reliability|network_type/.test(message))
        throw error;
      projection = VISITOR_SELECT_BASE;
      rows = await read();
    }
    for (const row of rows) out.push(row);
  }
  return out;
}

function pushUnique(list: string[], value: string | null | undefined) {
  const v = value?.trim();
  if (!v) return;
  if (!list.includes(v)) list.push(v);
}

function geoPlace(row: {
  city: string | null;
  region: string | null;
  country: string | null;
}): string {
  const parts = [row.city, row.region, row.country].map((p) => p?.trim()).filter(Boolean);
  return parts.length ? parts.join(", ") : "";
}

const NETWORK_WORD: Record<string, string> = {
  mobile: "mobile",
  vpn: "VPN",
  proxy: "proxy",
  tor: "Tor",
  hosting: "datacenter",
  relay: "private relay",
};

/**
 * Admin-facing location wording. IP-derived places are never presented as an
 * exact physical address, and a network is only described as mobile/VPN/etc.
 * when the provider gave an explicit signal.
 */
function geoLabel(row: {
  city: string | null;
  region: string | null;
  country: string | null;
  reliability?: string | null;
  networkType?: string | null;
}): string {
  const place = geoPlace(row);
  if (!place) return row.networkType && row.networkType !== "unknown" ? "Network location only" : "";
  const word = row.networkType ? NETWORK_WORD[row.networkType] : undefined;
  if (row.reliability === "low") {
    return `${place} — ${word ? `${word}/network location` : "network location"}, low reliability`;
  }
  return `${place} — approximate network location`;
}

export const adminVisitorActivity = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; range?: string }) =>
    z
      .object({
        accessToken: z.string().min(10),
        range: z.enum(["1h", "6h", "24h", "7d", "30d"]).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAnalyticsAdmin(data.accessToken);

    const range = (data.range ?? "24h") as VisitorActivityRange;
    const endMs = Date.now() + 60_000;
    const startMs = Date.now() - RANGE_HOURS[range] * 60 * 60 * 1000;
    const start = new Date(startMs).toISOString();
    const end = new Date(endMs).toISOString();

    const rows = await fetchVisitorScan(start, end);

    // Use the same reporting-only confidence classifier as the main dashboard.
    // Raw visitors and events remain visible; no security gate is changed.
    const classified = classifySessions(rows);
    const sessions = classified.sessions;
    const sessionList = [...sessions.values()];
    const burstOrHeartbeat = classifyAutomation(sessionList);
    const knownIncident = classifyKnownIncident(sessionList);

    type SessionDetail = {
      sessionId: string;
      startedAt: string;
      endedAt: string;
      pageviews: number;
      confidence: TrafficConfidence;
      suspected: boolean;
      suspicionReasons: string[];
      timeline: Array<{
        at: string;
        event: string;
        path: string | null;
        publication: string | null;
        detail: string | null;
      }>;
    };

    type VisitorAgg = {
      visitorId: string;
      firstSeenInRange: string;
      lastSeenInRange: string;
      sessionIds: string[];
      pageviews: number;
      publicationClicks: number;
      pdfOpens: number;
      downloads: number;
      searches: number;
      signups: number;
      shares: number;
      filterChanges: number;
      humanSignalSeen: boolean;
      sources: string[];
      devices: string[];
      paths: string[];
      ips: string[];
      userAgents: string[];
      latestIp: string | null;
      latestUserAgent: string | null;
      latestDeviceType: string | null;
      latestAcceptLanguage: string | null;
      latestSecChUa: string | null;
      latestSecChPlatform: string | null;
      latestSecChMobile: string | null;
      latestAsn: number | null;
      latestAsOrganization: string | null;
      geo: {
        city: string | null;
        region: string | null;
        country: string | null;
        postalCode: string | null;
        provider: string | null;
        reliability: string | null;
        networkType: string | null;
      };
      referrerHost: string | null;
      referrerUrl: string | null;
      utmSource: string | null;
      utmMedium: string | null;
      utmCampaign: string | null;
      isNewFlagSeen: boolean;
      isReturningFlagSeen: boolean;
      publicationActions: Array<{ at: string; action: string; publication: string }>;
      searchTerms: Array<{ at: string; term: string }>;
      filterChangeDetails: Array<{ at: string; detail: string }>;
      sessionDetails: Map<string, SessionDetail>;
    };

    const visitors = new Map<string, VisitorAgg>();

    // Who is listed: the most recently seen visitors, decided from every event.
    const lastSeen = new Map<string, string>();
    const storedIds = new Map<string, Set<string>>();
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const row = rows[i]!;
      const vid = row.visitor_id?.trim();
      if (!vid) continue;
      const latest = lastSeen.get(vid);
      if (latest === undefined || row.occurred_at > latest) lastSeen.set(vid, row.occurred_at);
      const stored = storedIds.get(vid) ?? new Set<string>();
      stored.add(row.visitor_id!);
      storedIds.set(vid, stored);
    }
    const listed = [...lastSeen]
      .sort((a, b) => b[1].localeCompare(a[1]))
      .slice(0, VISITOR_CAP)
      .flatMap(([vid]) => [...storedIds.get(vid)!]);
    // Details come only from events the totals above already include.
    const scanned = new Set(rows.map((row) => row.event_id));
    const details = (await fetchVisitorEvents(listed, start, end))
      .filter((row) => scanned.has(row.event_id))
      // Batches are read one after another; put their events back in time order.
      .sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at));

    // Oldest first, so "latest" wins naturally.
    for (const row of details) {
      const vid = row.visitor_id?.trim();
      if (!vid) continue;
      const at = row.occurred_at;
      const name = row.event_name ?? "";
      const sid = row.session_id?.trim() ?? "";

      let v = visitors.get(vid);
      if (!v) {
        v = {
          visitorId: vid,
          firstSeenInRange: at,
          lastSeenInRange: at,
          sessionIds: [],
          pageviews: 0,
          publicationClicks: 0,
          pdfOpens: 0,
          downloads: 0,
          searches: 0,
          signups: 0,
          shares: 0,
          filterChanges: 0,
          humanSignalSeen: false,
          sources: [],
          devices: [],
          paths: [],
          ips: [],
          userAgents: [],
          latestIp: null,
          latestUserAgent: null,
          latestDeviceType: null,
          latestAcceptLanguage: null,
          latestSecChUa: null,
          latestSecChPlatform: null,
          latestSecChMobile: null,
          latestAsn: null,
          latestAsOrganization: null,
          geo: {
            city: null,
            region: null,
            country: null,
            postalCode: null,
            provider: null,
            reliability: null,
            networkType: null,
          },
          referrerHost: null,
          referrerUrl: null,
          utmSource: null,
          utmMedium: null,
          utmCampaign: null,
          isNewFlagSeen: false,
          isReturningFlagSeen: false,
          publicationActions: [],
          searchTerms: [],
          filterChangeDetails: [],
          sessionDetails: new Map(),
        };
        visitors.set(vid, v);
      }

      if (at < v.firstSeenInRange) v.firstSeenInRange = at;
      if (at > v.lastSeenInRange) v.lastSeenInRange = at;

      pushUnique(v.sessionIds, sid);
      pushUnique(v.sources, row.source_group);
      pushUnique(v.devices, row.device_type);
      pushUnique(v.ips, row.ip_address);
      pushUnique(v.userAgents, row.user_agent);
      if (row.ip_address?.trim()) v.latestIp = row.ip_address.trim();
      if (row.user_agent?.trim()) v.latestUserAgent = row.user_agent.trim();
      if (row.device_type?.trim()) v.latestDeviceType = row.device_type.trim();
      if (row.accept_language?.trim()) v.latestAcceptLanguage = row.accept_language.trim();
      if (row.sec_ch_ua?.trim()) v.latestSecChUa = row.sec_ch_ua.trim();
      if (row.sec_ch_platform?.trim()) v.latestSecChPlatform = row.sec_ch_platform.trim();
      if (row.sec_ch_mobile?.trim()) v.latestSecChMobile = row.sec_ch_mobile.trim();
      if (typeof row.asn === "number") v.latestAsn = row.asn;
      if (row.as_organization?.trim()) v.latestAsOrganization = row.as_organization.trim();
      if (row.city?.trim()) v.geo.city = row.city.trim();
      if (row.region?.trim()) v.geo.region = row.region.trim();
      if (row.country?.trim()) v.geo.country = row.country.trim();
      if (row.postal_code?.trim()) v.geo.postalCode = row.postal_code.trim();
      if (row.geo_provider?.trim()) v.geo.provider = row.geo_provider.trim();
      if (row.geo_reliability?.trim()) v.geo.reliability = row.geo_reliability.trim();
      if (row.network_type?.trim()) v.geo.networkType = row.network_type.trim();
      if (row.referrer_host?.trim()) v.referrerHost = row.referrer_host.trim();
      if (row.referrer_url?.trim()) v.referrerUrl = row.referrer_url.trim();
      if (row.utm_source?.trim()) v.utmSource = row.utm_source.trim();
      if (row.utm_medium?.trim()) v.utmMedium = row.utm_medium.trim();
      if (row.utm_campaign?.trim()) v.utmCampaign = row.utm_campaign.trim();
      if (isClientNewVisitorEvidence(row)) v.isNewFlagSeen = true;
      if (isClientReturningEvidence(row)) v.isReturningFlagSeen = true;

      const publication = row.publication_title?.trim() || row.publication_id?.trim() || null;
      const meta = (row.metadata ?? {}) as Record<string, unknown>;
      const metaString = (key: string) => {
        const value = meta[key];
        return typeof value === "string" && value.trim() ? value.trim() : null;
      };

      if (name === "page_view") {
        v.pageviews += 1;
        pushUnique(v.paths, row.path);
      }
      if (name === "publication_click") {
        v.publicationClicks += 1;
        if (publication) v.publicationActions.push({ at, action: isOpenPdfClick(row) ? "Open PDF click (attempted open)" : "Publication selected", publication });
      }
      if (name === "pdf_open") {
        v.pdfOpens += 1;
        if (publication) v.publicationActions.push({ at, action: "PDF viewer loaded", publication });
      }
      if (name === "download") {
        v.downloads += 1;
        if (publication) v.publicationActions.push({ at, action: "Download requested", publication });
      }
      if (name === "search") {
        v.searches += 1;
        const term = metaString("query") ?? metaString("term") ?? metaString("q");
        if (term) v.searchTerms.push({ at, term });
      }
      if (name === "signup") v.signups += 1;
      if (name === "share_click") v.shares += 1;
      if (name === "filter_change") {
        v.filterChanges += 1;
        const detail =
          metaString("filter") ??
          metaString("value") ??
          metaString("label") ??
          (Object.keys(meta).length ? JSON.stringify(meta).slice(0, 200) : null);
        if (detail) v.filterChangeDetails.push({ at, detail });
      }
      if (name === "human_signal") v.humanSignalSeen = true;

      if (sid) {
        let detail = v.sessionDetails.get(sid);
        if (!detail) {
          const confidence = classified.confidence.get(sid) ?? "uncertain";
          const reasons: string[] = [];
          if (confidence === "suspected_automation") {
            if (burstOrHeartbeat.has(sid)) reasons.push("Matches canonical high-confidence automation rule");
            if (knownIncident.has(sid)) reasons.push("Inside known automated traffic incident window");
            if (classified.sessions.get(sid)?.ownerExcludedNetwork)
              reasons.push("Network location the owner excluded");
            if (reasons.length === 0)
              reasons.push("Brief passive visit from cloud/security infrastructure without a deliberate action");
          }
          if (classified.openPdfBursts.has(sid))
            reasons.push("Open PDF taps faster than a person can make");
          detail = {
            sessionId: sid,
            startedAt: at,
            endedAt: at,
            pageviews: 0,
            confidence,
            suspected: confidence === "suspected_automation",
            suspicionReasons: reasons,
            timeline: [],
          };
          v.sessionDetails.set(sid, detail);
        }
        if (at < detail.startedAt) detail.startedAt = at;
        if (at > detail.endedAt) detail.endedAt = at;
        if (name === "page_view") detail.pageviews += 1;
        if (detail.timeline.length < 200) {
          detail.timeline.push({
            at,
            event: name || "unknown",
            path: row.path?.trim() || null,
            publication,
            detail:
              name === "search"
                ? (metaString("query") ?? metaString("term") ?? metaString("q"))
                : name === "filter_change"
                  ? (metaString("filter") ?? metaString("value") ?? metaString("label"))
                  : null,
          });
        }
      }
    }

    // Enhanced fingerprint snapshots for the sessions in this window, plus
    // neutral cross-visitor diagnostics. These are shared-signal indicators for
    // investigating traffic — never proof that two visitors are the same person.
    const fingerprints = await fetchFingerprints([...sessions.keys()]);
    const hashToVisitors = new Map<string, Set<string>>();
    const ipToVisitors = new Map<string, Set<string>>();
    for (const row of rows) {
      const vid = row.visitor_id?.trim();
      if (!vid) continue;
      const ip = row.ip_address?.trim();
      if (ip) {
        const set = ipToVisitors.get(ip) ?? new Set<string>();
        set.add(vid);
        ipToVisitors.set(ip, set);
      }
    }
    for (const fp of fingerprints.values()) {
      const vid = fp.visitor_id?.trim();
      const hash = fp.fingerprint_hash?.trim();
      if (!vid || !hash) continue;
      const set = hashToVisitors.get(hash) ?? new Set<string>();
      set.add(vid);
      hashToVisitors.set(hash, set);
    }

    const all = [...visitors.values()].sort((a, b) =>
      b.lastSeenInRange.localeCompare(a.lastSeenInRange),
    );
    const capped = all.slice(0, VISITOR_CAP);
    // All deduplicated deliberate PDF-access actions, including sessions
    // outside the human-qualified headline. No per-visitor maximum.
    const rawPdfAccess = pdfAccessActions(rows);
    const rawPdfAccessByVisitor = new Map<string, number>();
    for (const a of rawPdfAccess) {
      const vid = a.row.visitor_id?.trim();
      if (vid) rawPdfAccessByVisitor.set(vid, (rawPdfAccessByVisitor.get(vid) ?? 0) + 1);
    }

    const shaped = capped.map((v) => {
      const sessionDetails = [...v.sessionDetails.values()].sort((a, b) =>
        b.startedAt.localeCompare(a.startedAt),
      );
      const suspectedSessions = sessionDetails.filter((s) => s.suspected).length;
      const suspicionReasons = [
        ...new Set(sessionDetails.flatMap((s) => s.suspicionReasons)),
      ];
      const meaningful =
        v.publicationClicks + v.pdfOpens + v.downloads + v.searches + v.signups + v.shares;

      const visitorFps = v.sessionIds
        .map((sid) => fingerprints.get(sid))
        .filter((fp): fp is FingerprintRow => Boolean(fp))
        .sort((a, b) => (a.captured_at ?? "").localeCompare(b.captured_at ?? ""));
      const latestFp = visitorFps.length ? visitorFps[visitorFps.length - 1]! : null;
      const distinctFpHashes = new Set(
        visitorFps.map((fp) => fp.fingerprint_hash?.trim()).filter(Boolean) as string[],
      );
      const fpVisitorIdCount = latestFp?.fingerprint_hash
        ? (hashToVisitors.get(latestFp.fingerprint_hash.trim())?.size ?? 1)
        : 0;
      const ipVisitorIdCount = v.latestIp ? (ipToVisitors.get(v.latestIp)?.size ?? 1) : 0;

      return {
        fingerprint: latestFp
          ? {
              capturedAt: latestFp.captured_at,
              consentMode: latestFp.consent_mode,
              version: latestFp.fingerprint_version,
              hash: latestFp.fingerprint_hash,
              canvasPresent: Boolean(latestFp.canvas_hash),
              fontPresent: Boolean(latestFp.font_hash),
              webglPresent: Boolean(latestFp.webgl_hash),
              audioPresent: Boolean(latestFp.audio_hash),
              fontCount: latestFp.font_count,
              webglVendor: latestFp.webgl_vendor,
              webglRenderer: latestFp.webgl_renderer,
              hardwareConcurrency: latestFp.hardware_concurrency,
              deviceMemory: latestFp.device_memory,
              screenWidth: latestFp.screen_width,
              screenHeight: latestFp.screen_height,
              pixelRatio: latestFp.pixel_ratio,
              colorDepth: latestFp.color_depth,
              timezone: latestFp.timezone,
              timezoneOffset: latestFp.timezone_offset,
              language: latestFp.language,
              languages: Array.isArray(latestFp.languages)
                ? (latestFp.languages as unknown[]).map(String)
                : null,
              platform: latestFp.platform,
              maxTouchPoints: latestFp.max_touch_points,
              connectionEffectiveType: latestFp.connection_effective_type,
              connectionDownlink: latestFp.connection_downlink,
              connectionRtt: latestFp.connection_rtt,
              connectionSaveData: latestFp.connection_save_data,
              uaChPlatform: latestFp.ua_ch_platform,
              uaChMobile: latestFp.ua_ch_mobile,
              // Flattened to plain strings so the payload stays serializable.
              uaChBrands: Array.isArray(latestFp.ua_ch_brands)
                ? (latestFp.ua_ch_brands as unknown[]).map((b) =>
                    typeof b === "string" ? b : JSON.stringify(b),
                  )
                : null,
              uaHighEntropy:
                latestFp.ua_high_entropy && typeof latestFp.ua_high_entropy === "object"
                  ? Object.fromEntries(
                      Object.entries(latestFp.ua_high_entropy as Record<string, unknown>).map(
                        ([k, val]) => [k, typeof val === "string" ? val : JSON.stringify(val)],
                      ),
                    )
                  : null,
            }
          : null,
        fingerprintChanged: distinctFpHashes.size > 1,
        fingerprintVisitorIdCount: fpVisitorIdCount,
        ipVisitorIdCount,
        latestAcceptLanguage: v.latestAcceptLanguage,
        latestSecChUa: v.latestSecChUa,
        latestSecChPlatform: v.latestSecChPlatform,
        latestSecChMobile: v.latestSecChMobile,
        latestAsn: v.latestAsn,
        latestAsOrganization: v.latestAsOrganization,
        visitorId: v.visitorId,
        firstSeenInRange: v.firstSeenInRange,
        lastSeenInRange: v.lastSeenInRange,
        sessionsInRange: v.sessionIds.length,
        pageviews: v.pageviews,
        publicationClicks: v.publicationClicks,
        pdfOpens: v.pdfOpens,
        downloads: v.downloads,
        pdfAccessActionsRaw: rawPdfAccessByVisitor.get(v.visitorId) ?? 0,
        searches: v.searches,
        signups: v.signups,
        shares: v.shares,
        filterChanges: v.filterChanges,
        humanSignalSeen: v.humanSignalSeen,
        meaningfulActionCount: meaningful,
        sources: v.sources.length ? v.sources : ["Direct"],
        devices: v.devices.length ? v.devices : ["unknown"],
        paths: v.paths,
        geo: { ...v.geo, label: geoLabel(v.geo) },
        latestIp: v.latestIp,
        distinctIpCount: v.ips.length,
        ips: v.ips,
        latestUserAgent: v.latestUserAgent,
        distinctUserAgentCount: v.userAgents.length,
        latestDeviceType: v.latestDeviceType,
        referrerHost: v.referrerHost,
        referrerUrl: v.referrerUrl,
        utmSource: v.utmSource,
        utmMedium: v.utmMedium,
        utmCampaign: v.utmCampaign,
        // Returning when an event explicitly says so, or when more than one
        // session appeared in range; otherwise treat the new-flag as "new".
        likelyReturning: v.isReturningFlagSeen || v.sessionIds.length > 1,
        likelyNew: !v.isReturningFlagSeen && v.isNewFlagSeen && v.sessionIds.length <= 1,
        suspectedSessions,
        suspicionReasons,
        publicationActions: v.publicationActions.slice(-50).reverse(),
        searchTerms: v.searchTerms.slice(-50).reverse(),
        filterChangeDetails: v.filterChangeDetails.slice(-50).reverse(),
        sessions: sessionDetails,
      };
    });

    const totals = {
      visitors: lastSeen.size,
      visitorsShown: shaped.length,
      sessions: sessions.size,
      pageviews: rows.filter((r) => r.event_name === "page_view").length,
      pdfOpens: rows.filter((r) => r.event_name === "pdf_open").length,
      downloads: rows.filter((r) => r.event_name === "download").length,
      pdfAccessActionsRaw: rawPdfAccess.length,
      signups: rows.filter((r) => r.event_name === "signup").length,
      suspectedSessions: classified.counts.suspected_automation,
      eventsScanned: rows.length,
    };

    return {
      range,
      windowStart: start,
      windowEnd: end,
      cap: VISITOR_CAP,
      totals,
      visitors: shaped,
    };
  });

/* ------------------------------------------------------------------ *
 * Deterministic reports (daily + collection). These reuse the canonical
 * report builder above; no separate metric definitions are introduced.
 * ------------------------------------------------------------------ */

type BuiltReport = ReturnType<typeof buildAnalyticsReport>;

async function reportForWindow(start: string, end: string): Promise<BuiltReport> {
  const rows = await fetchEventsBetween(start, end);
  const priorVisitors = await fetchPriorVisitors(visitorIds(rows), start);
  return buildAnalyticsReport(rows, priorVisitors, { start, end });
}

/** Historical audit: download actions by grouped source (not a headline). */
function downloadsBySource(report: BuiltReport) {
  const totals = new Map<string, number>();
  for (const detail of report.details.downloads) {
    totals.set(detail.source, (totals.get(detail.source) ?? 0) + 1);
  }
  return [...totals.entries()].map(([label, downloads]) => ({ label, downloads })).sort((a, b) => b.downloads - a.downloads);
}

function shapeReport(report: BuiltReport, limit: number) {
  const searches = report.searches;
  const failedSearches = searches.filter((search) => !search.ledToContent);
  const topPublication = report.pdfAccess.byPublication[0] ?? null;
  const topSource = report.pdfAccess.bySource[0] ?? null;
  const observations = buildObservations({
    people: report.metrics.people,
    usedTorah: report.metrics.usedTorah,
    pdfOpens: report.metrics.pdfOpens,
    countedPdfOpens: report.metrics.countedPdfOpens,
    signups: report.metrics.signups,
    returningReaders: report.metrics.returningReaders,
    topPublication: topPublication
      ? { title: topPublication.title, countedPdfOpens: topPublication.opens, uniqueVisitors: topPublication.uniqueVisitors }
      : null,
    topSourcePdfOpens: topSource,
    searchesWithoutContent: failedSearches.length,
    searchesTotal: searches.length,
    suspectedSessions: report.filteredAutomationSessions,
  });

  return {
    metrics: report.metrics,
    raw: report.raw,
    suspectedAutomatedSessions: report.filteredAutomationSessions,
    internalSessions: report.filteredInternalSessions,
    uncertainSessions: report.filteredUncertainSessions,
    /** Ranked by counted PDF opens. */
    pdfAccessPublications: report.pdfAccess.byPublication.slice(0, limit),
    pdfAccessSources: report.pdfAccess.bySource.slice(0, limit),
    pdfAccessCampaigns: report.pdfAccess.byCampaign.slice(0, limit),
    /** Shown/selected funnel per publication; download columns are historical audit. */
    publications: report.publications.slice(0, limit),
    // Computed before the top-N slice so the signs are counted even when not in the top list.
    sukkahSignDownloads: countSukkahSignDownloads(report.publications),
    sources: report.sources.slice(0, limit),
    /** Historical audit only. */
    downloadSources: downloadsBySource(report).slice(0, limit),
    campaigns: report.campaigns.slice(0, limit),
    locations: report.locations.slice(0, limit),
    searches: searches.slice(0, limit * 2),
    failedSearches: failedSearches.slice(0, limit * 2),
    lastEventAt: report.recentActivity[0]?.at ?? null,
    observations,
  };
}

function changeLines(current: BuiltReport, previous: BuiltReport | null) {
  if (!previous || !hasComparableBaseline({ people: previous.metrics.people, sessions: previous.metrics.sessions })) {
    return [] as string[];
  }
  return buildChangeObservations([
    { label: "People", current: current.metrics.people, previous: previous.metrics.people },
    { label: "Used Torah", current: current.metrics.usedTorah, previous: previous.metrics.usedTorah },
    { label: "Counted PDF opens", current: current.metrics.countedPdfOpens, previous: previous.metrics.countedPdfOpens },
  ]);
}

export const adminDailyReport = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; dayKey?: string | null }) =>
    z.object({ accessToken: z.string().min(10), dayKey: z.string().nullable().optional() }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAnalyticsAdmin(data.accessToken);
    const availableDays = recentCompletedDayKeys(14);
    const dayKey = data.dayKey && availableDays.includes(data.dayKey) ? data.dayKey : availableDays[0]!;
    const window = newYorkDayWindow(dayKey);
    const comparisonDayKey = priorWeekDayKey(dayKey);
    const comparisonWindow = newYorkDayWindow(comparisonDayKey);

    const [current, comparison] = await Promise.all([
      reportForWindow(window.start, window.end),
      reportForWindow(comparisonWindow.start, comparisonWindow.end),
    ]);
    const comparable = hasComparableBaseline({
      people: comparison.metrics.people,
      sessions: comparison.metrics.sessions,
    });

    return {
      kind: "daily" as const,
      dayKey,
      availableDays,
      title: `Daily report — ${formatDayLabel(dayKey)}`,
      windowLabel: formatWindowLabel(window.start, window.end),
      windowStart: window.start,
      windowEnd: window.end,
      comparisonLabel: `${formatDayLabel(comparisonDayKey)} (same weekday, one week earlier)`,
      comparable,
      comparisonMetrics: comparable ? comparison.metrics : null,
      changes: changeLines(current, comparison),
      generatedAt: new Date().toISOString(),
      ...shapeReport(current, 5),
    };
  });

export const adminCollectionReport = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; parsha?: string | null }) =>
    z.object({ accessToken: z.string().min(10), parsha: z.string().nullable().optional() }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAnalyticsAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const pdfResult = await admin.from("pdfs").select("parsha_key, created_at, jewish_year");
    if (pdfResult.error) throw new Error(pdfResult.error.message);
    const windows = buildCollectionWindows(
      (pdfResult.data ?? []) as CollectionUpload[],
    );
    const selection = selectCollectionReportWindows(windows, data.parsha ?? null);
    if (!selection.current) {
      return {
        kind: "collection" as const,
        empty: true as const,
        parsha: null,
        available: selection.available,
        title: "No completed collection yet",
        generatedAt: new Date().toISOString(),
      };
    }

    const current = await reportForWindow(selection.current.start, selection.current.end);
    // R3: the previous collection over the same elapsed time since its first
    // upload, capped at both windows; when capped, the change lines compare the
    // current collection over that same span.
    const selectedIndex = windows.findIndex((w) => w.key === (selection.current as WindowDef).key);
    const matched = matchedCollectionComparison(windows, selectedIndex);
    const previous = matched.available ? await reportForWindow(matched.prior.start, matched.prior.end) : null;
    const currentForChange = matched.available && matched.capped
      ? await reportForWindow(matched.current.start, matched.current.end)
      : current;
    const comparable = Boolean(
      previous && hasComparableBaseline({ people: previous.metrics.people, sessions: previous.metrics.sessions }),
    );

    return {
      kind: "collection" as const,
      empty: false as const,
      parsha: selection.current.parsha,
      available: selection.available,
      title: `Collection report — ${selection.current.parsha}`,
      windowLabel: formatWindowLabel(selection.current.start, selection.current.end),
      windowStart: selection.current.start,
      windowEnd: selection.current.end,
      collectionKey: (selection.current as WindowDef).key,
      comparisonLabel: matched.available
        ? `Previous collection: ${matched.baselineParsha}, same time since its first upload${matched.capped ? " (capped at its shorter length)" : ""}`
        : null,
      comparisonBasis: matched.available
        ? { available: true as const, basis: matched.basis, commonElapsedMs: matched.commonElapsedMs, capped: matched.capped, priorWindow: matched.prior, currentComparableWindow: matched.current }
        : { ...matched },
      comparisonUnavailable: comparisonUnavailableText(matched),
      comparable,
      comparisonMetrics: comparable && previous ? previous.metrics : null,
      changes: comparable ? changeLines(currentForChange, previous) : [],
      generatedAt: new Date().toISOString(),
      ...shapeReport(current, 8),
    };
  });

// ---------------------------------------------------------------------------
// Retention cohorts
// ---------------------------------------------------------------------------

type TimelineRow = {
  event_id: string;
  visitor_id: string | null;
  session_id: string | null;
  occurred_at: string;
  is_internal?: boolean | null;
  event_name: string | null;
  path?: string | null;
  source_group?: string | null;
  referrer_host?: string | null;
  user_agent?: string | null;
  device_type?: string | null;
  as_organization?: string | null;
  metadata?: Record<string, unknown> | null;
};

async function fetchTimelineRows(sinceIso: string, untilIso: string): Promise<TimelineRow[]> {
  const admin = getSupabaseAdmin();
  const available = new Set((await eventColumns()).split(",").map((column) => column.trim()));
  const columns = ["event_id", ...CLASSIFIER_COLUMNS].filter((column) => available.has(column)).join(", ");

  return loadCompleteRetentionRows<TimelineRow>(
    async () => {
      const { count, error } = await admin
        .from("analytics_events")
        .select("event_id", { count: "exact", head: true })
        .gte("occurred_at", sinceIso)
        .lt("occurred_at", untilIso);
      if (error) throw new Error(error.message);
      if (count === null || count === undefined) throw new Error("Retention event count is unavailable.");
      return count;
    },
    async (offset, limit) => {
      const { data, error } = await admin
        .from("analytics_events")
        .select(columns)
        .gte("occurred_at", sinceIso)
        .lt("occurred_at", untilIso)
        .order("occurred_at", { ascending: true })
        .order("event_id", { ascending: true })
        .range(offset, offset + limit - 1);
      if (error) throw new Error(error.message);
      return (data ?? []) as TimelineRow[];
    },
  );
}

export const adminRetentionCohorts = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAnalyticsAdmin(data.accessToken);

    const lookbackDays = 120;
    const observationEnd = Date.now();
    const observationEndIso = new Date(observationEnd).toISOString();
    const observationStartIso = new Date(observationEnd - lookbackDays * 24 * 60 * 60 * 1000).toISOString();
    const rows = await fetchTimelineRows(observationStartIso, observationEndIso);
    // Classify full sessions before discarding anything: an internal marker
    // on any event must exclude the entire session, not just that event.
    const { timelines: qualified, trafficQuality } = qualifiedRetentionTimelines(rows);

    // Preserve conservative left-censoring for browser IDs with any earlier
    // canonical history; an unobserved first visit cannot be established.
    const priorVisitors = await fetchPriorVisitors(qualified.map((timeline) => timeline.visitorId), observationStartIso);
    const timelines = qualified.map((timeline) => ({
      ...timeline,
      hasPriorHistory: priorVisitors.has(timeline.visitorId),
    }));

    const observationStart = Date.parse(observationStartIso);

    return {
      lookbackDays,
      observationStart: observationStartIso,
      observationEnd: observationEndIso,
      eventRowsLoaded: rows.length,
      visitorsObserved: timelines.length,
      trafficQuality,
      leftCensoredVisitors: timelines.filter((timeline) => timeline.hasPriorHistory).length,
      cohorts: computeCohorts(timelines, observationStart, observationEnd),
      loyalty: computeWeeklyLoyalty(timelines.filter((timeline) => !timeline.hasPriorHistory)),
      weeklyReaders: weeklyReaderLoyalty(rows, new Date(observationEnd)),
    };
  });


/** Private seven completed Sunday-Saturday weeks, with complete pages (no row cap). */
export const adminSevenWeekAudience = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAnalyticsAdmin(data.accessToken);
    const { sundayWeekKey } = await import("@/lib/seven-week-audience");
    const currentSunday = sundayWeekKey(new Date().toISOString());
    const windowStart = new Date(Date.parse(currentSunday + "T00:00:00Z") - 49 * 86400000)
      .toISOString().slice(0, 10);
    // Begin at midnight ET. Clocks change on Sundays at 2am, so the offset must
    // be the one in force at midnight, not later that day.
    const startIso = startOfNewYorkDay(windowStart);
    const rows = await fetchEventsBetween(startIso, new Date().toISOString());
    return sevenWeekAudience(rows);
  });

// ---------------------------------------------------------------------------
// Analytics health — evidence-based checks over real recent data
// ---------------------------------------------------------------------------

export type HealthStatus = "healthy" | "warning" | "not_enough_data";
export type HealthCheck = { name: string; status: HealthStatus; detail: string };

// Supplemental evidence only. Never feed these sessions to the human classifier.
type LegacyView = { visitor_id: string | null; session_id: string | null; created_at: string; utm_source: string | null; utm_campaign: string | null };
export async function pdfEvidenceCheck(rows: EventRow[], lookup: (ids: string[]) => Promise<LegacyView[]>): Promise<HealthCheck> {
  const name = "PDF redirects without browser events";
  const key = (r: {visitor_id: string | null; session_id: string | null}) => JSON.stringify([r.visitor_id, r.session_id]);
  const excluded = new Set<string>();
  const seen = new Set<string>();
  const candidates = new Map<string, EventRow[]>();
  for (const r of rows) {
    const k = key(r);
    if (r.event_name !== "pdf_route_result" || r.is_internal || r.utm_source === "tftt_audit" || r.utm_campaign?.startsWith("qa_")) {
      excluded.add(k);
      continue;
    }
    const id = r.metadata?.action_id;
    if (r.metadata?.http_status !== 302 || !r.publication_id || !r.visitor_id || !r.session_id ||
        typeof id !== "string" || !id.trim() || seen.has(id)) continue;
    seen.add(id);
    const group = candidates.get(k) ?? [];
    group.push(r);
    candidates.set(k, group);
  }
  for (const k of excluded) candidates.delete(k);
  const sessions = Array.from(candidates.values(), group => group[0]!.session_id!);
  if (!sessions.length) return {name, status: seen.size ? "healthy" : "not_enough_data", detail: "No redirect-only sessions detected in the last seven days."};
  try {
    const matched = new Set<string>();
    const tests = new Set<string>();
    for (let i = 0; i < sessions.length; i += 20) {
      for (const p of await lookup(sessions.slice(i, i + 20))) {
        const k = key(p);
        const group = candidates.get(k);
        if (!group) continue;
        if (p.utm_source === "tftt_audit" || p.utm_campaign?.startsWith("qa_")) tests.add(k);
        if (group.some(r => Math.abs(Date.parse(r.occurred_at) - Date.parse(p.created_at)) <= 1800000)) matched.add(k);
      }
    }
    let redirects = 0, supported = 0, pairs = 0;
    const visitors = new Set<string>();
    for (const [k, group] of candidates) {
      if (tests.has(k)) continue;
      redirects += group.length;
      if (!matched.has(k)) continue;
      pairs++;
      visitors.add(group[0]!.visitor_id!);
      supported += group.length;
    }
    return {name, status: redirects ? "warning" : "healthy",
      detail: `${redirects} distinct redirects in sessions with no browser events in this seven-day window. ${supported} belong to ${pairs} sessions (${visitors.size} visitor IDs) with a matching legacy page view within 30 minutes of at least one redirect. Human activity and file delivery remain unverified. Excluded from headline counts.`};
  } catch {
    return {name, status: "warning", detail: "Legacy page-view comparison incomplete. No supplemental totals reported."};
  }
}

export const adminAnalyticsHealth = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAnalyticsAdmin(data.accessToken);

    const end = new Date(Date.now() + 60_000).toISOString();
    const start = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const rows = await fetchEventsBetween(start, end);
    const checks: HealthCheck[] = [];
    const total = rows.length;

    // 1. Ingestion recency
    const latest = rows.length ? rows[rows.length - 1]!.occurred_at : null;
    const minutesSince = latest ? Math.round((Date.now() - Date.parse(latest)) / 60_000) : null;
    checks.push({
      name: "Event ingestion",
      status: minutesSince === null ? "not_enough_data" : minutesSince <= 180 ? "healthy" : "warning",
      detail:
        minutesSince === null
          ? "No events recorded in the last 7 days."
          : `${total} events in 7 days; most recent ${minutesSince} minutes ago.`,
    });

    // 2. session_start consistency
    const sessions = new Set<string>();
    const sessionsWithStart = new Set<string>();
    for (const row of rows) {
      const sid = row.session_id?.trim();
      if (!sid) continue;
      sessions.add(sid);
      if (row.event_name === "session_start") sessionsWithStart.add(sid);
    }
    const missingStart = sessions.size - sessionsWithStart.size;
    checks.push({
      name: "Session consistency",
      status:
        sessions.size < 10
          ? "not_enough_data"
          : missingStart / Math.max(1, sessions.size) <= 0.15
            ? "healthy"
            : "warning",
      detail: `${sessions.size} sessions; ${missingStart} without a session_start event (sessions that began before this window count here).`,
    });

    // 3. Duplicate protection
    const seen = new Set<string>();
    let duplicates = 0;
    for (const row of rows) {
      const key = `${row.session_id}|${row.event_name}|${row.occurred_at}`;
      if (seen.has(key)) duplicates += 1;
      seen.add(key);
    }
    checks.push({
      name: "Duplicate protection",
      status: total < 10 ? "not_enough_data" : duplicates === 0 ? "healthy" : "warning",
      detail:
        duplicates === 0
          ? "No identical session/event/timestamp rows observed; event_id uniqueness is collapsing retries."
          : `${duplicates} rows share a session, event name and timestamp. Distinct event_ids kept them, so they are separate events, not retries.`,
    });

    // 3b. Scroll depth coverage and threshold dedupe.
    const pageViewSessions = new Set<string>();
    const scrollSessions = new Set<string>();
    const scrollKeys = new Set<string>();
    let scrollRaw = 0;
    let outboundRaw = 0;
    let outboundWithQuery = 0;
    for (const row of rows) {
      const sid = row.session_id?.trim();
      if (!sid) continue;
      if (row.event_name === "page_view") pageViewSessions.add(sid);
      if (row.event_name === "scroll_depth") {
        scrollRaw += 1;
        scrollSessions.add(sid);
        const pv = String(row.metadata?.["page_view_id"] ?? row.path ?? "");
        scrollKeys.add(`${sid}|${pv}|${String(row.metadata?.["percent"] ?? "")}`);
      }
      if (row.event_name === "outbound_click") {
        outboundRaw += 1;
        const p = String(row.metadata?.["target_path"] ?? "");
        if (p.includes("?") || p.includes("#")) outboundWithQuery += 1;
      }
    }
    const scrollDupes = scrollRaw - scrollKeys.size;
    checks.push({
      name: "Scroll depth coverage",
      status: pageViewSessions.size < 10 ? "not_enough_data" : scrollSessions.size > 0 && scrollDupes === 0 ? "healthy" : "warning",
      detail: `${scrollSessions.size} of ${pageViewSessions.size} page-viewing sessions sent scroll_depth; ${scrollRaw} raw events, ${scrollDupes} repeated thresholds for the same page view.`,
    });
    checks.push({
      name: "Outbound click ingestion",
      status: outboundRaw === 0 ? "not_enough_data" : outboundWithQuery === 0 ? "healthy" : "warning",
      detail: outboundRaw === 0
        ? "No outbound_click events recorded yet in the last 7 days."
        : `${outboundRaw} outbound clicks recorded; ${outboundWithQuery} carried a query string or fragment (should be 0).`,
    });

    // 4. Geo enrichment — measured per recent SESSION, not per event row.
    // Geo enrichment was rolled out mid-window and not every event row needs
    // a location, so an event-level ratio produced a misleading warning.
    const recentCutoff = Date.now() - 24 * 60 * 60 * 1000;
    const recentSessions = new Set<string>();
    const recentSessionsWithGeo = new Set<string>();
    const recentSessionsLowReliability = new Set<string>();
    const recentSessionsWithNetwork = new Set<string>();
    for (const row of rows) {
      const sid = row.session_id?.trim();
      if (!sid) continue;
      if (Date.parse(row.occurred_at) < recentCutoff) continue;
      recentSessions.add(sid);
      if (row.country?.trim() || row.region?.trim() || row.city?.trim()) recentSessionsWithGeo.add(sid);
      if (row.geo_reliability === "low") recentSessionsLowReliability.add(sid);
      if (row.network_type?.trim() && row.network_type.trim() !== "unknown") recentSessionsWithNetwork.add(sid);
    }
    checks.push({
      name: "Location enrichment",
      status:
        recentSessions.size < 10
          ? "not_enough_data"
          : recentSessionsWithGeo.size / recentSessions.size >= 0.5
            ? "healthy"
            : "warning",
      detail: `${recentSessionsWithGeo.size} of ${recentSessions.size} sessions in the last 24 hours carry an approximate country, region or city; ${recentSessionsLowReliability.size} flagged low reliability and ${recentSessionsWithNetwork.size} carry network context (carrier, VPN or hosting). Older events from before geo enrichment rolled out are not counted.`,
    });

    checks.push(await pdfEvidenceCheck(rows, async ids => {
      const { data: views, error, count } = await getSupabaseAdmin().from("page_views")
        .select("visitor_id,session_id,created_at,utm_source,utm_campaign", { count: "exact" })
        .in("session_id", ids)
        .gte("created_at", new Date(Date.parse(start) - 1800000).toISOString())
        .lt("created_at", end).limit(1000);
      if (error || !views || views.length !== count) throw new Error("Incomplete legacy lookup");
      return views;
    }));

    // 4b. Counted PDF opens — integrity of the canonical PDF-access metric.
    {
      const healthClass = classifySessions(rows);
      const access = summarizePdfAccess(rows, healthClass.humanIds);
      checks.push({
        name: "Counted PDF attempted opens",
        status: access.rawActions === 0 ? "not_enough_data" : access.countedMissingPublicationId === 0 ? "healthy" : "warning",
        detail: access.rawActions === 0
          ? "No deliberate Open PDF clicks or historical download actions in the last 7 days."
          : `${access.rawActions} deduplicated PDF-access actions; ${access.counted} attempted opens after excluding ${access.excludedNonHuman} uncertain/internal/test or suspected-automation actions and ${access.excludedNoVisitorId} without a visitor ID. Every distinct qualifying action counts, with no per-visitor limit. ${access.countedMissingPublicationId} counted actions lack a publication ID. ${access.automaticPreviews} PDF viewer loads are separate. Redirects are not confirmed downloads.`,
      });
    }

    // 5. Human signal
    const humanSignals = rows.filter((row) => row.event_name === "human_signal").length;
    checks.push({
      name: "Human interaction signal",
      status: sessions.size < 10 ? "not_enough_data" : humanSignals > 0 ? "healthy" : "warning",
      detail: `${humanSignals} human_signal events across ${sessions.size} sessions.`,
    });

    // 6. Campaign coverage — no tagged sessions is "nothing to judge", not healthy.
    const taggedSessions = new Set<string>();
    const contentSessions = new Set<string>();
    for (const row of rows) {
      const sid = row.session_id?.trim();
      if (!sid) continue;
      if (row.utm_source?.trim()) taggedSessions.add(sid);
      if (row.utm_content?.trim()) contentSessions.add(sid);
    }
    checks.push({
      name: "Campaign fields",
      status: total < 10 || taggedSessions.size === 0 ? "not_enough_data" : "healthy",
      detail:
        taggedSessions.size === 0
          ? `No campaign-tagged sessions in this window, so campaign capture cannot be judged. ${sessions.size} sessions seen.`
          : `${taggedSessions.size} of ${sessions.size} sessions carry a utm_source; ${contentSessions.size} also carry a utm_content variant.`,
    });

    // 7. Download action -> served matching
    const actions = new Set<string>();
    const served = new Set<string>();
    for (const row of rows) {
      const value = (row.metadata ?? {})["action_id"];
      const id = typeof value === "string" && value.trim() ? value.trim() : null;
      if (!id) continue;
      if (row.event_name === "download") actions.add(id);
      if (row.event_name === "download_served") served.add(id);
    }
    const matched = [...actions].filter((id) => served.has(id)).length;
    checks.push({
      name: "Download request matching",
      status:
        actions.size < 10
          ? "not_enough_data"
          : matched / Math.max(1, actions.size) >= 0.7
            ? "healthy"
            : "warning",
      detail: `${matched} of ${actions.size} tagged download actions have a matching served request. A served request means the file redirect was issued, not that the download completed.`,
    });

    return { windowStart: start, windowEnd: end, events: total, checks };
  });

/** Owner-only Thursday 6pm ET acquisition cohorts; first visits come from a service-role-only view. */
export const adminNewcomerCohorts = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) => z.object({ accessToken: z.string().min(10) }).parse(input))
  .handler(async ({ data }) => {
    await requireAnalyticsAdmin(data.accessToken);
    const since = new Date(Date.now() - 25 * 86400000).toISOString();
    // Whether a visit counts is decided by the shared classification, not by
    // the view, so this card agrees with the rest of the dashboard.
    const { shown, weekKeys, events } = await loadNewcomerData(since);
    const rows: Array<Record<string, any>> = shown.length ? qualifyNewcomers(shown, events) : [];
    const weeks = weekKeys.map(key => {
      const items = rows.filter(r => r.week_start_at === key);
      const qualified = items.filter(r => r.qualified_in_first_week);
      const counter = (items: Array<Record<string, any>>, fn: (r: Record<string, any>) => string) => {
        const counts = new Map<string, number>();
        for (const r of items) {
          const v = fn(r);
          counts.set(v, (counts.get(v) ?? 0) + 1);
        }
        return [...counts].map(([label, count]) => ({ label, count })).sort((a,b) => b.count-a.count);
      };
      return {
        weekStart: key,
        // A week with no newcomers yet still ends at the next Thursday 6pm.
        weekEnd: (items[0]?.week_end_at as string | undefined) ??
          new Date(publishingWeekStart(Date.parse(key) + 8 * 86400000)).toISOString(),
        rawNew: items.length, qualifiedNew: qualified.length, excludedOrUncertain: items.length-qualified.length,
        returningLater: qualified.filter(r => Number(r.qualified_later_week_sessions) > 0).length,
        multipleFirstWeekSessions: qualified.filter(r => Number(r.qualified_first_week_sessions) > 1).length,
        withPdfClick: qualified.filter(r => Number(r.open_pdf_clicks) > 0).length,
        withDownloadRequest: qualified.filter(r => Number(r.download_requests) > 0).length,
        withPublicationClick: qualified.filter(r => Number(r.publication_clicks) > 0).length,
        sources: counter(qualified, r => r.first_utm_source || r.first_source_group || "Direct"),
        devices: counter(qualified, r => r.first_device || "Unknown"),
        cities: counter(qualified, r => [r.first_city, r.first_region].filter(Boolean).join(", ") || "Unknown"),
      };
    });
    return { weeks, generatedAt: new Date().toISOString(), note: "Browser IDs, not confirmed people. An ID is new only at its first recorded non-internal event. Qualified means at least one session in its first publication week that counts under the same visit rules as the main dashboard. Source is first observed touch. Thursday 6pm ET week boundary. Raw and excluded numbers remain visible for audit. Later-week returns are incomplete for the latest week." };
  });

// ---------------------------------------------------------------------------
// Owner comparison, channel and daily tracking-health report (read-only)
// ---------------------------------------------------------------------------

/** New York Thursday/Friday/week comparisons plus yesterday's tracking check. */
export const adminEngagementReport = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAnalyticsAdmin(data.accessToken);
    const now = new Date();
    const today = newYorkDayKey(now);
    // Yesterday plus four earlier same weekdays for the health baseline.
    const start = startOfNewYorkDay(addDaysToDayKey(today, -29));
    const rows = await fetchEventsBetween(start, now.toISOString());
    const windows = comparisonWindows(now);
    const firstSeen = firstSeenByVisitor(rows);
    // A browser already seen before the earliest compared window is returning
    // in all of them; only the rest need a lookup in older history.
    const earliest = Math.min(...windows.map((w) => Date.parse(w.previous.start)));
    const unsettled = [...firstSeen].filter(([, at]) => at >= earliest).map(([id]) => id);
    const history = { priorVisitors: await fetchPriorVisitors(unsettled, start), firstSeen };
    const comparisons = windows.map((comparison) => ({
      ...comparison,
      currentSummary: summarizeWindow(rows, comparison.current, history),
      previousSummary: summarizeWindow(rows, comparison.previous, history),
    }));
    const week = comparisons.find((c) => c.id === "week")!;
    return {
      generatedAt: now.toISOString(),
      comparisons,
      channels: channelReport(rows, week.current, history),
      pdf: reconcilePdfActions(rows, week.current),
      health: evaluateDailyHealth(rows, addDaysToDayKey(today, -1)),
    };
  });
