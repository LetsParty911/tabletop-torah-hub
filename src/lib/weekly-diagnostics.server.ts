import { getRequest } from "@tanstack/react-start/server";
import { BUILD_ID } from "./site-freshness";
import type { FailureKind } from "./weekly-reliability";
const localRequestIds = new WeakMap<Request, string>();

export function weeklyDiagnostic(
  event: string, stage: string, kind?: FailureKind, attempt?: number,
) {
  // Console operational logs only: never send these records to visitor analytics.
  // Do not log raw error messages, IPs, user agents, queries, cookies or URLs.
  try {
    const request = getRequest();
    const headers = request?.headers;
    const ua = headers?.get("user-agent") ?? "";
    const browser = /WhatsApp/i.test(ua) ? "WhatsApp" : /Edg/i.test(ua) ? "Edge" :
      /CriOS|Chrome/i.test(ua) ? "Chrome" : /FxiOS|Firefox/i.test(ua) ? "Firefox" :
      /Safari/i.test(ua) ? "Safari" : "other";
    const device = /iPad|Tablet/i.test(ua) ? "tablet" : /iPhone|Android|Mobile/i.test(ua) ? "mobile" : "desktop";
    const country = headers?.get("cf-ipcountry") ?? headers?.get("x-vercel-ip-country") ?? "";
    let requestId = headers?.get("cf-ray") ?? headers?.get("x-vercel-id") ?? "";
    if (!/^[a-zA-Z0-9:_-]{1,100}$/.test(requestId) && request) {
      requestId = localRequestIds.get(request) ?? crypto.randomUUID();
      localRequestIds.set(request, requestId);
    }
    console.info(JSON.stringify({
      type: "weekly_reliability", event, stage, kind, attempt, at: new Date().toISOString(),
      deployment: BUILD_ID, browser, device,
      country: /^[A-Z]{2}$/.test(country) ? country : null,
      requestId: /^[a-zA-Z0-9:_-]{1,100}$/.test(requestId) ? requestId : null,
    }));
  } catch { /* diagnostics must not break the collection */ }
}
