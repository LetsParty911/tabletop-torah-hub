// Delivery of first-party analytics events to /api/events.
//
// A beacon gives no answer, so a refused or failed batch used to be lost
// without trace. Events are now sent with a keepalive fetch, which does answer.
// An event that was not confirmed is retried a few times and, if it matters for
// reporting, kept on this device and sent again later.
//
// Sending an event twice is safe: event_id is unique in the database, so the
// server stores it once.

export type WirePayload = Record<string, unknown>;

export const ENDPOINT = "/api/events";
export const OUTBOX_KEY = "tftt:fp-outbox";

const MAX_OUTBOX = 40;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_TRIES = 10; // refused sends per event, across page loads
const BATCH = 20;
const RETRY_DELAYS_MS = [2_000, 8_000, 30_000];
const MAX_RETRY_AFTER_MS = 60_000;
const RESUME_AFTER_LOAD_MS = 3_000; // never compete with the page's own loading

// Frequent, low-value signals: sent once, never retried or stored.
const PASSIVE: ReadonlySet<unknown> = new Set([
  "heartbeat",
  "section_impression",
  "publication_impression",
  "cta_impression",
  "scroll_depth",
  "recommendation_view",
  "pdf_preview_focus",
]);
// Retried while the page is open, but never written to the device: these can
// carry text the reader typed.
const NOT_STORED: ReadonlySet<unknown> = new Set([
  "search",
  "contact_submit",
  "contact_failure",
  "error",
]);

type Pending = { event: WirePayload; tries: number; at: number };

const idOf = (event: WirePayload): string => String(event["event_id"] ?? "");
const inFlight = new Set<string>();
// Events with a retry scheduled, by the retry that owns them.
const waiting = new Map<string, number>();
let turns = 0;
let started = false;

function readOutbox(): Pending[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? "[]") as Pending[];
    if (!Array.isArray(parsed)) return [];
    const oldest = Date.now() - MAX_AGE_MS;
    return parsed.filter((p) => p?.event && idOf(p.event) && p.at > oldest && p.tries < MAX_TRIES);
  } catch {
    return [];
  }
}

function writeOutbox(list: Pending[]): void {
  try {
    if (list.length) localStorage.setItem(OUTBOX_KEY, JSON.stringify(list.slice(-MAX_OUTBOX)));
    else localStorage.removeItem(OUTBOX_KEY);
  } catch {
    /* storage blocked or full: delivery still works, without the safety net */
  }
}

function remember(events: WirePayload[]): void {
  const keep = events.filter(
    (e) => !PASSIVE.has(e["event_name"]) && !NOT_STORED.has(e["event_name"]),
  );
  if (!keep.length) return;
  const list = readOutbox();
  const known = new Set(list.map((p) => idOf(p.event)));
  for (const event of keep) {
    if (!known.has(idOf(event))) list.push({ event, tries: 0, at: Date.now() });
  }
  writeOutbox(list);
}

function forget(events: WirePayload[]): void {
  const done = new Set(events.map(idOf));
  writeOutbox(readOutbox().filter((p) => !done.has(idOf(p.event))));
}

function countTry(events: WirePayload[]): void {
  const sent = new Set(events.map(idOf));
  writeOutbox(
    readOutbox().map((p) => (sent.has(idOf(p.event)) ? { ...p, tries: p.tries + 1 } : p)),
  );
}

/** Worth sending again: the server could not take it now, but may later. */
export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function retryAfterMs(response: Response): number {
  const seconds = Number(response.headers?.get?.("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, MAX_RETRY_AFTER_MS) : 0;
}

function canConfirm(): boolean {
  return (
    typeof fetch === "function" && typeof Request === "function" && "keepalive" in Request.prototype
  );
}

function beacon(body: string): boolean {
  try {
    if (typeof navigator === "undefined" || typeof navigator.sendBeacon !== "function")
      return false;
    return navigator.sendBeacon(ENDPOINT, new Blob([body], { type: "application/json" }));
  } catch {
    return false;
  }
}

function retryLater(events: WirePayload[], attempt: number, atLeastMs = 0): void {
  const again = events.filter((e) => !PASSIVE.has(e["event_name"]));
  const delay = RETRY_DELAYS_MS[attempt];
  if (!again.length || delay === undefined) return;
  const turn = ++turns;
  again.forEach((e) => waiting.set(idOf(e), turn));
  setTimeout(
    () => {
      // Skip anything another path has sent in the meantime.
      const due = again.filter((e) => waiting.get(idOf(e)) === turn);
      due.forEach((e) => waiting.delete(idOf(e)));
      if (due.length) transmit(due, attempt + 1);
    },
    Math.max(delay, atLeastMs),
  );
}

function transmit(events: WirePayload[], attempt: number): void {
  const body = JSON.stringify({ events });
  // Without keepalive a fetch dies with the page, so the beacon is the better
  // bet. It cannot be confirmed: stored events are sent once more next time.
  if (!canConfirm() && beacon(body)) return;
  events.forEach((e) => inFlight.add(idOf(e)));
  const settle = () => events.forEach((e) => inFlight.delete(idOf(e)));
  try {
    void fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).then(
      (response) => {
        settle();
        if (response.ok) forget(events);
        else if (isRetryableStatus(response.status)) {
          countTry(events);
          retryLater(events, attempt, retryAfterMs(response));
        } else forget(events); // refused for good; sending it again cannot help
      },
      () => {
        settle();
        // Having no signal is not the event's fault: it keeps its tries.
        if (typeof navigator === "undefined" || navigator.onLine !== false) countTry(events);
        retryLater(events, attempt);
      },
    );
  } catch {
    settle();
    beacon(body);
  }
}

/** Send everything still unconfirmed, for example after the signal returns. */
export function resumeDelivery(): void {
  try {
    const due = readOutbox()
      .map((p) => p.event)
      .filter((e) => !inFlight.has(idOf(e)));
    due.forEach((e) => waiting.delete(idOf(e)));
    for (let i = 0; i < due.length; i += BATCH) transmit(due.slice(i, i + BATCH), 0);
  } catch {
    /* analytics must never break the page */
  }
}

/** Once per page load: pick up what an earlier page could not deliver. */
export function startDelivery(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  // Only what was already waiting; this page's own events are being sent.
  const leftOver = new Set(readOutbox().map((p) => idOf(p.event)));
  if (leftOver.size) {
    setTimeout(() => {
      const due = readOutbox()
        .map((p) => p.event)
        .filter((e) => leftOver.has(idOf(e)) && !inFlight.has(idOf(e)) && !waiting.has(idOf(e)));
      if (due.length) transmit(due.slice(0, BATCH), 0);
    }, RESUME_AFTER_LOAD_MS);
  }
  window.addEventListener("online", resumeDelivery);
}

export function deliverEvents(events: WirePayload[]): void {
  if (!events.length) return;
  try {
    startDelivery();
    remember(events);
    transmit(events, 0);
  } catch {
    /* analytics must never break the page */
  }
}
