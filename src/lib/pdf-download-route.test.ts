import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  gate: vi.fn(),
  lookup: vi.fn(),
  publicUrl: vi.fn(),
  tracking: vi.fn(),
  failure: vi.fn(),
  direct: vi.fn(),
  waitUntil: vi.fn(),
  probe: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock("@/integrations/supabase/ext.server", () => ({
  getSupabaseAdmin: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.lookup }) }) }),
    storage: { from: () => ({ getPublicUrl: mocks.publicUrl }) },
  }),
}));
vi.mock("@/lib/pdf-object-check.server", () => ({ probeStoredFile: mocks.probe }));
vi.mock("@/lib/maintenance.server", () => ({ maintenanceGate: mocks.gate }));
vi.mock("@/lib/pdf-route-diagnostics.server", () => ({
  readCorrelation: mocks.tracking,
  recordDownloadRouteFailure: mocks.failure,
  recordDirectDownloadRedirect: mocks.direct,
  resolveWaitUntil: mocks.waitUntil,
  runInBackground: vi.fn(),
}));

import { Route } from "@/routes/view.$id.download";
const get = (Route as unknown as { server: { handlers: { GET: (ctx: { params: { id: string }; request: Request }) => Promise<Response> } } }).server.handlers.GET;
const id = "11111111-2222-3333-4444-555555555555";
const row = { title: "Torah Wellsprings", file_path: "vayeishev/original.pdf", published: true, parsha_key: "Vayeishev", publication: "Torah Wellsprings", jewish_year: 5787 };
const request = () => get({ params: { id }, request: new Request("https://torahforthetable.com/view/" + id + "/download") });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.gate.mockResolvedValue(null);
  mocks.probe.mockResolvedValue({ state: "present_live", reason: "ok" });
  mocks.lookup.mockResolvedValue({ data: row, error: null });
  mocks.publicUrl.mockImplementation((path: string) => ({ data: { publicUrl: "https://storage.example/pdfs/" + path } }));
  mocks.tracking.mockReturnValue(null);
  mocks.failure.mockResolvedValue(undefined);
});

describe("PDF download route", () => {
  it("returns a fresh non-cacheable redirect with a readable filename and no uncorrelated tracking", async () => {
    const res = await request();
    expect(res.status).toBe(302);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const url = new URL(res.headers.get("Location")!);
    expect(url.pathname).toBe("/pdfs/vayeishev/original.pdf");
    expect(url.searchParams.get("download")).toMatch(/Vayeishev.*Torah-Wellsprings\.pdf/i);
    expect(mocks.waitUntil).not.toHaveBeenCalled();
  });

  it("runs the independent lookup while the gate is pending but does not reveal a URL", async () => {
    let finish!: (result: Response | null) => void;
    mocks.gate.mockImplementation(() => new Promise<Response | null>((resolve) => { finish = resolve; }));
    const pending = request();
    await vi.waitFor(() => expect(mocks.gate).toHaveBeenCalled());
    expect(mocks.lookup).toHaveBeenCalledOnce();
    expect(mocks.publicUrl).not.toHaveBeenCalled();
    finish(new Response("Closed", { status: 503 }));
    expect((await pending).status).toBe(503);
    expect(mocks.publicUrl).not.toHaveBeenCalled();
    expect(mocks.tracking).not.toHaveBeenCalled();
  });

  it("records a failure, not a served download, when the stored file is gone", async () => {
    mocks.probe.mockResolvedValue({ state: "missing", reason: "not_found" });
    const res = await request();
    expect(res.status).toBe(404);
    expect(res.headers.get("Location")).toBeNull();
    expect(mocks.failure).toHaveBeenCalledExactlyOnceWith(expect.any(Request), id, 404, expect.objectContaining({ title: "Torah Wellsprings" }), { state: "missing", reason: "not_found" });
    expect(mocks.direct).not.toHaveBeenCalled();
    expect(mocks.waitUntil).not.toHaveBeenCalled();
  });

  it("still delivers when the file check is unknown", async () => {
    mocks.probe.mockResolvedValue({ state: "unknown", reason: "timeout" });
    const res = await request();
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toContain("original.pdf");
    expect(mocks.failure).not.toHaveBeenCalled();
  });

  it("fails closed if maintenance check throws", async () => {
    mocks.gate.mockRejectedValue(new Error("maintenance unavailable"));
    expect((await request()).status).toBe(503);
    expect(mocks.publicUrl).not.toHaveBeenCalled();
  });

  it("revalidates every request after a replacement or unpublish", async () => {
    expect((await request()).status).toBe(302);
    mocks.lookup.mockResolvedValue({ data: { ...row, file_path: "vayeishev/replacement.pdf" }, error: null });
    expect((await request()).headers.get("Location")).toContain("replacement.pdf");
    mocks.lookup.mockResolvedValue({ data: { ...row, published: false }, error: null });
    const res = await request();
    expect(res.status).toBe(404);
    expect(res.headers.get("Location")).toBeNull();
    expect(mocks.lookup).toHaveBeenCalledTimes(3);
    expect(mocks.publicUrl).toHaveBeenCalledTimes(2);
  });

  it("hands an uncorrelated redirect to the direct-link count with the validated catalogue row only", async () => {
    expect((await request()).status).toBe(302);
    expect(mocks.direct).toHaveBeenCalledExactlyOnceWith(expect.any(Request), id, expect.objectContaining({ title: "Torah Wellsprings", parsha_key: "Vayeishev", jewish_year: 5787 }));
  });

  it("still delivers the PDF when the direct-link count fails, and does not count closed, missing or correlated requests", async () => {
    mocks.direct.mockRejectedValue(new Error("count unavailable"));
    expect((await request()).status).toBe(302);
    mocks.direct.mockClear();
    mocks.tracking.mockReturnValue({ action: "a", sid: "s", vid: "v" });
    expect((await request()).status).toBe(302);
    mocks.tracking.mockReturnValue(null);
    mocks.lookup.mockResolvedValue({ data: { ...row, published: false }, error: null });
    expect((await request()).status).toBe(404);
    expect(mocks.failure).toHaveBeenLastCalledWith(expect.any(Request), id, 404, expect.objectContaining({ title: "Torah Wellsprings" }));
    mocks.gate.mockResolvedValue(new Response("Closed", { status: 503 }));
    expect((await request()).status).toBe(503);
    expect(mocks.direct).not.toHaveBeenCalled();
  });

  it("gives the closed gate precedence over a failed lookup", async () => {
    mocks.gate.mockResolvedValue(new Response("Closed", { status: 503 }));
    mocks.lookup.mockRejectedValue(new Error("lookup unavailable"));
    expect((await request()).status).toBe(503);
    expect(mocks.publicUrl).not.toHaveBeenCalled();
    expect(mocks.failure).not.toHaveBeenCalled();
  });
});
