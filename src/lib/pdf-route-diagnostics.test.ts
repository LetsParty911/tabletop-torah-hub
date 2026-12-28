import { describe, expect, it, vi } from "vitest";
import {
  buildDirectRouteCount,
  buildOutcomeRow,
  catalogFields,
  directRequestClass,
  readCorrelation,
  recordPdfRouteOutcome,
  upsertOutcomeRow,
  writeDirectRoute,
  UNKNOWN_PUBLICATION_ID,
  type DirectRouteDeps,
  runInBackground,
  writePdfOutcome,
  type PdfOutcomeDeps,
} from "./pdf-route-diagnostics.server";

const PUB = "11111111-2222-3333-4444-555555555555";
const ACTION = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const VID = "f0e1d2c3-b4a5-4678-9abc-def012345678";
const SID = "sess-1234567890";
const CHROME = "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/128 Safari/537.36";

const CATALOG = { title: "Against All Odds", publication: "Torah Wellsprings", parsha_key: "Vayechi", jewish_year: 5787 };
function directDeps(over: Partial<DirectRouteDeps> = {}) {
  const increment = vi.fn(async () => {});
  return { increment, d: { isAutomated: () => false, isInternal: async () => false, now: () => new Date("2026-10-14T23:00:00Z"), increment, ...over } as DirectRouteDeps };
}

function req(q: Record<string, string>, cookie: string | null = `tftt_vid=${encodeURIComponent(VID)}`, ua = CHROME, extra: Record<string, string> = {}) {
  const u = new URL(`https://torahforthetable.com/view/${PUB}/pdf`);
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  const headers: Record<string, string> = { "user-agent": ua, ...extra };
  if (cookie) headers.cookie = cookie;
  return new Request(u, { headers });
}
const good = () => req({ a: ACTION, s: SID, v: VID });
function deps(over: Partial<PdfOutcomeDeps> = {}) {
  const write = vi.fn(async () => {});
  return { write, d: { isAutomated: () => false, isInternal: async () => false, now: () => new Date("2026-10-14T23:00:00Z"), write, ...over } as PdfOutcomeDeps };
}

describe("readCorrelation", () => {
  it("accepts matching cookie + ids", () => expect(readCorrelation(good())).toEqual({ action: ACTION, sid: SID, vid: VID }));
  it("rejects missing params", () => expect(readCorrelation(req({ a: ACTION, s: SID }))).toBeNull());
  it("rejects missing cookie", () => expect(readCorrelation(req({ a: ACTION, s: SID, v: VID }, null))).toBeNull());
  it("rejects forged visitor (cookie mismatch)", () =>
    expect(readCorrelation(req({ a: ACTION, s: SID, v: "f0e1d2c3-0000-4678-9abc-def012345678" }))).toBeNull());
  it("rejects non-UUID action", () => expect(readCorrelation(req({ a: "not-a-uuid-at-all", s: SID, v: VID }))).toBeNull());
  it("rejects unsafe session chars", () => expect(readCorrelation(req({ a: ACTION, s: "bad<script>", v: VID }))).toBeNull());
  it("survives malformed cookie encoding", () => expect(readCorrelation(req({ a: ACTION, s: SID, v: VID }, "tftt_vid=%E0%A4%A"))).toBeNull());
});

