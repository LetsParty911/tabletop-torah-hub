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
  linkTags: { refs: Count[]; clickIds: Count[]; terms: Count[]; ids: Count[] };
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
export function summarizeFeatureAdoption(rows: readonly FeatureAdoptionRow[]): FeatureAdoption {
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

  return {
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
