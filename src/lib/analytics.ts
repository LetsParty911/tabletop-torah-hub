// Analytics helper. Pushes clean events to window.dataLayer for GTM
// (container GTM-WMVV6CJ7), which loads GA4 (Google tag G-18CZTJF2FS).
//
// P30: GTM has no GA4 event tags for the site's own events, so those events
// are also queued for GA4 with a gtag() "event" command on the same
// dataLayer (see GA4_DIRECT_EVENTS). Only the Google tag that GTM loads reads
// that queue, so GA4 receives them exactly where GTM runs today: never on
// admin routes, never on internal devices. No gtag.js is loaded here.
//
// Admin routes are excluded: GTM is not loaded there, and this helper also
// short-circuits on all admin UI routes as a defense in depth measure so
// events never fire from admin UIs.

type EventParams = Record<string, unknown>;

/** GA4 property configured by GTM's Google tag (GTM-WMVV6CJ7, tag 3). */
export const GA4_MEASUREMENT_ID = "G-18CZTJF2FS";

/**
 * Events the site sends straight to GA4 (P30, owner choice "Fix in code").
 *
 * Double-count guard: every dataLayer push for these events carries
 * `ga4_direct: true`. If a GA4 event tag is ever added in GTM for one of
 * them, its trigger must exclude `ga4_direct equals true`, or the name must be
 * removed from this list; otherwise GA4 would count that event twice.
 */
export const GA4_DIRECT_EVENTS: ReadonlySet<string> = new Set([
  "pdf_view",
  "pdf_engagement",
  "share_whatsapp",
  "copy_link",
  "newsletter_signup_submit",
  "contact_submit",
  "whats_new_popup_shown",
  "whats_new_popup_dismissed",
  "whats_new_popup_link_click",
]);

/** GA4 accepts flat string/number/boolean parameters only. */
function ga4Params(params: EventParams): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === "event" || key === "send_to") continue;
    if (typeof value === "string") out[key] = value.slice(0, 100);
    else if ((typeof value === "number" && Number.isFinite(value)) || typeof value === "boolean") {
      out[key] = value;
    }
  }
  return out;
}

/** Queue one gtag() "event" command; the Google tag loaded by GTM sends it. */
function queueGa4Event(dataLayer: unknown[], name: string, params: EventParams): void {
  // gtag.js only accepts real Arguments objects from the queue.
  function gtag(..._args: unknown[]): void {
    // eslint-disable-next-line prefer-rest-params
    dataLayer.push(arguments);
  }
  gtag("event", name, { ...ga4Params(params), send_to: GA4_MEASUREMENT_ID });
}

function isAdminPath(): boolean {
  if (typeof window === "undefined") return true;
  const p = window.location?.pathname ?? "";
  return p === "/admin" || p.startsWith("/admin/") || p === "/admin-analytics";
}

export function trackEvent(name: string, params: EventParams = {}): void {
  try {
    if (typeof window === "undefined") return;
    if (isAdminPath()) return;
    const w = window as unknown as { dataLayer?: unknown[] };

    const hadDataLayer = Array.isArray(w.dataLayer);
    if (!hadDataLayer) {
      console.info(
        `[tftt analytics] window.dataLayer not yet initialized by GTM; creating fallback array before event "${name}"`,
      );
      w.dataLayer = [];
    } else {
      console.info(
        `[tftt analytics] window.dataLayer available (length ${w.dataLayer!.length}); pushing event "${name}"`,
      );
    }

    const dataLayer = w.dataLayer!;
    const direct = GA4_DIRECT_EVENTS.has(name);
    dataLayer.push({
      event: name,
      page_path: window.location?.pathname ?? "",
      page_location: window.location?.href ?? "",
      ...params,
      ...(direct ? { ga4_direct: true } : {}),
    });
    if (direct) queueGa4Event(dataLayer, name, params);
  } catch {
    // swallow — analytics must never break the UI
  }
}

const SESSION_SENT_PREFIX = "tftt:analytics-sent:";

/**
 * Fire a dataLayer event at most once per browser session. Use this for
 * popup lifecycle events (show / dismiss / signup) so GTM/GA4 does not count
 * the same user action multiple times on repeated interactions.
 *
 * @param name       dataLayer event name
 * @param params     event parameters
 * @param dedupeKey  optional sessionStorage key; defaults to a key based on
 *                   the event name. Pass a custom key when the same event
 *                   name is used in multiple contexts (e.g. newsletter_signup
 *                   from the homepage vs. the download popup).
 */
export function trackEventOnce(
  name: string,
  params: EventParams = {},
  dedupeKey?: string,
): void {
  if (typeof window === "undefined") return;
  const key = dedupeKey ?? `${SESSION_SENT_PREFIX}${name}`;
  try {
    if (sessionStorage.getItem(key) === "1") {
      console.info(
        `[tftt analytics] event "${name}" already sent this session (key: ${key}); skipping`,
      );
      return;
    }
    sessionStorage.setItem(key, "1");
  } catch {
    // ignore storage failures (e.g. private browsing) and fall through to track
  }
  trackEvent(name, params);
}

export function currentPathname(): string {
  if (typeof window === "undefined") return "";
  return window.location?.pathname ?? "";
}

// Convenience builder for PDF-related events. All fields are optional; only
// non-null values are forwarded so reports stay clean.
export function pdfEventParams(input: {
  fileId?: string | null;
  fileTitle?: string | null;
  parsha?: string | null;
  jewishYear?: number | string | null;
  sourceName?: string | null;
}): EventParams {
  const out: EventParams = {};
  if (input.fileId) out.file_id = input.fileId;
  if (input.fileTitle) out.file_title = input.fileTitle;
  if (input.parsha) out.parsha = input.parsha;
  if (input.jewishYear != null && input.jewishYear !== "") {
    out.jewish_year = input.jewishYear;
  }
  if (input.sourceName) out.source_name = input.sourceName;
  return out;
}

const PDF_LINK_PATH = /^\/view\/([0-9a-f-]{20,})(?:\/[^?#]*)?$/i;

/**
 * P30: pdf_engagement, a click on any link to a PDF (/view/<id>, /view/<id>/pdf).
 * Replaces GTM tag "pdf_engagement", whose measurement ID has a typo
 * (G-18CZJF2FS) so it never reached GA4. Returns a cleanup function.
 */
export function installPdfEngagementTracking(): () => void {
  if (typeof document === "undefined") return () => {};
  const onClick = (event: MouseEvent) => {
    try {
      const target = event.target as Element | null;
      const link = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const match = PDF_LINK_PATH.exec(url.pathname);
      if (!match) return;
      trackEvent("pdf_engagement", {
        file_id: match[1],
        file_name: url.pathname,
        link_url: url.href,
        link_text: (link.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 100),
      });
    } catch {
      // analytics must never break navigation
    }
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}
