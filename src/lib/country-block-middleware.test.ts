import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ vpn: vi.fn(), geo: vi.fn(), maintenance: vi.fn(), endpoint: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({
  createMiddleware: () => ({ server: (handler: unknown) => handler }),
  createStart: (config: () => unknown) => config(),
}));
vi.mock("@/integrations/supabase/auth-attacher", () => ({ attachSupabaseAuth: {} }));
vi.mock("@/lib/vpn-block.server", () => ({ checkVpnBlock: mocks.vpn }));
vi.mock("@/lib/geo-block.server", () => ({ checkGeoBlock: mocks.geo }));
vi.mock("@/lib/maintenance-traffic.server", () => ({ recordMaintenanceVisitFromMiddleware: mocks.maintenance }));
// The denial audit writes to the backend; keep it in-process so the suite
// never makes a real network call to the live project.
vi.mock("@/integrations/supabase/ext.server", () => ({
  getSupabaseAdmin: () => ({
    from: () => ({ insert: () => ({ abortSignal: () => Promise.resolve({ error: null }) }) }),
  }),
}));
import { startInstance } from "../start";

type Result = { response: Response };
type Handler = (input: { request: Request; next: () => Promise<Result> }) => Promise<Result>;
async function run(request: Request) {
  const handlers = (startInstance as unknown as { requestMiddleware: Handler[] }).requestMiddleware;
  const dispatch = async (index: number): Promise<Result> => {
    const handler = handlers[index];
    return handler ? handler({ request, next: () => dispatch(index + 1) }) : mocks.endpoint();
  };
  return (await dispatch(0)).response;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.vpn.mockResolvedValue(null);
  mocks.geo.mockResolvedValue(null);
  mocks.maintenance.mockResolvedValue(undefined);
  mocks.endpoint.mockResolvedValue({ response: new Response("allowed") });
});

describe("real Start registration", () => {
  const paths = ["/", "/admin", "/api/public/analytics", "/_serverFn/action", "/view/id/pdf", "/view/id/download", "/view/id/print", "/missing", "/assets/app.js", "/robots.txt"];
  it.each(paths.flatMap((path) => ["GET", "HEAD", "POST"].map((method) => [path, method])))("blocks an exact abuse IP on %s %s before any other middleware", async (path, method) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const response = await run(new Request(`https://torahforthetable.org${path}`, {
        method, headers: { "cf-connecting-ip": "47.253.4.207", "cf-ipcountry": "US", cookie: "tftt_internal=valid; tftt_trusted_vpn=valid", authorization: "Bearer admin" },
      }));
      expect(response.status).toBe(403); // before even the .org redirect
      expect(response.headers.get("location")).toBeNull();
      expect(mocks.vpn).not.toHaveBeenCalled();
      expect(mocks.geo).not.toHaveBeenCalled();
      expect(mocks.maintenance).not.toHaveBeenCalled();
      expect(mocks.endpoint).not.toHaveBeenCalled(); // no auth/DB/analytics endpoint
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally { fetchSpy.mockRestore(); }
  });

  it.each(["IN", "PK", "BD", "VN", "IL", "US", "HK", "TW", "MO", "XX"])("serves visitors from %s and keeps downstream processing", async (country) => {
    const response = await run(new Request("https://torahforthetable.com/", { headers: { "cf-ipcountry": country, "cf-connecting-ip": "203.0.113.9" } }));
    expect(response.status).toBe(200);
    expect(mocks.endpoint).toHaveBeenCalledOnce();
    expect(mocks.maintenance).toHaveBeenCalledOnce();
  });

  it.each(paths.flatMap((path) => ["GET", "HEAD", "POST"].map((method) => [path, method])))("rejects edge CN on %s %s before all downstream middleware", async (path, method) => {
    const response = await run(new Request(`https://torahforthetable.com${path}`, { method, headers: { "cf-ipcountry": "CN" } }));
    expect(response.status).toBe(403);
    expect(mocks.vpn).not.toHaveBeenCalled();
    expect(mocks.geo).not.toHaveBeenCalled();
    expect(mocks.maintenance).not.toHaveBeenCalled();
    expect(mocks.endpoint).not.toHaveBeenCalled();
  });

  it.each(paths.flatMap((path) => ["GET", "HEAD", "POST"].map((method) => [path, method])))("rejects edge SG on %s %s before all downstream middleware", async (path, method) => {
    const response = await run(new Request(`https://torahforthetable.com${path}`, { method, headers: { "cf-ipcountry": "SG" } }));
    expect(response.status).toBe(403);
    expect(mocks.vpn).not.toHaveBeenCalled();
    expect(mocks.geo).not.toHaveBeenCalled();
    expect(mocks.maintenance).not.toHaveBeenCalled();
    expect(mocks.endpoint).not.toHaveBeenCalled();
  });

  it("serves a visitor with no location headers", async () => {
    expect((await run(new Request("https://torahforthetable.com/view/f650a03e-fd8c-4731-b74e-72adcefa0877/pdf"))).status).toBe(200);
    expect(mocks.endpoint).toHaveBeenCalledOnce();
  });
});
