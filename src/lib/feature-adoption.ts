import { canonicalInstallMetadata } from "./pwa-install-controller";
import { canonicalCalendarMetadata } from "./calendar-tracking";

// Pure helpers for reader-feature tracking: My Shabbos Table print copies,
// My Favorites and the extra link tags carried by shared links.
//
// Nothing here changes how a visit is attributed or classified; it only names
// what is recorded and how the admin report counts it.

/** One event name for the whole print-copy flow; the step is metadata.action. */
export const MY_TABLE_PDF_EVENT = "my_table_pdf";
export type MyTablePdfAction = "prepare" | "ready" | "failed" | "open" | "save";

/** Why a print copy could not be prepared. Never the raw error text. */
export function tablePdfFailureReason(error: unknown): "publication_unavailable" | "assembly_failed" {
  return error instanceof Error && error.message.startsWith("Couldn’t prepare")
    ? "publication_unavailable"
    : "assembly_failed";
}

const CLICK_ID_PARAMS = ["fbclid", "gclid", "msclkid"] as const;
const clean = (value: string | null, max: number) => {
  const text = value?.trim();
  return text ? text.slice(0, max) : null;
};

/**
 * Extra link tags for a visit record. `ref`, `utm_term` and `utm_id` keep their
 * value. Advertising click IDs identify one click by one person, so only the
 * kind (fbclid / gclid / msclkid) is kept, never the value.
 */
export function linkTagMetadata(search: string): Record<string, string> {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return {};
  }
  const tags: Record<string, string> = {};
  const ref = clean(params.get("ref"), 80);
  const term = clean(params.get("utm_term"), 120);
  const id = clean(params.get("utm_id"), 80);
  const clickId = CLICK_ID_PARAMS.find((name) => clean(params.get(name), 1));
  if (ref) tags["link_ref"] = ref;
  if (term) tags["link_utm_term"] = term;
  if (id) tags["link_utm_id"] = id;
  if (clickId) tags["link_click_id"] = clickId;
  return tags;
}

export type FeatureAdoptionRow = {
  event_id?: string | null;
  event_name: string | null;
  session_id?: string | null;
  metadata?: Record<string, unknown> | null;
};

type Count = { label: string; sessions: number };
export type FeatureAdoption = {
  favorites: { saves: number; removes: number; viewOpens: number; sessions: number };
  tableUse: { exposedSessions: number; addSessions: number; openSessions: number; nonemptyOpenSessions: number; pdfOptionsSessions: number };
  tablePdf: { attempts: number; ready: number; failed: number; opened: number; saved: number; sessions: number };
  installCalendar: InstallCalendarSummary;
  linkTags: { refs: Count[]; clickIds: Count[]; terms: Count[]; ids: Count[] };
  /**
   * R3: sessions that used Favorites or My Shabbos Table, split by whether the
   * same session also had a Used Torah qualifying action. Feature-only sessions
   * are reported separately and never added to qualified-reader rates.
   * Only present when the caller passes the qualified session ids.
   */
  segments?: { featureSessions: number; qualifiedFeatureSessions: number; featureOnlySessions: number };
};

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
const ranked = (map: Map<string, Set<string>>): Count[] =>
  [...map.entries()]
    .map(([label, set]) => ({ label, sessions: set.size }))
    .sort((a, b) => b.sessions - a.sessions || a.label.localeCompare(b.label));

/**
 * Counts feature use from rows the report already accepted as readers.
 * Favorites are read from the existing `filter_change` rows (filter=favorites),
 * so history from before this report counts too and nothing is counted twice.
 * A print copy is counted once per preparation, however often it is reopened.
 */
