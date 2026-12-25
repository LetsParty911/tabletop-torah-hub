// Pure builders for the owner's comparison, channel and PDF reconciliation
// report. Nothing here writes, reclassifies or changes a stored row.

import { addDaysToDayKey, newYorkDayKey, startOfNewYorkDay } from "./admin-reports";
import { summarizeReaderAdoption } from "./feature-adoption";
import { classifySessions, type SessionEventRow } from "./human-sessions";
import { isOpenPdfClick } from "./open-pdf-clicks";
import { isClientReturningEvidence } from "./visitor-return-evidence";

export type ReportRow = SessionEventRow & {
  event_id?: string | null;
  is_new_visitor?: boolean | null;
  country?: string | null;
  utm_source?: string | null;
  publication_id?: string | null;
  publication_title?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type TimeWindow = { start: string; end: string };
export type Comparison = {
  id: "thursday" | "friday" | "week";
  label: string;
  inProgress: boolean;
  current: TimeWindow;
  previous: TimeWindow;
};

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/**
 * Latest Thursday and Friday against the ones a week before, and the last seven
 * completed days against the seven before them. New York calendar days. A day
 * still in progress is compared with the same elapsed time a week earlier.
 */
export function comparisonWindows(now: Date = new Date()): Comparison[] {
  const today = newYorkDayKey(now);
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();

  const day = (id: "thursday" | "friday", target: number, name: string): Comparison => {
    const back = (weekday - target + 7) % 7;
    const key = addDaysToDayKey(today, -back);
    const before = addDaysToDayKey(key, -7);
    const inProgress = back === 0;
    const start = startOfNewYorkDay(key);
    const previousStart = startOfNewYorkDay(before);
    const elapsed = now.getTime() - Date.parse(start);
    return {
      id,
      inProgress,
      label: inProgress
        ? `${name} so far vs the same hours last ${name}`
        : `${name} ${key} vs ${before}`,
      current: {
        start,
        end: inProgress ? now.toISOString() : startOfNewYorkDay(addDaysToDayKey(key, 1)),
      },
      previous: {
        start: previousStart,
        end: inProgress
          ? new Date(Date.parse(previousStart) + elapsed).toISOString()
          : startOfNewYorkDay(addDaysToDayKey(before, 1)),
      },
    };
  };

  return [
    day("thursday", 4, "Thursday"),
    day("friday", 5, "Friday"),
    {
      id: "week",
      label: "Last 7 completed days vs the 7 before",
      inProgress: false,
      current: {
        start: startOfNewYorkDay(addDaysToDayKey(today, -7)),
        end: startOfNewYorkDay(today),
      },
      previous: {
        start: startOfNewYorkDay(addDaysToDayKey(today, -14)),
        end: startOfNewYorkDay(addDaysToDayKey(today, -7)),
      },
    },
  ];
}

export function rowsInWindow<T extends ReportRow>(rows: readonly T[], window: TimeWindow): T[] {
  const start = Date.parse(window.start);
  const end = Date.parse(window.end);
  return rows.filter((row) => {
    const at = Date.parse(row.occurred_at);
    return at >= start && at < end;
  });
}

/** Earliest time each browser ID appears anywhere in the loaded rows. */
export function firstSeenByVisitor(rows: readonly ReportRow[]): Map<string, number> {
  const first = new Map<string, number>();
  for (const row of rows) {
    const visitor = text(row.visitor_id);
    const at = Date.parse(row.occurred_at);
    if (!visitor || !Number.isFinite(at)) continue;
    const known = first.get(visitor);
    if (known === undefined || at < known) first.set(visitor, at);
  }
  return first;
}

type History = {
  /** Browser IDs with history older than the loaded rows. */
  priorVisitors: Set<string>;
  firstSeen: Map<string, number>;
};

function classifyWindow(rows: ReportRow[]) {
  const classified = classifySessions(rows);
  const human = rows.filter(
    (row) => row.session_id && classified.humanIds.has(row.session_id.trim()),
  );
  return { classified, human };
}

function returningVisitors(human: ReportRow[], window: TimeWindow, history: History): Set<string> {
  const start = Date.parse(window.start);
  const returning = new Set<string>();
  for (const row of human) {
    const visitor = text(row.visitor_id);
    if (!visitor) continue;
    if (
      history.priorVisitors.has(visitor) ||
      (history.firstSeen.get(visitor) ?? Infinity) < start ||
      isClientReturningEvidence(row)
    )
      returning.add(visitor);
  }
  return returning;
}

const actionKey = (row: ReportRow) =>
  text(row.metadata?.["action_id"]) ||
  text(row.event_id) ||
  `${row.session_id}|${row.publication_id}|${row.occurred_at}`;

function pdfEngagement(human: ReportRow[]) {
  const opens = new Set<string>();
  const downloads = new Set<string>();
  const openers = new Set<string>();
  const requesters = new Set<string>();
  for (const row of human) {
    const visitor = text(row.visitor_id);
    if (isOpenPdfClick(row)) {
      opens.add(actionKey(row));
      if (visitor) openers.add(visitor);
    } else if (row.event_name === "download") {
      downloads.add(actionKey(row));
      if (visitor) requesters.add(visitor);
    }
  }
  return {
    openClicks: opens.size,
    downloadRequests: downloads.size,
    openVisitors: openers.size,
    downloadVisitors: requesters.size,
    pdfVisitors: new Set([...openers, ...requesters]).size,
  };
}

function countVisitors(human: ReportRow[], field: "country" | "device_type") {
  const byLabel = new Map<string, Set<string>>();
  const assigned = new Set<string>();
  for (const row of human) {
    const visitor = text(row.visitor_id);
    const label = text(row[field]);
    // One browser is counted under the first value it reported.
    if (!visitor || !label || assigned.has(visitor)) continue;
    assigned.add(visitor);
    const set = byLabel.get(label) ?? new Set<string>();
    set.add(visitor);
    byLabel.set(label, set);
  }
  return [...byLabel.entries()]
    .map(([label, set]) => ({ label, visitors: set.size }))
    .sort((a, b) => b.visitors - a.visitors || a.label.localeCompare(b.label));
}

function popularPublications(human: ReportRow[]) {
  const items = new Map<
    string,
    { title: string; visitors: Set<string>; opens: Set<string>; downloads: Set<string> }
  >();
  for (const row of human) {
    const open = isOpenPdfClick(row);
    const id = text(row.publication_id);
    if (!id || (!open && row.event_name !== "download")) continue;
    const item = items.get(id) ?? {
      title: id,
      visitors: new Set(),
      opens: new Set(),
      downloads: new Set(),
    };
    if (text(row.publication_title)) item.title = text(row.publication_title);
    if (text(row.visitor_id)) item.visitors.add(text(row.visitor_id));
    (open ? item.opens : item.downloads).add(actionKey(row));
    items.set(id, item);
  }
  return [...items.entries()]
    .map(([id, item]) => ({
      id,
      title: item.title,
      visitors: item.visitors.size,
      opens: item.opens.size,
      downloads: item.downloads.size,
    }))
    .sort((a, b) => b.visitors - a.visitors || b.opens - a.opens || a.title.localeCompare(b.title))
    .slice(0, 10);
}

export function summarizeWindow(
  allRows: readonly ReportRow[],
  window: TimeWindow,
  history: History,
) {
  const rows = rowsInWindow(allRows, window);
  const { classified, human } = classifyWindow(rows);
  const high = new Set<string>();
  const all = new Set<string>();
  for (const session of classified.sessions.values()) {
    if (!session.visitorId || !classified.humanIds.has(session.id)) continue;
    all.add(session.visitorId);
    if (classified.confidence.get(session.id) === "high_confidence_human")
      high.add(session.visitorId);
  }
  const returning = returningVisitors(human, window, history);
  const returningCount = [...all].filter((id) => returning.has(id)).length;

  return {
    visitors: all.size,
    highConfidenceVisitors: high.size,
    likelyOnlyVisitors: all.size - high.size,
    sessions: {
      qualified: classified.humanIds.size,
      highConfidence: classified.counts.high_confidence_human,
      likelyHuman: classified.counts.likely_human,
    },
    excluded: {
      uncertain: classified.counts.uncertain,
      automation: classified.counts.suspected_automation,
      internal: classified.counts.internal_test,
    },
    newVisitors: all.size - returningCount,
    returningVisitors: returningCount,
    ...pdfEngagement(human),
    countries: countVisitors(human, "country").slice(0, 8),
    devices: countVisitors(human, "device_type"),
    publications: popularPublications(human),
    adoption: summarizeReaderAdoption(human),
  };
}

export type WindowSummary = ReturnType<typeof summarizeWindow>;

const BEIT_SHEMESH = new Set([
  "beit_shemesh",
  "rbs_aleph",
  "rbs_gimmel",
  "sunshine_magazine",
  "shemeshlist",
]);

/** Advertising channel of one visit, from its link tag first, then its referrer. */
export function channelOf(row: Pick<ReportRow, "utm_source" | "referrer_host" | "source_group">): {
  channel: string;
  detail: string;
} {
  // Shared links often pick up trailing punctuation ("…=ourkehilla.").
  const source = text(row.utm_source)
    .toLowerCase()
    .replace(/[^a-z0-9]+$/, "");
  const referrer = text(row.referrer_host).toLowerCase();
  if (source === "sender.net" || source === "sender" || /(^|\.)sender\.net$/.test(referrer)) {
    return { channel: "Sender.net email", detail: source || referrer };
  }
  if (source.startsWith("ourkehilla") || referrer.includes("ourkehilla")) {
    return { channel: "OurKehilla", detail: source || referrer };
  }
  if (BEIT_SHEMESH.has(source)) return { channel: "Beit Shemesh", detail: source };
  return { channel: text(row.source_group) || "Direct", detail: source || referrer };
}

/** Each visit belongs to the channel it arrived through. */
export function channelReport(allRows: readonly ReportRow[], window: TimeWindow, history: History) {
  const rows = rowsInWindow(allRows, window).sort((a, b) =>
    a.occurred_at.localeCompare(b.occurred_at),
  );
  const { classified, human } = classifyWindow(rows);
  const tagged = new Map<string, ReturnType<typeof channelOf>>();
  const bestRank = new Map<string, number>();
  for (const row of human) {
    const session = row.session_id!.trim();
    const channel = channelOf(row);
    // A link tag beats an untagged referrer, which beats "Direct".
    const rank = text(row.utm_source) ? 2 : channel.channel !== "Direct" ? 1 : 0;
    if (rank > (bestRank.get(session) ?? -1)) {
      bestRank.set(session, rank);
      tagged.set(session, channel);
    }
  }

  const returning = returningVisitors(human, window, history);
  const groups = new Map<string, ReportRow[]>();
  for (const row of human) {
    const channel = tagged.get(row.session_id!.trim())!.channel;
    const list = groups.get(channel) ?? [];
    list.push(row);
    groups.set(channel, list);
  }

  return [...groups.entries()]
    .map(([channel, list]) => {
      const visitors = new Set(list.map((row) => text(row.visitor_id)).filter(Boolean));
      const sessions = new Set(list.map((row) => row.session_id!.trim()));
      const returningCount = [...visitors].filter((id) => returning.has(id)).length;
      const details = new Map<string, number>();
      for (const session of sessions) {
        const detail = tagged.get(session)!.detail;
        if (detail) details.set(detail, (details.get(detail) ?? 0) + 1);
      }
      return {
        channel,
        visitors: visitors.size,
        sessions: sessions.size,
        highConfidenceSessions: [...sessions].filter(
          (id) => classified.confidence.get(id) === "high_confidence_human",
        ).length,
        newVisitors: visitors.size - returningCount,
        returningVisitors: returningCount,
        ...pdfEngagement(list),
        details: [...details.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([label, count]) => ({ label, sessions: count })),
      };
    })
    .sort((a, b) => b.visitors - a.visitors || a.channel.localeCompare(b.channel));
}

type RequestTally = { requested: number; redirected: number; failed: number; noResult: number };

/**
 * Matches each Open PDF click and download request to what the server did,
 * using the shared action id. "Redirected" means the server pointed the
 * browser at the file. It is not proof the file arrived, was read or was saved.
 */
export function reconcilePdfActions(allRows: readonly ReportRow[], window: TimeWindow) {
  // Results can land seconds after a click that sits just inside the window.
  const rows = rowsInWindow(allRows, window);
  const { classified, human } = classifyWindow(rows);
  const redirected = new Set<string>();
  const failed = new Set<string>();
  const serverActions = new Set<string>();
  const clickActions = new Set<string>();
  let untrackedResults = 0;

  for (const row of rows) {
    if (row.event_name !== "pdf_route_result" && row.event_name !== "download_served") continue;
    const action = text(row.metadata?.["action_id"]);
    if (!action) {
      untrackedResults += 1;
      continue;
    }
    serverActions.add(action);
    const status = Number(row.metadata?.["http_status"]);
    if (row.event_name === "download_served" || status === 302) redirected.add(action);
    else if (status >= 400) failed.add(action);
  }

  const tally = (
    match: (row: ReportRow) => boolean,
  ): RequestTally & { withoutActionId: number } => {
    const actions = new Set<string>();
    const unkeyed = new Set<string>();
    for (const row of human) {
      if (!match(row)) continue;
      const action = text(row.metadata?.["action_id"]);
      if (action) actions.add(action);
      else unkeyed.add(actionKey(row));
    }
    for (const action of actions) clickActions.add(action);
    const list = [...actions];
    const ok = list.filter((id) => redirected.has(id)).length;
    const bad = list.filter((id) => !redirected.has(id) && failed.has(id)).length;
    return {
      requested: list.length,
      redirected: ok,
      failed: bad,
      noResult: list.length - ok - bad,
      withoutActionId: unkeyed.size,
    };
  };

  const openPdf = tally(isOpenPdfClick);
  const downloads = tally((row) => row.event_name === "download");
  // A click from an excluded visit still explains its server result.
  for (const row of rows) {
    if (classified.humanIds.has(text(row.session_id))) continue;
    if (row.event_name === "publication_click" || row.event_name === "download") {
      clickActions.add(text(row.metadata?.["action_id"]));
    }
  }

  return {
    openPdf,
    downloads,
    serverResultsWithoutClick: [...serverActions].filter((id) => !clickActions.has(id)).length,
    serverResultsWithoutActionId: untrackedResults,
    automaticViewerLoads: human.filter((row) => row.event_name === "pdf_open").length,
  };
}

export type PdfReconciliation = ReturnType<typeof reconcilePdfActions>;
