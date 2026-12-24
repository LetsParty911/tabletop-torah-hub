// Pure helper: how many kept visits reached a PDF, split by device.
//
// Phones mostly open PDFs straight from the Open PDF button, which the server
// answers with a redirect; desktops more often load the on-site viewer. Read
// alone, either measure makes one device look idle. Here every measure is a
// count of visits, so a visit that has both a redirect and a viewer load is
// one visit that reached a PDF, never two transfers.

export type DeviceReachRow = {
  event_name: string | null;
  session_id: string | null;
  metadata?: Record<string, unknown> | null;
};

export type DeviceReach = {
  device: string;
  /** Kept visits on this device. */
  sessions: number;
  /** Visits with at least one counted attempted open. */
  attemptedOpen: number;
  /** Visits the server sent on to a PDF file (redirect issued; not a confirmed read). */
  sentToPdf: number;
  /** Visits where the on-site PDF viewer loaded (automatic). */
  viewerLoaded: number;
  /** Visits with a redirect or a viewer load, each visit once. */
  reachedPdf: number;
};

const DEVICE_ORDER = ["mobile", "tablet", "desktop"];

function isRedirectIssued(row: DeviceReachRow): boolean {
  if (row.event_name === "download_served") return true;
  if (row.event_name !== "pdf_route_result") return false;
  return Number(row.metadata?.["http_status"]) === 302 || row.metadata?.["outcome"] === "redirect_issued";
}

export function summarizePdfReachByDevice(
  sessions: ReadonlyArray<{ id: string; device: string }>,
  keptRows: readonly DeviceReachRow[],
  attemptedOpenSessions: ReadonlySet<string>,
): DeviceReach[] {
  const sent = new Set<string>();
  const viewer = new Set<string>();
  for (const row of keptRows) {
    const sid = row.session_id?.trim();
    if (!sid) continue;
    if (isRedirectIssued(row)) sent.add(sid);
    else if (row.event_name === "pdf_open") viewer.add(sid);
  }
  const byDevice = new Map<string, DeviceReach>();
  for (const session of sessions) {
    const device = session.device?.trim().toLowerCase() || "unknown";
    const entry = byDevice.get(device) ?? { device, sessions: 0, attemptedOpen: 0, sentToPdf: 0, viewerLoaded: 0, reachedPdf: 0 };
    entry.sessions += 1;
    if (attemptedOpenSessions.has(session.id)) entry.attemptedOpen += 1;
    if (sent.has(session.id)) entry.sentToPdf += 1;
    if (viewer.has(session.id)) entry.viewerLoaded += 1;
    if (sent.has(session.id) || viewer.has(session.id)) entry.reachedPdf += 1;
    byDevice.set(device, entry);
  }
  const rank = (device: string) => {
    const index = DEVICE_ORDER.indexOf(device);
    return index === -1 ? DEVICE_ORDER.length : index;
  };
  return [...byDevice.values()].sort((a, b) => rank(a.device) - rank(b.device) || a.device.localeCompare(b.device));
}