export function summarizeFeatureAdoption(rows: readonly FeatureAdoptionRow[], qualifiedSessions?: ReadonlySet<string>): FeatureAdoption {
  const seen = new Set<string>();
  const favoriteSessions = new Set<string>();
  const tableSessions = new Set<string>();
  const exposed = new Set<string>(), added = new Set<string>(), opened = new Set<string>(), nonempty = new Set<string>(), pdfOptions = new Set<string>();
  const steps: Record<MyTablePdfAction, Set<string>> = {
    prepare: new Set(), ready: new Set(), failed: new Set(), open: new Set(), save: new Set(),
  };
  const tagSessions = {
    link_ref: new Map<string, Set<string>>(),
    link_click_id: new Map<string, Set<string>>(),
    link_utm_term: new Map<string, Set<string>>(),
    link_utm_id: new Map<string, Set<string>>(),
  };
  let saves = 0;
  let removes = 0;
  let viewOpens = 0;

  for (const row of rows) {
    const eventId = text(row.event_id);
    if (eventId) {
      if (seen.has(eventId)) continue;
      seen.add(eventId);
    }
    const meta = row.metadata ?? {};
    const session = text(row.session_id) ?? "";

    if (session) {
      if (row.event_name === "section_impression" && meta["section_id"] === "my_shabbos_table") exposed.add(session);
      if (row.event_name === "my_table_add") added.add(session);
      if (row.event_name === "pdf_options_click") pdfOptions.add(session);
      if (row.event_name === "my_table_open") {
        opened.add(session);
        if (typeof meta["count"] === "number" && meta["count"] > 0) nonempty.add(session);
      }
    }
    if (row.event_name === "filter_change" && meta["filter"] === "favorites") {
      const action = meta["action"];
      if (action === "save_series") saves += 1;
      else if (action === "remove_series") removes += 1;
      else if (meta["value"] === true) viewOpens += 1;
      else continue;
      if (session) favoriteSessions.add(session);
    } else if (row.event_name === MY_TABLE_PDF_EVENT) {
      const action = text(meta["action"]) as MyTablePdfAction | null;
      if (!action || !Object.prototype.hasOwnProperty.call(steps, action)) continue;
      // Rows without an attempt id still count, once each.
      steps[action].add(text(meta["attempt_id"]) ?? eventId ?? `${session}:${steps[action].size}`);
      if (session) tableSessions.add(session);
    }

    if (session && (row.event_name === "session_start" || row.event_name === "page_view")) {
      for (const key of Object.keys(tagSessions) as Array<keyof typeof tagSessions>) {
        const value = text(meta[key]);
        if (!value) continue;
        const set = tagSessions[key].get(value) ?? new Set<string>();
        set.add(session);
        tagSessions[key].set(value, set);
      }
    }
  }

  const featureSessions = new Set<string>([...favoriteSessions, ...tableSessions, ...added, ...opened]);
  const qualifiedFeature = qualifiedSessions ? [...featureSessions].filter((id) => qualifiedSessions.has(id)).length : 0;
  return {
    ...(qualifiedSessions
      ? { segments: { featureSessions: featureSessions.size, qualifiedFeatureSessions: qualifiedFeature, featureOnlySessions: featureSessions.size - qualifiedFeature } }
      : {}),
    installCalendar: summarizeInstallCalendar(rows),
    favorites: { saves, removes, viewOpens, sessions: favoriteSessions.size },
    tableUse: { exposedSessions: exposed.size, addSessions: added.size, openSessions: opened.size, nonemptyOpenSessions: nonempty.size, pdfOptionsSessions: pdfOptions.size },
    tablePdf: {
      attempts: steps.prepare.size,
      ready: steps.ready.size,
      failed: steps.failed.size,
      opened: steps.open.size,
      saved: steps.save.size,
      sessions: tableSessions.size,
    },
    linkTags: {
      refs: ranked(tagSessions.link_ref),
      clickIds: ranked(tagSessions.link_click_id),
      terms: ranked(tagSessions.link_utm_term),
      ids: ranked(tagSessions.link_utm_id),
    },
  };
}

export type ReaderAdoptionRow = FeatureAdoptionRow & {
  visitor_id?: string | null;
  occurred_at?: string | null;
};

const newYorkDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });

export type ReaderAdoption = {
  /** `…Users` are distinct browser IDs; the other figures are total actions. */
  favorites: {
    users: number; addUsers: number; removeUsers: number; viewUsers: number; engagedUsers: number;
    /** Readers who used the feature in two or more sessions / on two or more New York dates. */
    repeatSessionUsers: number; repeatDayUsers: number;
    adds: number; removes: number; viewOpens: number; engagements: number;
  };
  table: {
    users: number; addUsers: number; openUsers: number; prepareUsers: number; successUsers: number;
    repeatSessionUsers: number; repeatDayUsers: number;
    listCloses: number;
    failureReasons: Array<{ reason: string; attempts: number }>;
    /** Median time to build a ready PDF; null for history recorded before timing existed. */
    medianReadyMs: number | null;
    additions: number; listOpens: number;
    attempts: number; ready: number; failed: number; unfinished: number; opened: number; saved: number;
    /** Print-copy rows that repeat a step already counted for the same attempt. */
    repeatPdfEvents: number;
    pagesGenerated: number;
    collectionSizes: Array<{ size: number; attempts: number }>;
    /** ready ÷ (ready + failed); null when nothing finished. */
    successRate: number | null;
  };
};

