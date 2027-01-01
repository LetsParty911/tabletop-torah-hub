// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildPdfLifecycle, deviceBucket, LIFECYCLE_LABELS, type LifecycleRow } from "./pdf-lifecycle";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const WA = ANDROID + " WhatsApp/2.24.1";
const DESK = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const A1 = "11111111-1111-4111-8111-111111111111";
const A2 = "22222222-2222-4222-8222-222222222222";
const A3 = "33333333-3333-4333-8333-333333333333";
const A4 = "44444444-4444-4444-8444-444444444444";

let n = 0;
const r = (event_name: string, at: string, metadata: Record<string, unknown>, extra: Partial<LifecycleRow> = {}): LifecycleRow => ({
  event_name, occurred_at: at, session_id: "s1", visitor_id: "v1", publication_id: "p1", event_id: `e${++n}`, user_agent: IPHONE, device_type: "mobile", metadata, ...extra,
});
const tap = (aid: string, at: string, extra: Partial<LifecycleRow> = {}) => r("publication_click", at, { action: "open_pdf", action_id: aid }, extra);
const redirect = (aid: string, at: string, extra: Partial<LifecycleRow> = {}) => r("pdf_route_result", at, { action_id: aid, outcome: "redirect_issued", http_status: 302 }, { user_agent: null, ...extra });

describe("P42 PDF lifecycle", () => {
  it("a press and its redirect are one action seen twice, never a read", () => {
    const rep = buildPdfLifecycle([tap(A1, "2027-01-01T10:00:00Z"), redirect(A1, "2027-01-01T10:00:01Z")]);
    expect(rep.raw).toMatchObject({ open_attempt: 1, routing_success: 1, external_launch: 1, unknown: 0, verified_embedded_load: 0 });
    expect(rep.openRoutingRate).toBe(1);
    expect(LIFECYCLE_LABELS.routing_success).toMatch(/not a read/);
  });

  it("collapses retries, refreshes and extra tabs within 30 minutes, keeps a later return", () => {
    const rep = buildPdfLifecycle([
      tap(A1, "2027-01-01T10:00:00Z"), redirect(A1, "2027-01-01T10:00:01Z"),
      tap(A2, "2027-01-01T10:00:20Z"), redirect(A2, "2027-01-01T10:00:21Z"), // retry
      tap(A3, "2027-01-01T10:20:00Z"), redirect(A3, "2027-01-01T10:20:01Z"), // another tab
      tap(A4, "2027-01-01T12:00:00Z"), redirect(A4, "2027-01-01T12:00:01Z"), // came back later
    ]);
    expect(rep.raw.open_attempt).toBe(4);
    expect(rep.unique.open_attempt).toBe(2);
    expect(rep.unique.external_launch).toBe(2);
  });

  it("a press without a server record is unknown, and so is a redirect without a press", () => {
    const rep = buildPdfLifecycle([tap(A1, "2027-01-01T10:00:00Z", { user_agent: WA }), redirect(A2, "2027-01-01T11:00:00Z")]);
    expect(rep.raw).toMatchObject({ open_attempt: 1, routing_success: 1, external_launch: 0, unknown: 2 });
    expect(rep.byDevice.whatsapp_in_app.unknown).toBe(1);
  });

  it("download press and server delivery pair by action ID", () => {
    const rep = buildPdfLifecycle([
      r("download", "2027-01-01T10:00:00Z", { action: "download", action_id: A1 }, { user_agent: ANDROID }),
      r("download_served", "2027-01-01T10:00:01Z", { action_id: A1 }, { user_agent: null }),
      r("download", "2027-01-01T11:00:00Z", { action: "download", action_id: A2 }, { user_agent: ANDROID }),
      r("download_route_failed", "2027-01-01T11:00:01Z", { action_id: A2, http_status: 500 }),
    ]);
    expect(rep.raw).toMatchObject({ download_request: 2, download_delivered: 1, failure: 1, unknown: 0, open_attempt: 0 });
    expect(rep.downloadDeliveryRate).toBe(0.5);
    expect(rep.byDevice.android.download_request).toBe(2);
  });

  it("the embedded viewer counts only a clean frame load; an error page is a failure", () => {
    const rep = buildPdfLifecycle([
      r("pdf_open", "2027-01-01T10:00:00Z", { viewer_kind: "embedded_iframe", evidence: "iframe_load" }, { user_agent: DESK, device_type: "desktop" }),
      r("pdf_open", "2027-01-01T10:05:00Z", { viewer_kind: "embedded_iframe", evidence: "iframe_load" }, { user_agent: DESK, device_type: "desktop" }), // refresh
      r("error", "2027-01-01T10:06:00Z", { kind: "pdf_preview_failed", viewer_kind: "embedded_iframe" }, { user_agent: DESK, device_type: "desktop" }),
    ]);
    expect(rep.raw).toMatchObject({ verified_embedded_load: 2, failure: 1 });
    expect(rep.unique.verified_embedded_load).toBe(1);
    expect(rep.byDevice.desktop.verified_embedded_load).toBe(1);
  });

  it("a failed open route is a failure, not unknown", () => {
    const rep = buildPdfLifecycle([tap(A1, "2027-01-01T10:00:00Z"), r("pdf_route_result", "2027-01-01T10:00:01Z", { action_id: A1, outcome: "route_failed", http_status: 404 })]);
    expect(rep.raw).toMatchObject({ open_attempt: 1, routing_success: 0, failure: 1, unknown: 0 });
  });

  it("publication clicks are engagement only; rows without a visitor are skipped, never invented", () => {
    const rep = buildPdfLifecycle([r("publication_click", "2027-01-01T10:00:00Z", { action: "open_detail" }), tap(A1, "2027-01-01T10:00:00Z", { visitor_id: null })]);
    expect(rep.raw).toMatchObject({ engagement: 1, open_attempt: 0 });
    expect(rep.skippedNoVisitor).toBe(1);
  });

  it.each([
    [IPHONE, {}, "iphone"],
    [ANDROID, {}, "android"],
    [DESK, { device_type: "desktop" }, "desktop"],
    [WA, {}, "whatsapp_in_app"],
    [IPHONE + " Instagram 300.0", {}, "other_in_app"],
    [IPHONE, { utm_medium: "email" }, "email_arrival"],
    [ANDROID, { referrer_host: "mail.google.com" }, "email_arrival"],
  ])("device bucket for %s", (ua, extra, want) => {
    expect(deviceBucket({ user_agent: ua, ...extra })).toBe(want);
  });
});
