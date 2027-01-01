// P42 P1: one PDF action followed from the button to what the site can observe.
//
// Stages (never added together; each is a different fact):
//   engagement              a publication card or title was clicked (no PDF yet)
//   open_attempt            Open PDF pressed (browser record with an action ID)
//   routing_success         the server checked the file and sent the browser on (HTTP 302).
//                           NOT a read, NOT a finished transfer.
//   external_launch         an Open PDF press whose redirect was issued: the file went to the
//                           phone's or browser's own PDF viewer, outside the page. Whether it
//                           displayed is not observable.
//   verified_embedded_load  the on-page viewer frame finished loading the file without an error
//                           page (desktop/tablet only, automatic, no press needed)
//   download_request        Download PDF pressed (browser record with an action ID)
//   download_delivered      the server sent the file as a download for that action (redirect with
//                           save-as). The saved file itself is not observable.
//   failure                 a recorded 404/500 on the open or download route, or a preview frame
//                           that showed an error page
//   unknown                 a press with no server record for its action ID (in-app browser, offline,
//                           blocked, tab closed) or a server record with no press
//
// One action ID is shared by the browser record and the server record, so a press and its
// redirect are one action seen twice. Repeats of the same kind of action by the same reader on
// the same publication within RETRY_WINDOW_MS (retries, refreshes, extra tabs) collapse into one
// unique action. Raw rows are never changed; nothing is inferred that was not recorded.

export const RETRY_WINDOW_MS = 30 * 60 * 1000;

export type LifecycleRow = {
  event_name: string | null;
  event_id?: string | null;
  occurred_at: string;
  session_id: string | null;
  visitor_id: string | null;
  publication_id?: string | null;
  device_type?: string | null;
  user_agent?: string | null;
  referrer_host?: string | null;
  utm_medium?: string | null;
  source_group?: string | null;
  metadata?: Record<string, unknown> | null;
};

export const LIFECYCLE_STAGES = [
  "engagement",
  "open_attempt",
  "routing_success",
  "external_launch",
  "verified_embedded_load",
  "download_request",
  "download_delivered",
  "failure",
  "unknown",
] as const;
export type LifecycleStage = (typeof LIFECYCLE_STAGES)[number];

export const LIFECYCLE_LABELS: Record<LifecycleStage, string> = {
  engagement: "Publication clicked (no PDF yet)",
  open_attempt: "Open PDF pressed",
  routing_success: "Server sent the browser to the file (redirect, not a read)",
  external_launch: "Sent to the device's own PDF viewer (display not observable)",
  verified_embedded_load: "On-page viewer finished loading the file",
  download_request: "Download PDF pressed",
  download_delivered: "Server sent the file as a download (saving not observable)",
  failure: "Failed (route error or preview error page)",
  unknown: "No matching record (press without server record, or the reverse)",
};

export const DEVICE_BUCKETS = ["android", "iphone", "desktop", "whatsapp_in_app", "other_in_app", "email_arrival", "other"] as const;
export type DeviceBucket = (typeof DEVICE_BUCKETS)[number];

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The reader's setting for one row. In-app browsers and email arrivals come first. */
export function deviceBucket(row: Pick<LifecycleRow, "user_agent" | "device_type" | "referrer_host" | "utm_medium" | "source_group">): DeviceBucket {
  const ua = str(row.user_agent);
  if (/WhatsApp/i.test(ua)) return "whatsapp_in_app";
  if (/FBAN|FBAV|FB_IAB|Instagram|\bLine\/|GSA\/|Snapchat|musical_ly|Twitter/i.test(ua)) return "other_in_app";
  const ref = str(row.referrer_host).toLowerCase();
  if (str(row.utm_medium).toLowerCase() === "email" || /^(mail|outlook)\.|\.mail\.|^email\./.test(ref) || str(row.source_group).toLowerCase() === "email")
    return "email_arrival";
  if (/iPhone|iPad|iPod/i.test(ua)) return "iphone";
  if (/Android/i.test(ua)) return "android";
  const dev = str(row.device_type).toLowerCase();
  if (dev === "desktop" || dev === "tablet" || /Windows NT|Macintosh|X11|CrOS/i.test(ua)) return "desktop";
  return "other";
}

type Action = {
  id: string;
  kind: "open" | "download" | "embed" | "engage";
  at: number;
  visitor: string;
  publication: string;
  bucket: DeviceBucket;
  request: boolean;
  redirect: boolean;
  delivered: boolean;
  failed: boolean;
  loaded: boolean;
};

export type StageTotals = Record<LifecycleStage, number>;
export type LifecycleReport = {
  /** Every recorded action (after pairing by action ID). */
  raw: StageTotals;
  /** After collapsing retries, refreshes and extra tabs (same reader, publication and kind within 30 min). */
  unique: StageTotals;
  byDevice: Record<DeviceBucket, StageTotals>;
  /** Share of Open PDF presses whose redirect was issued (unique actions). */
  openRoutingRate: number | null;
  /** Share of Download PDF presses the server delivered (unique actions). */
  downloadDeliveryRate: number | null;
  /** Rows skipped because they carry no visitor ID. */
  skippedNoVisitor: number;
};

