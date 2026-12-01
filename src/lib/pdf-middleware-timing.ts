// Timing-only helper for successful PDF redirects. No identities, provider
// outcomes or request parameters are added to the response. Preserve all
// existing route timings and headers, including non-cacheable redirects.
export type PdfTimingMetric = "vpn_gate" | "geo_gate" | "maintenance_traffic" | "app_total" | "pdf_lookup" | "maintenance";
export type PdfTiming = { metric: PdfTimingMetric; duration: number };

export function isPdfTimingRequest(request: Request): boolean {
  return request.method === "GET" &&
    /^\/view\/[0-9a-f-]{36}\/(?:download|pdf)$/.test(new URL(request.url).pathname.toLowerCase());
}

// All stages record into one request-scoped collection. This avoids relying
// on nested middleware Response replacements surviving framework merging.
// WeakMap keys are Request objects, never IPs, URLs, cookies or identities.
const requestTimings = new WeakMap<Request, PdfTiming[]>();

export function beginPdfTiming(request: Request): PdfTiming[] | undefined {
  if (!isPdfTimingRequest(request)) return;
  const timings: PdfTiming[] = [];
  requestTimings.set(request, timings);
  return timings;
}

export function recordPdfTiming(request: Request, metric: PdfTimingMetric, duration: number): void {
  requestTimings.get(request)?.push({ metric, duration });
}

export function endPdfTiming(request: Request): void {
  requestTimings.delete(request);
}

// Durations are intentionally rounded to 25 ms and bounded. Only attach to
// successful PDF redirects, never denials or authentication/error responses.
export function withPdfTimings(response: Response, timings: readonly PdfTiming[]): Response {
  if (response.status !== 302 || !response.headers.has("Location") || !timings.length) return response;
  const existing = new Set((response.headers.get("Server-Timing") || "")
    .split(",").map(entry => entry.trim().split(";")[0]));
  const entries = timings.filter(t => {
    if (existing.has(t.metric) || !Number.isFinite(t.duration) || t.duration < 0) return false;
    existing.add(t.metric);
    return true;
  }).map(t => t.metric + ";dur=" + Math.min(60000, Math.round(t.duration / 25) * 25));
  if (!entries.length) return response;
  const headers = new Headers(response.headers);
  headers.append("Server-Timing", entries.join(", "));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