/**
 * Who used My Favorites and My Shabbos Table, and how much. Print-copy steps
 * are counted once per attempt id, so two "open" taps on one PDF are one
 * opened PDF. Raw rows are never changed.
 */
export function summarizeReaderAdoption(rows: readonly ReaderAdoptionRow[]): ReaderAdoption {
  const seen = new Set<string>();
  const people = () => new Set<string>();
  const fav = { users: people(), add: people(), remove: people(), view: people(), engaged: people() };
  const table = { users: people(), add: people(), open: people(), prepare: people(), success: people() };
  const steps: Record<MyTablePdfAction, Set<string>> = {
    prepare: new Set(), ready: new Set(), failed: new Set(), open: new Set(), save: new Set(),
  };
  const sizeByAttempt = new Map<string, number>();
  const pagesByAttempt = new Map<string, number>();
  const engagements = new Set<string>();
  const reasonByAttempt = new Map<string, string>();
  const durationByAttempt = new Map<string, number>();
  type Use = Map<string, { sessions: Set<string>; days: Set<string> }>;
  const favUse: Use = new Map();
  const tableUse: Use = new Map();
  let listCloses = 0;
  let adds = 0, removes = 0, viewOpens = 0, additions = 0, listOpens = 0, pdfRows = 0, unkeyed = 0;

  for (const row of rows) {
    const eventId = text(row.event_id);
    if (eventId) {
      if (seen.has(eventId)) continue;
      seen.add(eventId);
    }
    const meta = row.metadata ?? {};
    const visitor = text(row.visitor_id);
    const mark = (set: Set<string>) => { if (visitor) set.add(visitor); };
    const used = (use: Use) => {
      if (!visitor) return;
      const entry = use.get(visitor) ?? { sessions: new Set<string>(), days: new Set<string>() };
      const session = text(row.session_id);
      if (session) entry.sessions.add(session);
      const at = Date.parse(row.occurred_at ?? "");
      if (!Number.isNaN(at)) entry.days.add(newYorkDay.format(at));
      use.set(visitor, entry);
    };

    if (row.event_name === "filter_change" && meta["filter"] === "favorites") {
      if (meta["action"] === "save_series") { adds += 1; mark(fav.add); }
      else if (meta["action"] === "remove_series") { removes += 1; mark(fav.remove); }
      else if (meta["value"] === true) { viewOpens += 1; mark(fav.view); }
      else continue;
      mark(fav.users); used(favUse);
    } else if (
      (row.event_name === "publication_click" || row.event_name === "download") &&
      (meta["favorite_series"] === true || meta["favorites_view"] === true)
    ) {
      engagements.add(text(meta["action_id"]) ?? eventId ?? `row:${engagements.size}`);
      mark(fav.engaged);
      mark(fav.users); used(favUse);
    } else if (row.event_name === "my_table_add") {
      additions += 1; mark(table.add); mark(table.users); used(tableUse);
    } else if (row.event_name === "my_table_open") {
      listOpens += 1; mark(table.open); mark(table.users); used(tableUse);
    } else if (row.event_name === "my_table_remove" || row.event_name === "my_table_reorder") {
      mark(table.users); used(tableUse);
    } else if (row.event_name === "my_table_close") {
      listCloses += 1; mark(table.users); used(tableUse);
    } else if (row.event_name === MY_TABLE_PDF_EVENT) {
      const action = text(meta["action"]) as MyTablePdfAction | null;
      if (!action || !Object.prototype.hasOwnProperty.call(steps, action)) continue;
      pdfRows += 1;
      const attempt = text(meta["attempt_id"]) ?? eventId ?? `unkeyed:${(unkeyed += 1)}`;
      steps[action].add(attempt);
      mark(table.users); used(tableUse);
      if (action === "failed") reasonByAttempt.set(attempt, text(meta["reason"]) ?? "unknown");
      if (action === "ready" && typeof meta["duration_ms"] === "number" && meta["duration_ms"] >= 0) {
        durationByAttempt.set(attempt, meta["duration_ms"]);
      }
      if (action === "prepare") mark(table.prepare);
      if (action === "ready") mark(table.success);
      if (typeof meta["count"] === "number" && meta["count"] > 0) sizeByAttempt.set(attempt, meta["count"]);
      if (action === "ready" && typeof meta["pages"] === "number" && meta["pages"] > 0) {
        pagesByAttempt.set(attempt, meta["pages"]);
      }
    }
  }

  const sizes = new Map<number, number>();
  for (const size of sizeByAttempt.values()) sizes.set(size, (sizes.get(size) ?? 0) + 1);
  const finished = steps.ready.size + steps.failed.size;
  const stepTotal = Object.values(steps).reduce((total, set) => total + set.size, 0);

  const repeats = (use: Use, key: "sessions" | "days") =>
    [...use.values()].filter((entry) => entry[key].size > 1).length;
  const reasons = new Map<string, number>();
  for (const reason of reasonByAttempt.values()) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  const durations = [...durationByAttempt.values()].sort((x, y) => x - y);
  const middle = Math.floor(durations.length / 2);
  const medianReadyMs = !durations.length ? null
    : durations.length % 2 ? durations[middle]! : Math.round((durations[middle - 1]! + durations[middle]!) / 2);

  return {
    favorites: {
      repeatSessionUsers: repeats(favUse, "sessions"), repeatDayUsers: repeats(favUse, "days"),
      users: fav.users.size, addUsers: fav.add.size, removeUsers: fav.remove.size,
      viewUsers: fav.view.size, engagedUsers: fav.engaged.size,
      adds, removes, viewOpens, engagements: engagements.size,
    },
    table: {
      repeatSessionUsers: repeats(tableUse, "sessions"), repeatDayUsers: repeats(tableUse, "days"),
      listCloses, medianReadyMs,
      failureReasons: [...reasons.entries()].sort().map(([reason, attempts]) => ({ reason, attempts })),
      users: table.users.size, addUsers: table.add.size, openUsers: table.open.size,
      prepareUsers: table.prepare.size, successUsers: table.success.size,
      additions, listOpens,
      attempts: steps.prepare.size, ready: steps.ready.size, failed: steps.failed.size,
      unfinished: [...steps.prepare].filter((id) => !steps.ready.has(id) && !steps.failed.has(id)).length,
      opened: steps.open.size, saved: steps.save.size,
      repeatPdfEvents: pdfRows - stepTotal,
      pagesGenerated: [...pagesByAttempt.values()].reduce((total, pages) => total + pages, 0),
      collectionSizes: [...sizes.entries()].sort((a, b) => a[0] - b[0]).map(([size, attempts]) => ({ size, attempts })),
      successRate: finished ? steps.ready.size / finished : null,
    },
  };
}

