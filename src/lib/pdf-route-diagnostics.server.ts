import { isTestBrowser, isTestHost, isTestSiteRequest } from "@/lib/test-traffic";
import type { StorageProbe, StorageProbeReason, StorageProbeState } from "@/lib/pdf-object-check.server";

/**
 * Diagnostic only: records that the application issued a valid redirect (302)
 * or returned a status error for /view/$id/pdf. It NEVER proves the CDN
 * delivered bytes or that the PDF was read.
 *
 * Correlation parameters (a=action UUID, s=session, v=visitor) are accepted
 * only when v matches the first-party tftt_vid cookie; forged or incomplete
 * identifiers are discarded. No IP, raw user agent, or query string is stored.
 *
 * Publication title, series, parsha and year come only from the catalogue row
 * the route just validated, never from query parameters.
 *
 * Requests WITHOUT validated correlation (a pasted or shared link, a new tab)
 * never enter visitor analytics. They add one to a daily count per publication
 * in a separate store that holds no visitor, session, IP, user agent, referrer
 * or location. A counted redirect is not a finished download or a reading.
 *
 * Root cause of the earlier zero-row result: this module used
 * `@vercel/functions` waitUntil, which is a silent no-op outside Vercel. On the
 * Cloudflare Worker runtime the floating write was cancelled once the 302 was
 * returned. We now hand the write to the real Worker waitUntil, and only if no
 * such hook exists do we wait a short, bounded time. Analytics failure never
 * changes or blocks the PDF response.
 */

const SAFE = /^[a-zA-Z0-9_-]{6,80}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const FALLBACK_WAIT_MS = 250;

export type PdfRouteStatus = 302 | 404 | 500;

/** Catalogue fields of the pdfs row the route read. Never client supplied. */
export type PdfCatalogIdentity = {
  title?: string | null;
  publication?: string | null;
  parsha_key?: string | null;
  jewish_year?: number | string | null;
};

const CATALOG_COLUMNS = ["publication_title", "publication_series", "parsha", "jewish_year"] as const;

function clean(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 300) : null;
}

/** Row fields taken from the validated catalogue row; empty when none was read. */
export function catalogFields(catalog: PdfCatalogIdentity | null | undefined): {
  publication_title?: string | null; publication_series?: string | null; parsha?: string | null; jewish_year?: number | null;
} {
  if (!catalog) return {};
  const year = Number(catalog.jewish_year);
  return {
    publication_title: clean(catalog.title),
    publication_series: clean(catalog.publication),
    parsha: clean(catalog.parsha_key),
    jewish_year: Number.isFinite(year) && year > 0 ? Math.trunc(year) : null,
  };
}

export interface PdfOutcomeRow {
  event_id: string;
  event_name: "pdf_route_result" | "download_route_failed";
  occurred_at: string;
  visitor_id: string;
  session_id: string;
  is_new_visitor: null;
  is_internal: boolean;
  path: string;
  publication_id: string;
  publication_title?: string | null;
  publication_series?: string | null;
  parsha?: string | null;
  jewish_year?: number | null;
  metadata: {
    action_id: string; http_status: PdfRouteStatus; outcome: "redirect_issued" | "route_failed";
    /** Present only when the stored file was checked. */
    storage_state?: StorageProbeState; storage_reason?: StorageProbeReason;
  };
}

/** Metadata keys for a storage check; nothing when the route never ran one. */
export function storageFields(storage: StorageProbe | null | undefined): { storage_state?: StorageProbeState; storage_reason?: StorageProbeReason } {
  return storage ? { storage_state: storage.state, storage_reason: storage.reason } : {};
}

export interface PdfOutcomeDeps {
  isAutomated: (ua: string) => boolean;
  isInternal: (request: Request) => Promise<boolean>;
  write: (row: PdfOutcomeRow) => Promise<void>;
  now: () => Date;
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) {
      try { return decodeURIComponent(rest.join("=")); } catch { return null; }
    }
  }
  return null;
}

