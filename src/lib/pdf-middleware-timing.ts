// Timing-only helper for successful PDF redirects. No identities, provider
// outcomes or request parameters are added to the response. Preserve all
// existing route timings and headers, including non-cacheable redirects.
export type PdfTimingMetric = "vpn_gate" | "geo_gate" | "maintenance_traffic" | "app_total";
export type PdfTiming = { metric: PdfTimingMetric; duration: number };

export function isPdfTimingRequest(request: Request): boolean {
  return request.method === "GET" &&
    /^\/view\/[0-9a-f-]{36}\/(?:download|pdf)$/.test(new URL(request.url).pathname.toLowerCase());
}

// Durations are intentionally rounded to 25 ms and bounded. Only attach to
// successful PDF redirects, never denials or authentication/error responses.
export function withPdfTimings(response: Response, timings: readonly PdfTiming[]): Response {
  if (response.status !== 302 || !response.headers.has("Location") || !timings.length) return response;
  const entries = timings.filter(t => Number.isFinite(t.duration) && t.duration >= 0)
    .map(t => t.metric + ";dur=" + Math.min(60000, Math.round(t.duration / 25) * 25));
  if (!entries.length) return response;
  const headers = new Headers(response.headers);
  headers.append("Server-Timing", entries.join(", "));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