/** Observations, not proof of calendar save or manual PWA install. null means no telemetry. */
export type InstallCalendarSummary = {
  install: null | { ctaClicks: number; promptAccepted: number; promptDismissed: number; browserInstalled: number };
  calendar: null | { googleRequests: number; icsRequests: number };
};

export function summarizeInstallCalendar(rows: readonly FeatureAdoptionRow[]): InstallCalendarSummary {
  const seen = new Set<string>();
  const install = { ctaClicks: 0, promptAccepted: 0, promptDismissed: 0, browserInstalled: 0 };
  const calendar = { googleRequests: 0, icsRequests: 0 };
  let hasInstall = false, hasCalendar = false;
  for (const row of rows) {
    const id = text(row.event_id);
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    const meta = row.metadata ?? {};
    if (row.event_name === "app_install") {
      const normalized = canonicalInstallMetadata(meta);
      if (!normalized) continue;
      switch (normalized.action) {
        case "click": install.ctaClicks++; break;
        case "prompt_accepted": install.promptAccepted++; break;
        case "prompt_dismissed": install.promptDismissed++; break;
        case "browser_installed": install.browserInstalled++; break;
        default: break;
      }
      hasInstall = true;
    } else if (row.event_name === "calendar_reminder") {
      const normalized = canonicalCalendarMetadata(meta);
      // Pre-reconciliation R2 telemetry may have no placement; historical read-only
      // reporting accepts a provider request with an unambiguous valid method.
      const provider = normalized?.action === "request" ? normalized.provider :
        meta.action === "request" && meta.placement == null && meta.provider == null ? meta.method : null;
      if (provider === "google") calendar.googleRequests++;
      else if (provider === "ics") calendar.icsRequests++;
      else if (!normalized) continue;
      hasCalendar = true;
    }
  }
  return { install: hasInstall ? install : null, calendar: hasCalendar ? calendar : null };
}