const zero = (): StageTotals => Object.fromEntries(LIFECYCLE_STAGES.map((s) => [s, 0])) as StageTotals;

function stagesOf(a: Action): LifecycleStage[] {
  const out: LifecycleStage[] = [];
  if (a.kind === "engage") return ["engagement"];
  if (a.kind === "embed") return a.failed ? ["failure"] : a.loaded ? ["verified_embedded_load"] : [];
  if (a.kind === "open") {
    if (a.request) out.push("open_attempt");
    if (a.redirect) out.push("routing_success");
    if (a.request && a.redirect) out.push("external_launch");
  } else {
    if (a.request) out.push("download_request");
    if (a.delivered) out.push("download_delivered");
  }
  if (a.failed) out.push("failure");
  else if (a.request !== (a.redirect || a.delivered)) out.push("unknown");
  return out;
}

export function buildPdfLifecycle(rows: LifecycleRow[]): LifecycleReport {
  const actions = new Map<string, Action>();
  let skippedNoVisitor = 0;
  let seq = 0;
  const get = (id: string, kind: Action["kind"], row: LifecycleRow, at: number): Action => {
    let a = actions.get(id);
    if (!a) {
      a = { id, kind, at, visitor: str(row.visitor_id), publication: str(row.publication_id), bucket: deviceBucket(row), request: false, redirect: false, delivered: false, failed: false, loaded: false };
      actions.set(id, a);
    }
    // the browser record knows the reader's setting better than the server record
    if (kind !== a.kind && a.kind === "open" && kind === "download") a.kind = "download";
    if (at < a.at) a.at = at;
    if (!a.publication) a.publication = str(row.publication_id);
    return a;
  };
  for (const row of rows) {
    if (!str(row.visitor_id)) { skippedNoVisitor += 1; continue; }
    const at = Date.parse(row.occurred_at);
    if (Number.isNaN(at)) continue;
    const m = row.metadata ?? {};
    const aid = str(m["action_id"]).toLowerCase();
    const name = str(row.event_name);
    const action = str(m["action"]);
    if (name === "publication_click") {
      if (action === "open_pdf" && aid) {
        const a = get(aid, "open", row, at);
        a.request = true;
        a.bucket = deviceBucket(row);
      } else if (action !== "open_pdf" && action !== "download_pdf") {
        get(`engage:${str(row.event_id) || ++seq}`, "engage", row, at);
      }
    } else if (name === "download" && aid) {
      const a = get(aid, "download", row, at);
      a.kind = "download";
      a.request = true;
      a.bucket = deviceBucket(row);
    } else if (name === "pdf_route_result" && aid) {
      const a = get(aid, "open", row, at);
      if (str(m["outcome"]) === "redirect_issued") a.redirect = true;
      else a.failed = true;
    } else if (name === "download_route_failed" && aid) {
      get(aid, "download", row, at).failed = true;
    } else if (name === "download_served" && aid) {
      const a = get(aid, "download", row, at);
      a.kind = "download";
      a.delivered = true;
    } else if (name === "pdf_open" && str(m["evidence"]) === "iframe_load") {
      const a = get(aid ? `embed:${aid}` : `embed:${str(row.event_id) || ++seq}`, "embed", row, at);
      a.loaded = true;
    } else if (name === "error" && str(m["kind"]) === "pdf_preview_failed") {
      get(`embed-fail:${str(row.event_id) || ++seq}`, "embed", row, at).failed = true;
    }
  }

  const raw = zero();
  const unique = zero();
  const byDevice = Object.fromEntries(DEVICE_BUCKETS.map((b) => [b, zero()])) as Record<DeviceBucket, StageTotals>;
  const lastSeen = new Map<string, number>();
  const sorted = [...actions.values()].sort((x, y) => x.at - y.at);
  for (const a of sorted) {
    const stages = stagesOf(a);
    for (const s of stages) raw[s] += 1;
    // collapse per stage, so a retry that finally worked still counts its success once
    for (const s of stages) {
      const key = `${a.visitor}|${a.publication}|${a.kind}|${s}`;
      const prev = lastSeen.get(key);
      if (prev !== undefined && a.at - prev <= RETRY_WINDOW_MS) { lastSeen.set(key, a.at); continue; }
      lastSeen.set(key, a.at);
      unique[s] += 1;
      byDevice[a.bucket][s] += 1;
    }
  }
  const rate = (n: number, d: number) => (d ? n / d : null);
  return {
    raw,
    unique,
    byDevice,
    openRoutingRate: rate(unique.external_launch, unique.open_attempt),
    downloadDeliveryRate: rate(Math.min(unique.download_delivered, unique.download_request), unique.download_request),
    skippedNoVisitor,
  };
}
