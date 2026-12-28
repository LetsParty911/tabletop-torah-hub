import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { classifySessions, withClassifierColumns } from "@/lib/human-sessions";
import { isClientNewVisitorEvidence, isClientReturningEvidence } from "@/lib/visitor-return-evidence";
import { DEFAULT_MAX_ROWS, eachPageByTime, mapInOrder, sharedStrings } from "@/lib/read-all-rows";

export function isPdfRequest(name: string | null, metadata: unknown): boolean {
  if (name === "download") return true;
  return name === "publication_click" && (metadata as { action?: unknown } | null)?.action === "open_pdf";
}

async function requireAdmin(accessToken: string) {
  const { createClient } = await import("@supabase/supabase-js");
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Server misconfigured");
  const cloud = createClient(url, key, {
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

type Row = {
  event_name: string | null;
  occurred_at: string;
  visitor_id: string | null;
  session_id: string | null;
  is_new_visitor: boolean | null;
  path: string | null;
  landing_path: string | null;
  publication_id: string | null;
  publication_title: string | null;
  publication_series: string | null;
  publisher: string | null;
  parsha: string | null;
  device_type: string | null;
  source_group: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  postal_code: string | null;
  metadata: Record<string, unknown> | null;
  referrer_host?: string | null;
  user_agent?: string | null;
  is_internal?: boolean | null;
  as_organization?: string | null;
};

const BASE_COLUMNS = "event_name, occurred_at, visitor_id, session_id, is_new_visitor, path, landing_path, publication_id, publication_title, publication_series, publisher, parsha, device_type, source_group, country, region, city, postal_code, metadata";
// Every column the shared classifier reads. There is no probe or fallback list:
// without these fields the counts would be wrong, so a failed read is shown as
// an error and the next request simply tries again.
const COLUMNS = withClassifierColumns(BASE_COLUMNS);

/** Keeps only rows from high_confidence_human / likely_human sessions. */
function humanRowsOnly<T extends Row>(rows: T[]): T[] {
  const { humanIds } = classifySessions(rows);
  return rows.filter((row) => {
    const sid = row.session_id?.trim();
    return sid ? humanIds.has(sid) : false;
  });
}

type Publication = {
  id: string;
  title: string;
  series: string | null;
  publisher: string | null;
  parsha: string | null;
};

type Session = {
  id: string;
  visitorId: string;
  startedAt: string;
  lastAt: string;
  source: string;
  device: string;
  landingPath: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  postalCode: string | null;
  pages: string[];
  clicks: Map<string, Publication>;
  accesses: Map<string, Publication>;
  downloads: Map<string, Publication>;
  downloadEvents: number;
  firstDownloadAt: string | null;
  activeSeconds: number;
  activeInRange: boolean;
  isNewVisitor: boolean | null;
};

type Visitor = {
  id: string;
  sessions: Session[];
  firstDownloadAt: string | null;
  firstDownloadSessionNumber: number | null;
};

const nonempty = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const hours = (a: string, b: string) =>
  Math.max(0, (new Date(b).getTime() - new Date(a).getTime()) / 3_600_000);
const shortId = (id: string) => id.replace(/-/g, "").slice(0, 8).toUpperCase();

// Approximate, network-derived location label, e.g. "Passaic, NJ 07055, US".
function locationLabel(session: {
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
}): string | null {
  const head = [session.city, [session.region, session.postalCode].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  const label = [head, session.country].filter(Boolean).join(", ");
  return label || null;
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function publicationOf(row: Row): Publication | null {
  const id = nonempty(row.publication_id);
  if (!id) return null;
  return {
    id,
    title: nonempty(row.publication_title) ?? "Untitled",
    series: nonempty(row.publication_series),
    publisher: nonempty(row.publisher),
    parsha: nonempty(row.parsha),
  };
}

type Keep = ReturnType<typeof sharedStrings>;

// A long range is cut into equal parts and a few are read at once; visitor
// batches are read the same way.
const RANGE_PARTS = 12;
const AT_ONCE = 3;

async function fetchRows(keep: Keep, since?: string, visitorIds?: string[], before?: string): Promise<Row[]> {
  const admin = getSupabaseAdmin();
  const starts: Array<string | undefined> = [since];
  if (since) {
    const first = Date.parse(since);
    const width = (Date.now() - first) / RANGE_PARTS;
    for (let i = 1; i < RANGE_PARTS; i++) starts.push(new Date(first + Math.round(width * i)).toISOString());
  }
  let total = 0;
  const parts = await mapInOrder(starts, AT_ONCE, async (partStart, index) => {
    // The last part has no end, so a visit arriving during the read is not cut off.
    const partEnd = starts[index + 1] ?? before;
    const rows: Row[] = [];
    await eachPageByTime<Row>(
      (after, from, to) => {
        let query = admin
          .from("analytics_events")
          .select(COLUMNS)
          .order("occurred_at", { ascending: true })
          .order("event_id", { ascending: true })
          .range(from, to);
        const start = after ?? partStart;
        if (start) query = query.gte("occurred_at", start);
        if (partEnd) query = query.lt("occurred_at", partEnd);
        if (visitorIds?.length) query = query.in("visitor_id", visitorIds);
        return query;
      },
      (page) => {
        total += page.length;
        if (total > DEFAULT_MAX_ROWS)
          throw new Error("This report holds more records than it can read. Choose a shorter range.");
        for (const row of page) rows.push(keep(row));
      },
    );
    return rows;
  });
  return parts.flat();
}

async function fetchHistory(keep: Keep, visitorIds: string[], before: string): Promise<Row[]> {
  const batches: string[][] = [];
  for (let index = 0; index < visitorIds.length; index += 75) batches.push(visitorIds.slice(index, index + 75));
  const found = await mapInOrder(batches, AT_ONCE, (batch) => fetchRows(keep, undefined, batch, before));
  return found.flat();
}

function buildVisitors(rows: Row[], since: string): Visitor[] {
  const sessionMap = new Map<string, Session>();

  for (const row of rows) {
    const visitorId = nonempty(row.visitor_id);
    const sessionId = nonempty(row.session_id);
    if (!visitorId || !sessionId) continue;

    let session = sessionMap.get(sessionId);
    if (!session) {
      session = {
        id: sessionId,
        visitorId,
        startedAt: row.occurred_at,
        lastAt: row.occurred_at,
        source: nonempty(row.source_group) ?? "Direct",
        device: nonempty(row.device_type) ?? "unknown",
        landingPath: nonempty(row.landing_path),
        country: null,
        region: null,
        city: null,
        postalCode: null,
        pages: [],
        clicks: new Map(),
        accesses: new Map(),
        downloads: new Map(),
        downloadEvents: 0,
        firstDownloadAt: null,
        activeSeconds: 0,
        activeInRange: row.occurred_at >= since,
        isNewVisitor: isClientReturningEvidence(row) ? false : isClientNewVisitorEvidence(row) ? true : null,
      };
      sessionMap.set(sessionId, session);
    }

    session.activeInRange ||= row.occurred_at >= since;
    if (row.occurred_at < session.startedAt) session.startedAt = row.occurred_at;
    if (row.occurred_at > session.lastAt) session.lastAt = row.occurred_at;
    if (session.source === "Direct" && nonempty(row.source_group)) {
      session.source = nonempty(row.source_group)!;
    }
    if (session.device === "unknown" && nonempty(row.device_type)) {
      session.device = nonempty(row.device_type)!;
    }
    // First non-empty approximate location observed for the session.
    session.country ??= nonempty(row.country);
    session.region ??= nonempty(row.region);
    session.city ??= nonempty(row.city);
    session.postalCode ??= nonempty(row.postal_code);
    // A canonical false value is strong evidence this is not the visitor's first session.
    // Let false dominate in case older rows contain a mixture of null/true/false values.
    if (isClientReturningEvidence(row)) session.isNewVisitor = false;
    else if (session.isNewVisitor == null && isClientNewVisitorEvidence(row))
      session.isNewVisitor = true;

    const name = nonempty(row.event_name) ?? "";
    if (
      name === "page_view" &&
      row.path &&
      session.pages.length < 8 &&
      !session.pages.includes(row.path)
    ) {
      session.pages.push(row.path);
    }

    const publication = publicationOf(row);
    if (publication) {
      if (name === "publication_click") session.clicks.set(publication.id, publication);
      // Deliberate requests only. pdf_open is an automatic desktop iframe load
      // and never fires for phones or for the Open PDF button.
      if (isPdfRequest(name, row.metadata)) {
        session.accesses.set(publication.id, publication);
      }
      if (name === "download") {
        session.downloads.set(publication.id, publication);
        session.downloadEvents += 1;
        if (!session.firstDownloadAt || row.occurred_at < session.firstDownloadAt) {
          session.firstDownloadAt = row.occurred_at;
        }
      }
    }

    if (name === "heartbeat") {
      const seconds = Number(row.metadata?.["active_seconds"] ?? 0);
      if (Number.isFinite(seconds) && seconds > 0) session.activeSeconds += Math.min(seconds, 20);
    }
  }

  const visitorMap = new Map<string, Visitor>();
  for (const session of sessionMap.values()) {
    const visitor = visitorMap.get(session.visitorId) ?? {
      id: session.visitorId,
      sessions: [],
      firstDownloadAt: null,
      firstDownloadSessionNumber: null,
    };
    visitor.sessions.push(session);
    visitorMap.set(session.visitorId, visitor);
  }

  const visitors = [...visitorMap.values()];
  for (const visitor of visitors) {
    visitor.sessions.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    visitor.sessions.forEach((session, index) => {
      if (
        session.firstDownloadAt &&
        (!visitor.firstDownloadAt || session.firstDownloadAt < visitor.firstDownloadAt)
      ) {
        visitor.firstDownloadAt = session.firstDownloadAt;
        visitor.firstDownloadSessionNumber = index + 1;
      }
    });
  }
  return visitors;
}

function firstActiveIndex(visitor: Visitor) {
  return visitor.sessions.findIndex((session) => session.activeInRange);
}

function isReturning(visitor: Visitor) {
  return visitor.sessions.some(
    (session, index) => session.activeInRange && (index >= 1 || session.isNewVisitor === false),
  );
}

function hasObservedLifetimeStart(visitor: Visitor) {
  return visitor.sessions[0]?.isNewVisitor === true;
}

export const adminPhase2ReturningAnalyticsV2 = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; days?: number }) =>
    z
      .object({
        accessToken: z.string().min(10),
        days: z.number().int().min(1).max(365).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const days = data.days ?? 90;
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const keep = sharedStrings();
    const inRange = humanRowsOnly(await fetchRows(keep, since));
    const activeIds = [
      ...new Set(
        inRange.map((row) => nonempty(row.visitor_id)).filter((id): id is string => Boolean(id)),
      ),
    ];
    const history = humanRowsOnly(await fetchHistory(keep, activeIds, since));
    const visitors = buildVisitors([...history, ...inRange], since).filter(
      (visitor) => firstActiveIndex(visitor) >= 0,
    );
    const returning = visitors.filter(isReturning);
    const converted = visitors.filter((visitor) => visitor.firstDownloadAt !== null);

    const repeatSessions = visitors.reduce(
      (total, visitor) =>
        total +
        visitor.sessions.filter(
          (session, index) =>
            session.activeInRange && (index >= 1 || session.isNewVisitor === false),
        ).length,
      0,
    );

    // Return delay is a lifetime metric: session 1 -> session 2. Do not substitute
    // "first session in the selected range", which can be a visitor's 5th or 20th session.
    // If the first canonical session is not observed, the delay is unknown and excluded.
    const returnDelays = returning.flatMap((visitor) => {
      if (!hasObservedLifetimeStart(visitor) || visitor.sessions.length < 2) return [];
      return [hours(visitor.sessions[0]!.startedAt, visitor.sessions[1]!.startedAt) / 24];
    });

    // Likewise, time-to-first-download is only a true lifetime duration when the
    // visitor's canonical first session is present in history.
    const conversionHours = converted.flatMap((visitor) => {
      if (!hasObservedLifetimeStart(visitor) || !visitor.firstDownloadAt) return [];
      return [hours(visitor.sessions[0]!.startedAt, visitor.firstDownloadAt)];
    });

    const repeatConversion = [
      { key: "1st lifetime session", min: 1, max: 1 },
      { key: "2nd lifetime session", min: 2, max: 2 },
      { key: "3rd+ lifetime sessions", min: 3, max: Number.MAX_SAFE_INTEGER },
    ].map((bucket) => {
      let sessions = 0;
      let convertedSessions = 0;
      for (const visitor of visitors) {
        visitor.sessions.forEach((session, index) => {
          const ordinal = index + 1;
          if (!session.activeInRange || ordinal < bucket.min || ordinal > bucket.max) return;
          sessions += 1;
          if (session.downloadEvents > 0) convertedSessions += 1;
        });
      }
      return {
        key: bucket.key,
        sessions,
        convertedSessions,
        conversionRate: sessions ? convertedSessions / sessions : 0,
      };
    });

    type Cohort = {
      source: string;
      visitors: number;
      returnedVisitors: number;
      convertedVisitors: number;
      sessions: number;
      downloads: number;
    };
    const cohortMap = new Map<string, Cohort>();
    for (const visitor of visitors) {
      const source = visitor.sessions[0]?.source ?? "Direct";
      const cohort = cohortMap.get(source) ?? {
        source,
        visitors: 0,
        returnedVisitors: 0,
        convertedVisitors: 0,
        sessions: 0,
        downloads: 0,
      };
      const activeSessions = visitor.sessions.filter((session) => session.activeInRange);
      cohort.visitors += 1;
      cohort.sessions += activeSessions.length;
      cohort.downloads += activeSessions.reduce((sum, session) => sum + session.downloadEvents, 0);
      if (isReturning(visitor)) cohort.returnedVisitors += 1;
      if (visitor.firstDownloadAt) cohort.convertedVisitors += 1;
      cohortMap.set(source, cohort);
    }
    const cohorts = [...cohortMap.values()]
      .map((cohort) => ({
        ...cohort,
        returnRate: cohort.visitors ? cohort.returnedVisitors / cohort.visitors : 0,
        conversionRate: cohort.visitors ? cohort.convertedVisitors / cohort.visitors : 0,
        avgSessions: cohort.visitors ? cohort.sessions / cohort.visitors : 0,
      }))
      .sort((a, b) => b.visitors - a.visitors);

    type Affinity = {
      id: string;
      title: string;
      series: string | null;
      publisher: string | null;
      parsha: string | null;
      visitors: Set<string>;
      repeatVisitors: Set<string>;
      accesses: number;
      downloads: number;
      sessionsByVisitor: Map<string, Set<string>>;
    };
    const affinityMap = new Map<string, Affinity>();
    for (const visitor of returning) {
      for (const session of visitor.sessions.filter((item) => item.activeInRange)) {
        const touched = new Map<string, Publication>([...session.accesses, ...session.downloads]);
        for (const [id, publication] of touched) {
          const affinity = affinityMap.get(id) ?? {
            id,
            title: publication.title,
            series: publication.series,
            publisher: publication.publisher,
            parsha: publication.parsha,
            visitors: new Set<string>(),
            repeatVisitors: new Set<string>(),
            accesses: 0,
            downloads: 0,
            sessionsByVisitor: new Map<string, Set<string>>(),
          };
          affinity.visitors.add(visitor.id);
          const sessionSet = affinity.sessionsByVisitor.get(visitor.id) ?? new Set<string>();
          sessionSet.add(session.id);
          affinity.sessionsByVisitor.set(visitor.id, sessionSet);
          if (sessionSet.size >= 2) affinity.repeatVisitors.add(visitor.id);
          if (session.accesses.has(id)) affinity.accesses += 1;
          if (session.downloads.has(id)) affinity.downloads += 1;
          affinityMap.set(id, affinity);
        }
      }
    }
    const publicationAffinities = [...affinityMap.values()]
      .map((affinity) => ({
        id: affinity.id,
        title: affinity.title,
        series: affinity.series,
        publisher: affinity.publisher,
        parsha: affinity.parsha,
        returningVisitors: affinity.visitors.size,
        repeatVisitors: affinity.repeatVisitors.size,
        clicks: 0,
        accesses: affinity.accesses,
        downloads: affinity.downloads,
      }))
      .sort((a, b) => b.returningVisitors - a.returningVisitors || b.downloads - a.downloads)
      .slice(0, 30);

    const journeys = returning
      .map((visitor) => {
        const activeSessions = visitor.sessions.filter((session) => session.activeInRange);
        const first = visitor.sessions[0]!;
        const last = visitor.sessions[visitor.sessions.length - 1]!;
        return {
          visitor: shortId(visitor.id),
          firstSeenAt: first.startedAt,
          lastSeenAt: last.lastAt,
          source: first.source,
          firstDevice: first.device,
          sessions: visitor.sessions.length,
          daysSinceFirstVisit: hours(first.startedAt, last.lastAt) / 24,
          totalDownloads: activeSessions.reduce((sum, session) => sum + session.downloadEvents, 0),
          totalActiveSeconds: Math.round(
            activeSessions.reduce((sum, session) => sum + session.activeSeconds, 0),
          ),
          firstDownloadSessionNumber: visitor.firstDownloadSessionNumber,
          topPublications: [] as Array<{ title: string; sessions: number }>,
          sessionJourney: visitor.sessions.slice(-6).map((session, index, shown) => ({
            sessionNumber: visitor.sessions.length - shown.length + index + 1,
            startedAt: session.startedAt,
            source: session.source,
            device: session.device,
            landingPath: session.landingPath,
            approximateLocation: locationLabel(session),
            pages: session.pages.slice(0, 5),
            impressionCount: 0,
            clicked: [...session.clicks.values()]
              .map((publication) => publication.title)
              .slice(0, 4),
            accessed: [...session.accesses.values()]
              .map((publication) => publication.title)
              .slice(0, 4),
            downloaded: [...session.downloads.values()]
              .map((publication) => publication.title)
              .slice(0, 4),
            activeSeconds: Math.round(session.activeSeconds),
            inReportingRange: session.activeInRange,
          })),
        };
      })
      .sort((a, b) => b.sessions - a.sessions || b.lastSeenAt.localeCompare(a.lastSeenAt))
      .slice(0, 20);

    const knownLifetimeStartVisitors = visitors.filter(hasObservedLifetimeStart).length;

    return {
      ok: true as const,
      days,
      since,
      methodology:
        "The selected range defines the active visitor population. Earlier canonical history is loaded for those visitors. A visitor is returning when an in-range session is lifetime session 2+ or carries canonical non-first-session evidence. Lifetime timing medians use only visitors whose first canonical session is observed.",
      totals: {
        uniqueVisitors: visitors.length,
        returningVisitors: returning.length,
        returnRate: visitors.length ? returning.length / visitors.length : 0,
        totalSessions: visitors.reduce(
          (sum, visitor) =>
            sum + visitor.sessions.filter((session) => session.activeInRange).length,
          0,
        ),
        repeatSessions,
        convertedVisitors: converted.length,
        visitorConversionRate: visitors.length ? converted.length / visitors.length : 0,
        medianDaysToReturn: median(returnDelays),
        medianHoursToFirstDownload: median(conversionHours),
        knownLifetimeStartVisitors,
      },
      timeToConversion: {
        firstSession: visitors.filter(
          (visitor) =>
            hasObservedLifetimeStart(visitor) && visitor.firstDownloadSessionNumber === 1,
        ).length,
        laterSession: visitors.filter(
          (visitor) =>
            hasObservedLifetimeStart(visitor) && (visitor.firstDownloadSessionNumber ?? 0) > 1,
        ).length,
        noDownload: visitors.filter((visitor) => visitor.firstDownloadAt === null).length,
      },
      repeatConversion,
      cohorts,
      publicationAffinities,
      journeys,
      rawEventCount: inRange.length,
      historicalEventCount: history.length,
    };
  });