/** Pure validation: returns correlation IDs only when trustworthy. */
export function readCorrelation(request: Request): { action: string; sid: string; vid: string } | null {
  let url: URL;
  try { url = new URL(request.url); } catch { return null; }
  const action = url.searchParams.get("a") ?? "";
  const sid = url.searchParams.get("s") ?? "";
  const vid = url.searchParams.get("v") ?? "";
  if (!UUID.test(action) || !SAFE.test(sid) || !SAFE.test(vid)) return null;
  const cookieVid = readCookie(request, "tftt_vid");
  if (!cookieVid || cookieVid !== vid) return null;
  return { action: action.toLowerCase(), sid, vid };
}

export function buildOutcomeRow(
  c: { action: string; sid: string; vid: string },
  publicationId: string,
  status: PdfRouteStatus,
  internal: boolean,
  now: Date,
  route: "pdf" | "download" = "pdf",
  catalog?: PdfCatalogIdentity | null,
  storage?: StorageProbe | null,
): PdfOutcomeRow {
  return {
    ...catalogFields(catalog),
    event_id: (route === "download" ? "download-failed-" : "pdf-outcome-") + c.action,
    event_name: route === "download" ? "download_route_failed" : "pdf_route_result",
    occurred_at: now.toISOString(),
    visitor_id: c.vid,
    session_id: c.sid,
    is_new_visitor: null,
    is_internal: internal,
    path: "/view/" + publicationId + "/" + route,
    publication_id: publicationId,
    metadata: {
      action_id: c.action,
      http_status: status,
      outcome: status === 302 ? "redirect_issued" : "route_failed",
      ...storageFields(storage),
    },
  };
}

/** The write itself. Never throws. Returns whether a row was written. */
export async function writePdfOutcome(
  request: Request,
  publicationId: string,
  status: PdfRouteStatus,
  deps: PdfOutcomeDeps,
  route: "pdf" | "download" = "pdf",
  catalog?: PdfCatalogIdentity | null,
  storage?: StorageProbe | null,
): Promise<boolean> {
  try {
    const c = readCorrelation(request);
    if (!c || isTestSiteRequest(request)) return false;
    if (deps.isAutomated(request.headers.get("user-agent") ?? "")) return false;
    const internal = await deps.isInternal(request).catch(() => false);
    if (internal) return false;
    if (route === "download" && status === 302) return false; // Success uses download_served.
    await deps.write(buildOutcomeRow(c, publicationId, status, false, deps.now(), route, catalog, storage));
    return true;
  } catch (e) {
    console.error("[pdf-route-diagnostics] write failed", e instanceof Error ? e.message : "unknown");
    return false;
  }
}

// ---------------------------------------------------------------------------
// Direct (uncorrelated) requests: counts only, never visitor analytics.
// ---------------------------------------------------------------------------

export const UNKNOWN_PUBLICATION_ID = "00000000-0000-0000-0000-000000000000";
export type DirectRequestClass = "direct" | "unverified_link";
export type DirectRouteOutcome = "redirect_issued" | "not_found" | "route_failed";

export interface DirectRouteCount {
  day: string; // New York calendar day
  publication_id: string;
  route: "pdf" | "download";
  outcome: DirectRouteOutcome;
  request_class: DirectRequestClass;
}

export interface DirectRouteDeps {
  isAutomated: (ua: string) => boolean;
  isInternal: (request: Request) => Promise<boolean>;
  increment: (count: DirectRouteCount) => Promise<void>;
  now: () => Date;
}

