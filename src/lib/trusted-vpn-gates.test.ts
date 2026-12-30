import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
const mocks = vi.hoisted(() => ({ mode: vi.fn(), insert: vi.fn(), notification: vi.fn(), provider: vi.fn(), internal: vi.fn(), resolveGeo: vi.fn() }));
vi.mock("@vercel/functions", () => ({ waitUntil: () => { throw new Error("test inline background"); } }));
vi.mock("./internal-marker.server", () => ({ isInternalRequest: mocks.internal }));
vi.mock("@/integrations/supabase/ext.server", () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => table === "vpn_block_settings"
      ? { select: () => ({ eq: () => ({ single: mocks.mode }) }) }
      : { insert: (...args: unknown[]) => {
        mocks.insert(...args);
        return { select: () => ({ single: async () => ({ data: { id: "test-audit" }, error: null }) }) };
      } },
  }),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => ({ insert: mocks.insert }) } }));
vi.mock("./vpn-notify.server", () => ({ workerEnv: () => undefined, recordProviderOutcome: mocks.provider, notifyBlocked: mocks.notification }));
vi.mock("./known-vpn-lists.server", () => ({ checkKnownNetwork: async () => ({ signal: null, status: "ok" }) }));
vi.mock("./ipapi-privacy.server", () => ({ getIpapiKey: () => null, checkIpapi: async () => ({ value: null, status: "not_configured", elapsed: 0 }) }));
vi.mock("./ip-geo.server", () => ({ resolveApproximateGeo: mocks.resolveGeo }));
import { readFileSync } from "node:fs";
import { checkVpnBlock, clearVpnModeCache, effectiveVpnMode, VPN_ENFORCEMENT_ENABLED } from "./vpn-block.server";
import { checkCountryBlock } from "./country-block.server";
import { VPN_ADMIN_MODES, displayedVpnMode, vpnAdminModeSchema } from "./vpn-admin-modes";
import { checkGeoBlock, CITY_BLOCKING_ENABLED } from "./geo-block.server";
import { issueTrustedVpnToken, TRUSTED_VPN_COOKIE } from "./trusted-vpn-browser.server";
const secret = "gate-test-key-only";
let nextIp = 10;
function request(cookie = "", path = "/", ip = `203.0.113.${nextIp++}`) {
  return new Request(`https://torahforthetable.com${path}`, { headers: { accept: "text/html", cookie, "cf-connecting-ip": ip, "cf-ipcountry": "US", "user-agent": "Mozilla/5.0 test-browser" } });
}
beforeEach(() => {
  vi.stubEnv("TRUSTED_VPN_BROWSER_SECRET", secret);
  vi.clearAllMocks(); clearVpnModeCache(); mocks.internal.mockResolvedValue(false);
  mocks.mode.mockResolvedValue({ data: { mode: "block" }, error: null });
  mocks.insert.mockResolvedValue({ error: null });
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const ip = decodeURIComponent(new URL(input).pathname.split("/").pop() ?? "");
    return Response.json({ status: "ok", [ip]: { detections: { vpn: true, confidence: 99 }, location: { city_name: "Boston", region_name: "Massachusetts", country_code: "US" } } });
  }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("trusted cookie exempts only the existing VPN gate", () => {
  it("skips mode, provider, VPN audit and VPN alerts for trusted document and PDF requests", async () => {
    const cookie = `${TRUSTED_VPN_COOKIE}=${await issueTrustedVpnToken(secret)}`;
    for (const path of ["/", "/view/test-publication/pdf"]) expect(await checkVpnBlock(request(cookie, path))).toBeNull();
    expect(mocks.mode).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled(); expect(mocks.notification).not.toHaveBeenCalled(); expect(mocks.provider).not.toHaveBeenCalled();
  });
  it("never refuses a detected VPN visitor even when the stored mode is block", async () => {
    for (const path of ["/", "/view/test-publication/pdf"]) expect(await checkVpnBlock(request("", path))).toBeNull();
    expect(mocks.notification).not.toHaveBeenCalled();
  });
  it("never refuses for a tampered or expired cookie or a missing secret", async () => {
    const valid = await issueTrustedVpnToken(secret);
    const expired = await issueTrustedVpnToken(secret, Date.now() - 91 * 24 * 60 * 60 * 1000);
    for (const value of [valid + "x", expired]) expect(await checkVpnBlock(request(`${TRUSTED_VPN_COOKIE}=${value}`))).toBeNull();
    vi.stubEnv("TRUSTED_VPN_BROWSER_SECRET", "");
    expect(await checkVpnBlock(request(`${TRUSTED_VPN_COOKIE}=${valid}`))).toBeNull();
    expect(mocks.notification).not.toHaveBeenCalled();
  });
  it("never refuses a visitor whose address is missing or unknown", async () => {
    const req = new Request("https://torahforthetable.com/", { headers: { accept: "text/html", "user-agent": "Mozilla/5.0 (iPhone)" } });
    expect(await checkVpnBlock(req)).toBeNull();
    expect(await checkGeoBlock(req)).toBeNull();
  });
  it("preserves existing internal-device bypass independently", async () => {
    mocks.internal.mockResolvedValue(true);
    expect(await checkVpnBlock(request("tftt_internal=test-marker"))).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("preserves off and monitor behavior for non-enrolled browsers", async () => {
    mocks.mode.mockResolvedValue({ data: { mode: "off" }, error: null });
    expect(await checkVpnBlock(request())).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    clearVpnModeCache();
    mocks.mode.mockResolvedValue({ data: { mode: "monitor" }, error: null });
    expect(await checkVpnBlock(request())).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
    expect(mocks.notification).not.toHaveBeenCalled();
  });
  it("trusted browser still gets exact-IP denial from the downstream geo gate", async () => {
    const cookie = `${TRUSTED_VPN_COOKIE}=${await issueTrustedVpnToken(secret)}`;
    const req = request(cookie, "/view/test-publication/pdf", "12.75.139.6");
    expect(await checkVpnBlock(req)).toBeNull();
    const response = await checkGeoBlock(req);
    expect(response?.status).toBe(403); expect(response?.headers.get("x-tftt-gate")).toBe("geo-block");
  });
  it("no visitor is refused by city, and no location lookup runs", async () => {
    mocks.resolveGeo.mockResolvedValue({ city: "Fulton", region: "KY", country: "US", geoSource: "test", provider: "test" });
    for (const path of ["/", "/view/test-publication/pdf"]) expect(await checkGeoBlock(request("", path))).toBeNull();
    expect(mocks.resolveGeo).not.toHaveBeenCalled();
  });
  it("admin and API paths remain reachable by non-enrolled VPN browsers", async () => {
    for (const path of ["/admin", "/api/trusted-vpn-browser"]) expect(await checkVpnBlock(request("", path))).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("visitor restrictions cannot be reactivated by a stored setting", () => {
  it.each([
    ["VPN", { vpn: true, confidence: 100 }, null],
    ["proxy", { proxy: true, confidence: 100 }, null],
    ["Tor", { tor: true, confidence: 100 }, null],
    ["iCloud Private Relay", { vpn: true, confidence: 100 }, { name: "iCloud Private Relay" }],
  ])("allows a detected %s visitor on pages and PDFs while the stored mode is block", async (_label, detections, operator) => {
    vi.stubGlobal("fetch", vi.fn(async (input: string) => {
      const ip = decodeURIComponent(new URL(input).pathname.split("/").pop() ?? "");
      return Response.json({ status: "ok", [ip]: { detections, operator, location: { city_name: "Fulton", region_name: "Kentucky", country_code: "US" } } });
    }));
    for (const path of ["/", "/archive", "/view/test-publication/pdf", "/view/test-publication/download"]) {
      const req = request("", path);
      expect(await checkVpnBlock(req)).toBeNull();
      expect(await checkGeoBlock(req)).toBeNull();
    }
    expect(mocks.notification).not.toHaveBeenCalled();
  });
  it("keeps both enforcement switches off and never yields a blocking mode", () => {
    expect(VPN_ENFORCEMENT_ENABLED).toBe(false);
    expect(CITY_BLOCKING_ENABLED).toBe(false);
    for (const mode of ["off", "monitor", "block"] as const) expect(effectiveVpnMode(mode)).not.toBe("block");
  });
  it("gives administrators no way to choose or save a block mode", () => {
    expect([...VPN_ADMIN_MODES]).toEqual(["off", "monitor"]);
    expect(vpnAdminModeSchema.safeParse("block").success).toBe(false);
    expect(displayedVpnMode("block")).toBe("monitor");
    for (const file of ["src/lib/vpn-mode.functions.ts", "src/components/admin/VpnTrackingSection.tsx"]) {
      expect(readFileSync(file, "utf8")).not.toMatch(/["']block["']/);
    }
  });
  it("has only the owner-authorized temporary mainland China rule in the first request gate", () => {
    const blocked = new Request("https://torahforthetable.com/", { headers: { "cf-ipcountry": "CN", "cf-connecting-ip": "198.51.100.7" } });
    expect(checkCountryBlock(blocked)?.status).toBe(403);
    for (const country of ["IN", "PK", "BD", "VN", "IL", "US", "HK", "TW", "MO", "XX", "T1"]) {
      const req = new Request("https://torahforthetable.com/", { headers: { accept: "text/html", "cf-ipcountry": country, "cf-connecting-ip": "198.51.100.7" } });
      expect(checkCountryBlock(req)).toBeNull();
    }
  });
});
