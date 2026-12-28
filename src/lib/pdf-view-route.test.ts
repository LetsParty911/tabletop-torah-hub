import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ gate: vi.fn(), lookup: vi.fn(), publicUrl: vi.fn(), outcome: vi.fn(), select: vi.fn(), probe: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock("@/integrations/supabase/ext.server", () => ({
  getSupabaseAdmin: () => ({
    from: () => ({ select: (columns: string) => { mocks.select(columns); return { eq: () => ({ maybeSingle: mocks.lookup }) }; } }),
    storage: { from: () => ({ getPublicUrl: mocks.publicUrl }) },
  }),
}));
vi.mock("@/lib/pdf-object-check.server", () => ({ probeStoredFile: mocks.probe }));
vi.mock("@/lib/maintenance.server", () => ({ maintenanceGate: mocks.gate }));
vi.mock("@/lib/pdf-route-diagnostics.server", () => ({ recordPdfRouteOutcome: mocks.outcome }));

import { Route } from "@/routes/view.$id.pdf";
const get = (Route as unknown as { server: { handlers: { GET: (ctx: { params: { id: string }; request: Request }) => Promise<Response> } } }).server.handlers.GET;
const id = "11111111-2222-3333-4444-555555555555";
const row = { title: "Against All Odds", file_path: "vayechi/original.pdf", published: true, parsha_key: "Vayechi", publication: "Torah Wellsprings", jewish_year: 5787 };
const request = (query = "") => get({ params: { id }, request: new Request(`https://torahforthetable.com/view/${id}/pdf${query}`) });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.gate.mockResolvedValue(null);
  mocks.probe.mockResolvedValue({ state: "present_live", reason: "ok" });
  mocks.lookup.mockResolvedValue({ data: row, error: null });
  mocks.publicUrl.mockImplementation((path: string) => ({ data: { publicUrl: "https://storage.example/pdfs/" + path } }));
  mocks.outcome.mockResolvedValue(undefined);
});

describe("PDF open route", () => {
  it("still issues the same non-cacheable redirect to the stored file", async () => {
    const res = await request();
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("https://storage.example/pdfs/vayechi/original.pdf");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
  });

  it("reports the outcome with the catalogue row it validated, ignoring identity in the query string", async () => {
    await request("?title=Forged&parsha=Forged&year=1");
    expect(mocks.select.mock.calls[0]![0]).toContain("title");
    expect(mocks.outcome).toHaveBeenCalledExactlyOnceWith(expect.any(Request), id, 302, undefined, undefined, "pdf",
      { catalog: expect.objectContaining({ title: "Against All Odds", parsha_key: "Vayechi", jewish_year: 5787 }), storage: { state: "present_live", reason: "ok" } });
  });

  it("returns 404 without a storage URL for unpublished or missing publications", async () => {
    mocks.lookup.mockResolvedValue({ data: { ...row, published: false }, error: null });
    const hidden = await request();
    expect(hidden.status).toBe(404);
    expect(hidden.headers.get("Location")).toBeNull();
    expect(mocks.outcome).toHaveBeenLastCalledWith(expect.any(Request), id, 404, undefined, undefined, "pdf", { catalog: expect.objectContaining({ title: "Against All Odds" }) });
    mocks.lookup.mockResolvedValue({ data: null, error: null });
    expect((await request()).status).toBe(404);
    expect(mocks.outcome).toHaveBeenLastCalledWith(expect.any(Request), id, 404, undefined, undefined, "pdf", { catalog: null });
    expect(mocks.publicUrl).not.toHaveBeenCalled();
    expect(mocks.probe).not.toHaveBeenCalled();
  });

  it("answers 404 instead of redirecting when the stored file is gone", async () => {
    mocks.probe.mockResolvedValue({ state: "missing", reason: "not_found" });
    const res = await request();
    expect(res.status).toBe(404);
    expect(res.headers.get("Location")).toBeNull();
    expect(mocks.outcome).toHaveBeenCalledExactlyOnceWith(expect.any(Request), id, 404, undefined, undefined, "pdf",
      { catalog: expect.objectContaining({ title: "Against All Odds" }), storage: { state: "missing", reason: "not_found" } });
  });

  it.each(["timeout", "rate_limited", "server_error", "network_error"])("still redirects when the file check is unknown (%s)", async (reason) => {
    mocks.probe.mockResolvedValue({ state: "unknown", reason });
    const res = await request();
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("https://storage.example/pdfs/vayechi/original.pdf");
    expect(mocks.outcome).toHaveBeenCalledExactlyOnceWith(expect.any(Request), id, 302, undefined, undefined, "pdf",
      { catalog: expect.any(Object), storage: { state: "unknown", reason } });
  });

  it("keeps the maintenance closure ahead of delivery and records nothing", async () => {
    mocks.gate.mockResolvedValue(new Response("Closed", { status: 503 }));
    expect((await request()).status).toBe(503);
    expect(mocks.publicUrl).not.toHaveBeenCalled();
    expect(mocks.probe).not.toHaveBeenCalled();
    expect(mocks.outcome).not.toHaveBeenCalled();
  });
});