function newYorkDay(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * Pure and synchronous. Null means "do not count": a browser prefetch or
 * prerender, a background fetch made by a page (My Shabbos Table assembly,
 * thumbnails), an admin link, or a preview/builder host. "unverified_link"
 * means tracking parameters were present but did not pass validation.
 */
export function directRequestClass(request: Request): DirectRequestClass | null {
  if (request.method !== "GET") return null;
  let url: URL;
  try { url = new URL(request.url); } catch { return null; }
  if (url.searchParams.get("admin") === "1") return null;
  const host = url.hostname.toLowerCase();
  if (isTestHost(host)) return null;
  const h = request.headers;
  if (isTestBrowser(h.get("user-agent"))) return null;
  const purpose = `${h.get("sec-purpose") ?? ""} ${h.get("purpose") ?? ""} ${h.get("x-purpose") ?? ""} ${h.get("x-moz") ?? ""}`.toLowerCase();
  if (/prefetch|prerender|preview/.test(purpose)) return null;
  const dest = h.get("sec-fetch-dest");
  if (dest && dest !== "document") return null;
  const mode = h.get("sec-fetch-mode");
  if (mode && mode !== "navigate") return null;
  if (/(^|\/\/|\.)lovable\.(dev|app)\b|lovableproject\.com/.test((h.get("referer") ?? "").toLowerCase())) return null;
  return ["a", "s", "v"].some((key) => url.searchParams.has(key)) ? "unverified_link" : "direct";
}

export function buildDirectRouteCount(
  requestClass: DirectRequestClass,
  publicationId: string,
  known: boolean,
  route: "pdf" | "download",
  status: PdfRouteStatus,
  now: Date,
): DirectRouteCount {
  return {
    day: newYorkDay(now),
    // An id that matched no catalogue row is caller-chosen: never store it.
    publication_id: known && UUID.test(publicationId) ? publicationId.toLowerCase() : UNKNOWN_PUBLICATION_ID,
    route,
    outcome: status === 302 ? "redirect_issued" : status === 404 ? "not_found" : "route_failed",
    request_class: requestClass,
  };
}

/** Adds one to the daily count. Never throws. Returns whether it counted. */
export async function writeDirectRoute(
  request: Request,
  publicationId: string,
  known: boolean,
  status: PdfRouteStatus,
  deps: DirectRouteDeps,
  route: "pdf" | "download" = "pdf",
): Promise<boolean> {
  try {
    // A validated action is already one row in visitor analytics: never count it twice.
    if (readCorrelation(request)) return false;
    const requestClass = directRequestClass(request);
    if (!requestClass) return false;
    if (deps.isAutomated(request.headers.get("user-agent") ?? "")) return false;
    if (await deps.isInternal(request).catch(() => false)) return false;
    await deps.increment(buildDirectRouteCount(requestClass, publicationId, known, route, status, deps.now()));
    return true;
  } catch (e) {
    console.error("[pdf-route-diagnostics] direct count failed", e instanceof Error ? e.message : "unknown");
    return false;
  }
}

/** Retries once without the catalogue columns if the store rejects them. */
export async function upsertOutcomeRow(
  row: PdfOutcomeRow,
  upsert: (row: Record<string, unknown>) => Promise<{ error: { message: string } | null }>,
): Promise<void> {
  const first = await upsert(row as unknown as Record<string, unknown>);
  if (!first.error) return;
  const legacy: Record<string, unknown> = { ...row };
  let dropped = false;
  for (const column of CATALOG_COLUMNS) if (column in legacy) { delete legacy[column]; dropped = true; }
  if (!dropped) throw new Error(first.error.message);
  const second = await upsert(legacy);
  if (second.error) throw new Error(second.error.message);
}

type WaitUntilFn = (p: Promise<unknown>) => void;

/** Locate a real background hook: request-attached Worker ctx, then cloudflare:workers. */
export async function resolveWaitUntil(request: Request): Promise<WaitUntilFn | null> {
  const ctx = (request as unknown as { runtime?: { cloudflare?: { context?: { waitUntil?: WaitUntilFn } } } })
    .runtime?.cloudflare?.context;
  if (typeof ctx?.waitUntil === "function") return (p) => ctx.waitUntil!(p);

  // On Vercel, use the platform's real request-lifetime hook so analytics
  // never holds up the PDF redirect for the 250 ms fallback budget.
  // Do not call this package outside Vercel: it was a no-op on the old Worker.
  if (typeof process !== "undefined" && process.env["VERCEL"] === "1") {
    try {
      const { waitUntil } = await import("@vercel/functions");
      if (typeof waitUntil === "function") return (p) => waitUntil(p);
    } catch {
      // Keep the bounded fallback on unsupported runtimes.
    }
  }
  try {
    const mod = "cloudflare:workers";
    const cf = (await import(/* @vite-ignore */ mod)) as { waitUntil?: WaitUntilFn };
    if (typeof cf.waitUntil === "function") return (p) => cf.waitUntil!(p);
  } catch { /* not running on workerd */ }
  return null;
}

/** Schedule work so it survives the response; otherwise wait at most `maxWaitMs`. */
export async function runInBackground(
  task: Promise<unknown>,
  waitUntil: WaitUntilFn | null,
  maxWaitMs = FALLBACK_WAIT_MS,
): Promise<"scheduled" | "bounded"> {
  const safe = task.catch(() => undefined);
  if (waitUntil) {
    try { waitUntil(safe); return "scheduled"; } catch { /* fall through */ }
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([safe, new Promise((r) => { timer = setTimeout(r, maxWaitMs); })]);
  if (timer) clearTimeout(timer);
  return "bounded";
}

async function defaultDeps(): Promise<PdfOutcomeDeps> {
  const [{ isAutomatedAgent }, { isInternalRequest }, { getSupabaseAdmin }] = await Promise.all([
    import("@/lib/request-telemetry.server"),
    import("@/lib/internal-marker.server"),
    import("@/integrations/supabase/ext.server"),
  ]);
  return {
    isAutomated: isAutomatedAgent,
    isInternal: isInternalRequest,
    now: () => new Date(),
    write: (row) => upsertOutcomeRow(row, async (candidate) => getSupabaseAdmin()
      .from("analytics_events")
      .upsert(candidate, { onConflict: "event_id", ignoreDuplicates: true })),
  };
}

async function defaultDirectDeps(): Promise<DirectRouteDeps> {
  const [{ isAutomatedAgent }, { isInternalRequest }, { supabaseAdmin }] = await Promise.all([
    import("@/lib/request-telemetry.server"),
    import("@/lib/internal-marker.server"),
    import("@/integrations/supabase/client.server"),
  ]);
  return {
    isAutomated: isAutomatedAgent,
    isInternal: isInternalRequest,
    now: () => new Date(),
    increment: async (count) => {
      const { error } = await supabaseAdmin.rpc("record_pdf_direct_route", {
        p_day: count.day, p_publication_id: count.publication_id, p_route: count.route,
        p_outcome: count.outcome, p_request_class: count.request_class,
      });
      if (error) throw new Error(error.message);
    },
  };
}

export interface PdfRouteExtra {
  /** The pdfs row the route read, if any. */
  catalog?: PdfCatalogIdentity | null;
  /** What the storage check found, when the route ran one. */
  storage?: StorageProbe | null;
  /** Test seam for the direct-request counter. */
  directDeps?: DirectRouteDeps;
}

/**
 * Called by the PDF route before returning. A validated action writes one
 * visitor-analytics row; any other countable request adds one to the daily
 * direct count; everything else returns at once. Never throws.
 */
export async function recordPdfRouteOutcome(
  request: Request,
  publicationId: string,
  status: PdfRouteStatus,
  depsOverride?: PdfOutcomeDeps,
  waitUntilOverride?: WaitUntilFn | null,
  route: "pdf" | "download" = "pdf",
  extra: PdfRouteExtra = {},
): Promise<void> {
  try {
    const correlated = Boolean(readCorrelation(request));
    if (!correlated && !directRequestClass(request)) return;
    const task = correlated
      ? (async () => writePdfOutcome(request, publicationId, status, depsOverride ?? (await defaultDeps()), route, extra.catalog, extra.storage))()
      : (async () => writeDirectRoute(request, publicationId, Boolean(extra.catalog), status, extra.directDeps ?? (await defaultDirectDeps()), route))();
    const wu = waitUntilOverride !== undefined ? waitUntilOverride : await resolveWaitUntil(request);
    await runInBackground(task, wu);
  } catch { /* never interfere with file delivery */ }
}

/** Only failures on the individual Download PDF route use this diagnostic. */
export function recordDownloadRouteFailure(request: Request, publicationId: string, status: 404 | 500, catalog?: PdfCatalogIdentity | null, storage?: StorageProbe | null): Promise<void> {
  return recordPdfRouteOutcome(request, publicationId, status, undefined, undefined, "download", { catalog: catalog ?? null, storage: storage ?? null });
}

/** A validated download redirect reached without correlation: count it, nothing more. */
export function recordDirectDownloadRedirect(request: Request, publicationId: string, catalog: PdfCatalogIdentity): Promise<void> {
  if (readCorrelation(request)) return Promise.resolve(); // download_served owns correlated actions
  return recordPdfRouteOutcome(request, publicationId, 302, undefined, undefined, "download", { catalog });
}