describe("writePdfOutcome", () => {
  it("happy path writes truthful redirect_issued row keyed by action_id, no IP/UA", async () => {
    const { write, d } = deps();
    expect(await writePdfOutcome(good(), PUB, 302, d)).toBe(true);
    const row = write.mock.calls[0][0];
    expect(row).toMatchObject({
      event_id: `pdf-outcome-${ACTION}`, event_name: "pdf_route_result", visitor_id: VID, session_id: SID,
      publication_id: PUB, path: `/view/${PUB}/pdf`, is_internal: false,
      metadata: { action_id: ACTION, http_status: 302, outcome: "redirect_issued" },
    });
    expect(JSON.stringify(row)).not.toMatch(/Chrome|203\.0|ip/i);
  });
  it("404/500 recorded as route_failed", async () => {
    const { write, d } = deps();
    await writePdfOutcome(good(), PUB, 404, d);
    await writePdfOutcome(good(), PUB, 500, d);
    expect(write.mock.calls.map((c) => c[0].metadata.outcome)).toEqual(["route_failed", "route_failed"]);
  });
  it("separately records individual download route failures without a success event", async () => {
    const { write, d } = deps();
    expect(await writePdfOutcome(good(), PUB, 404, d, "download")).toBe(true);
    expect(write).toHaveBeenLastCalledWith(expect.objectContaining({
      event_id: `download-failed-${ACTION}`, event_name: "download_route_failed",
      path: `/view/${PUB}/download`,
      metadata: { action_id: ACTION, http_status: 404, outcome: "route_failed" },
    }));
    expect(await writePdfOutcome(good(), PUB, 302, d, "download")).toBe(false);
    expect(write).toHaveBeenCalledOnce();
  });
  it("forged identifiers never write", async () => {
    const { write, d } = deps();
    expect(await writePdfOutcome(req({ a: ACTION, s: SID, v: VID }, "tftt_vid=someone-else-123"), PUB, 302, d)).toBe(false);
    expect(write).not.toHaveBeenCalled();
  });
  it("bots never write", async () => {
    const { write, d } = deps({ isAutomated: () => true });
    expect(await writePdfOutcome(good(), PUB, 302, d)).toBe(false);
    expect(write).not.toHaveBeenCalled();
  });
  it("marked internal browsers never write PDF route analytics", async () => {
    const { write, d } = deps({ isInternal: async () => true });
    expect(await writePdfOutcome(req({ a: ACTION, s: SID, v: VID, internal: "0" }), PUB, 302, d)).toBe(false);
    expect(write).not.toHaveBeenCalled();
  });
  it("failed write is swallowed", async () => {
    const { d } = deps({ write: async () => { throw new Error("db down"); } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(writePdfOutcome(good(), PUB, 302, d)).resolves.toBe(false);
  });
});

describe("runtime scheduling", () => {
  it("uses Worker waitUntil when available and does not wait", async () => {
    const wu = vi.fn();
    const never = new Promise(() => {});
    expect(await runInBackground(never, wu, 5000)).toBe("scheduled");
    expect(wu).toHaveBeenCalledOnce();
  });
  it("without waitUntil, waits at most the bound", async () => {
    const t = Date.now();
    expect(await runInBackground(new Promise(() => {}), null, 50)).toBe("bounded");
    expect(Date.now() - t).toBeLessThan(500);
  });
  it("throwing waitUntil falls back to bounded wait", async () => {
    expect(await runInBackground(Promise.resolve(), () => { throw new Error("x"); }, 50)).toBe("bounded");
  });
  it("recordPdfRouteOutcome completes the write via waitUntil", async () => {
    const { write, d } = deps();
    const pending: Promise<unknown>[] = [];
    await recordPdfRouteOutcome(good(), PUB, 302, d, (p) => pending.push(p));
    await Promise.all(pending);
    expect(write).toHaveBeenCalledOnce();
  });
  it("recordPdfRouteOutcome never throws when the write rejects", async () => {
    const { d } = deps({ write: async () => { throw new Error("db down"); } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(recordPdfRouteOutcome(good(), PUB, 302, d, null)).resolves.toBeUndefined();
  });
  it("without valid correlation writes no visitor row and skips uncountable requests entirely", async () => {
    const { write, d } = deps();
    const wu = vi.fn();
    const { increment, d: direct } = directDeps();
    await recordPdfRouteOutcome(req({}, null, CHROME, { "sec-purpose": "prefetch" }), PUB, 302, d, wu, "pdf", { catalog: CATALOG, directDeps: direct });
    expect(wu).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(increment).not.toHaveBeenCalled();
  });
});

describe("catalogue identity on correlated rows", () => {
  it("takes title, series, parsha and year from the validated catalogue row, never the query string", async () => {
    const { write, d } = deps();
    const forged = req({ a: ACTION, s: SID, v: VID, title: "Forged", parsha: "Forged", publication_title: "Forged", year: "1" });
    expect(await writePdfOutcome(forged, PUB, 302, d, "pdf", CATALOG)).toBe(true);
    expect(write.mock.calls[0]![0]).toMatchObject({
      publication_id: PUB, publication_title: "Against All Odds", publication_series: "Torah Wellsprings", parsha: "Vayechi", jewish_year: 5787,
      metadata: { action_id: ACTION, outcome: "redirect_issued" },
    });
    expect(JSON.stringify(write.mock.calls[0]![0])).not.toContain("Forged");
  });
  it("adds no catalogue fields when no row was read, and cleans unusable values", () => {
    expect(buildOutcomeRow({ action: ACTION, sid: SID, vid: VID }, PUB, 404, false, new Date(0))).not.toHaveProperty("publication_title");
    expect(catalogFields({ title: "  ", jewish_year: "abc" })).toEqual({ publication_title: null, publication_series: null, parsha: null, jewish_year: null });
  });
  it("failed downloads carry the catalogue identity too", async () => {
    const { write, d } = deps();
    await writePdfOutcome(good(), PUB, 404, d, "download", CATALOG);
    expect(write.mock.calls[0]![0]).toMatchObject({ event_name: "download_route_failed", publication_title: "Against All Odds", parsha: "Vayechi" });
  });
  it("retries once without catalogue columns when the store rejects them, and reports a second failure", async () => {
    const row = buildOutcomeRow({ action: ACTION, sid: SID, vid: VID }, PUB, 302, false, new Date(0), "pdf", CATALOG);
    const upsert = vi.fn().mockResolvedValueOnce({ error: { message: "column parsha does not exist" } }).mockResolvedValueOnce({ error: null });
    await upsertOutcomeRow(row, upsert);
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(upsert.mock.calls[1]![0]).not.toHaveProperty("publication_title");
    expect(upsert.mock.calls[1]![0]).toMatchObject({ event_id: `pdf-outcome-${ACTION}`, publication_id: PUB });
    await expect(upsertOutcomeRow(row, async () => ({ error: { message: "db down" } }))).rejects.toThrow("db down");
  });
});

describe("direct (uncorrelated) requests", () => {
  const NAV = { "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" };
  it("counts a direct link once with no visitor, session, IP or user agent", async () => {
    const { increment, d } = directDeps();
    expect(await writeDirectRoute(req({}, null, CHROME, NAV), PUB, true, 302, d)).toBe(true);
    expect(increment).toHaveBeenCalledExactlyOnceWith({ day: "2026-10-14", publication_id: PUB, route: "pdf", outcome: "redirect_issued", request_class: "direct" });
    expect(Object.keys(increment.mock.calls[0]![0]).sort()).toEqual(["day", "outcome", "publication_id", "request_class", "route"]);
  });
  it("uses the New York day and labels download links separately", () => {
    expect(buildDirectRouteCount("direct", PUB, true, "download", 302, new Date("2026-10-15T02:00:00Z")))
      .toMatchObject({ day: "2026-10-14", route: "download", outcome: "redirect_issued" });
  });
  it("marks forged or cookieless tracking parameters as unverified, never as a visitor", async () => {
    const { increment, d } = directDeps();
    await writeDirectRoute(req({ a: ACTION, s: SID, v: VID }, "tftt_vid=someone-else-123"), PUB, true, 302, d);
    expect(increment.mock.calls[0]![0]).toMatchObject({ request_class: "unverified_link" });
    expect(JSON.stringify(increment.mock.calls[0]![0])).not.toMatch(new RegExp(`${VID}|${SID}|${ACTION}`));
  });
  it("never counts a correlated action twice", async () => {
    const { increment, d: direct } = directDeps();
    const { write, d } = deps();
    expect(await writeDirectRoute(good(), PUB, true, 302, direct)).toBe(false);
    const pending: Promise<unknown>[] = [];
    await recordPdfRouteOutcome(good(), PUB, 302, d, (p) => pending.push(p), "pdf", { catalog: CATALOG, directDeps: direct });
    await Promise.all(pending);
    expect(write).toHaveBeenCalledOnce();
    expect(increment).not.toHaveBeenCalled();
  });
  it("routes an uncorrelated request to the count only", async () => {
    const { increment, d: direct } = directDeps();
    const { write, d } = deps();
    const pending: Promise<unknown>[] = [];
    await recordPdfRouteOutcome(req({}, null, CHROME, NAV), PUB, 302, d, (p) => pending.push(p), "pdf", { catalog: CATALOG, directDeps: direct });
    await Promise.all(pending);
    expect(write).not.toHaveBeenCalled();
    expect(increment).toHaveBeenCalledOnce();
  });
  it("excludes bots, link previews, internal browsers, prefetch, page fetches, admin links and preview hosts", async () => {
    const { increment, d } = directDeps();
    expect(await writeDirectRoute(req({}, null, "WhatsApp/2.23"), PUB, true, 302, directDeps({ isAutomated: () => true }).d)).toBe(false);
    expect(await writeDirectRoute(req({}), PUB, true, 302, directDeps({ isInternal: async () => true }).d)).toBe(false);
    for (const headers of [{ "sec-purpose": "prefetch;prerender" }, { purpose: "prefetch" }, { "x-moz": "prefetch" },
      { "sec-fetch-dest": "empty", "sec-fetch-mode": "cors" }, { "sec-fetch-dest": "iframe" }, { referer: "https://lovable.dev/projects/x" }]) {
      expect(directRequestClass(req({}, null, CHROME, headers))).toBeNull();
    }
    expect(directRequestClass(req({ admin: "1" }))).toBeNull();
    expect(directRequestClass(new Request(`https://id-preview--abc.lovable.app/view/${PUB}/pdf`))).toBeNull();
    expect(directRequestClass(new Request(`http://localhost:8080/view/${PUB}/pdf`))).toBeNull();
    expect(directRequestClass(new Request(`https://torahforthetable.com/view/${PUB}/pdf`, { method: "HEAD" }))).toBeNull();
    expect(increment).not.toHaveBeenCalled();
  });
  it("never stores an id that matched no catalogue row, and labels failures truthfully", () => {
    expect(buildDirectRouteCount("direct", PUB, false, "pdf", 404, new Date(0))).toMatchObject({ publication_id: UNKNOWN_PUBLICATION_ID, outcome: "not_found" });
    expect(buildDirectRouteCount("direct", PUB, true, "pdf", 404, new Date(0))).toMatchObject({ publication_id: PUB, outcome: "not_found" });
    expect(buildDirectRouteCount("direct", PUB, true, "download", 500, new Date(0)).outcome).toBe("route_failed");
  });
  it("a failed count is swallowed and never reaches the PDF response", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { d } = directDeps({ increment: async () => { throw new Error("db down"); } });
    await expect(writeDirectRoute(req({}), PUB, true, 302, d)).resolves.toBe(false);
    await expect(recordPdfRouteOutcome(req({}), PUB, 302, undefined, null, "pdf", { catalog: CATALOG, directDeps: d })).resolves.toBeUndefined();
  });
});

describe("storage check diagnostics", () => {
  it.each([
    [302, { state: "present_live", reason: "ok" }],
    [302, { state: "present_cached", reason: "cache_hit" }],
    [302, { state: "unknown", reason: "timeout" }],
    [404, { state: "missing", reason: "not_found" }],
  ] as const)("adds the finding to a %i outcome row", async (status, storage) => {
    const { write, d } = deps();
    await recordPdfRouteOutcome(good(), PUB, status, d, null, "pdf", { catalog: CATALOG, storage });
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]![0].metadata).toEqual({
      action_id: ACTION, http_status: status, outcome: status === 302 ? "redirect_issued" : "route_failed",
      storage_state: storage.state, storage_reason: storage.reason,
    });
  });

  it("adds no storage keys when no check ran (unpublished, lookup error)", async () => {
    const { write, d } = deps();
    await recordPdfRouteOutcome(good(), PUB, 404, d, null, "pdf", { catalog: null });
    expect(Object.keys(write.mock.calls[0]![0].metadata)).toEqual(["action_id", "http_status", "outcome"]);
  });

  it("writes no visitor row for internal requests or unverified IDs, with or without a finding", async () => {
    const storage = { state: "unknown", reason: "server_error" } as const;
    const internal = deps({ isInternal: async () => true });
    await recordPdfRouteOutcome(good(), PUB, 302, internal.d, null, "pdf", { storage });
    expect(internal.write).not.toHaveBeenCalled();
    const forged = deps();
    const counted = directDeps();
    await recordPdfRouteOutcome(req({ a: ACTION, s: SID, v: VID }, null), PUB, 302, forged.d, null, "pdf", { catalog: CATALOG, storage, directDeps: counted.d });
    expect(forged.write).not.toHaveBeenCalled();
    expect(counted.increment).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(counted.increment.mock.calls)).not.toContain("server_error");
  });
});
