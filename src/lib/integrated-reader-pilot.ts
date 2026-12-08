import { pdfActionHrefs } from "./collection-status";

// Exact published editions verified in the catalogue on 2026-12-08.
// No title matching or blanket enablement for unreviewed documents.
export const READER_PILOT_IDS = [
  "72aadf1b-6637-49ce-988c-809448f5bb1d", // Q&A, Miketz 5787
  "f5037cf3-a24a-47f6-9cee-6c999f15c066", // Illustrated, Miketz 5787
  "0fd79bba-bdf3-42a7-ae97-ecc2a8befb8a", // Torah Wellsprings, Vayeishev 5787
] as const;

export function isReaderPilotEdition(id: string): boolean {
  return (READER_PILOT_IDS as readonly string[]).includes(id);
}

export function readerPilotEnabled(): boolean {
  return import.meta.env.VITE_TFTT_INTEGRATED_READER === "1";
}

export function readPdfHref(id: string, enabled = readerPilotEnabled()): string {
  return enabled && isReaderPilotEdition(id)
    ? `/view/${encodeURIComponent(id)}?reader=pilot`
    : pdfActionHrefs(id).open;
}

/** Explicit QA access for the three editions; the normal visitor route is off by default. */
export function shouldUseIntegratedReader(id: string, search: string, enabled = readerPilotEnabled()): boolean {
  const params = new URLSearchParams(search);
  return isReaderPilotEdition(id) && params.get("reader") !== "native" && (enabled || params.get("reader") === "pilot");
}

export function pilotActionId(search: string): string | null {
  const a = new URLSearchParams(search).get("a");
  return a && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(a) ? a : null;
}

/** Bound the raster memory while preserving the original PDF separately. */
export function readerCanvasScale(width: number, height: number, cssWidth: number, zoom: number, dpr: number) {
  if (![width, height, cssWidth, zoom, dpr].every(x => Number.isFinite(x) && x > 0)) throw new Error("Invalid page dimensions");
  const displayScale = Math.min(cssWidth, 1100) / width * Math.min(zoom, 3);
  const maxPixels = 6_000_000;
  const renderScale = Math.min(displayScale * Math.min(dpr, 2), Math.sqrt(maxPixels / (width * height)), 4096 / Math.max(width, height));
  return { displayScale, renderScale };
}

/** Only bounded, known reader metrics are stored; reject arbitrary metadata. */
export function sanitizeReaderEngagement(metadata: Record<string, unknown>): Record<string, unknown> | null {
  const action = metadata.action;
  if (metadata.viewer !== "integrated" || typeof action !== "string" ||
    !["page_visible", "foreground_time", "zoom", "native_fallback", "load_failed", "render_failed"].includes(action)) return null;
  const safe: Record<string, unknown> = { viewer: "integrated", action };
  for (const [key, limit] of [["page", 10000], ["page_count", 10000], ["active_seconds", 10], ["zoom_percent", 300]] as const) {
    const value = metadata[key];
    if (typeof value === "number" && Number.isInteger(value) && value > 0 && value <= limit) safe[key] = value;
  }
  if (action === "foreground_time" && (!safe.active_seconds || !safe.page)) return null;
  if (action === "page_visible" && (!safe.page || !safe.page_count || Number(safe.page) > Number(safe.page_count))) return null;
  if (action === "zoom" && (!safe.page || !safe.zoom_percent || Number(safe.zoom_percent) < 75)) return null;
  return safe;
}
