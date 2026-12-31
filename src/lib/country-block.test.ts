import { describe, expect, it, vi } from "vitest";
import { checkCountryBlock } from "./country-block.server";

describe("no country restriction except the owner-authorized temporary CN rule", () => {
  const countries = ["IN", "PK", "BD", "VN", "IL", "US", "GB", "TW", "HK", "RU", "IR", "", "XX", "T1", "ZZ", "in"];
  const paths = ["/", "/archive", "/view/id/pdf", "/view/id/download", "/view/id/print", "/api/events", "/_serverFn/action", "/beit"];
  it.each(countries)("allows every path and method from %j", (country) => {
    for (const path of paths) {
      for (const method of ["GET", "HEAD", "POST"]) {
        expect(checkCountryBlock(new Request(`https://example.test${path}`, {
          method, headers: { "cf-ipcountry": country, "cf-connecting-ip": "203.0.113.7", accept: "text/html" },
        }))).toBeNull();
      }
    }
  });

  it("allows a request with no location or address information at all", () => {
    expect(checkCountryBlock(new Request("https://example.test/"))).toBeNull();
    expect(checkCountryBlock(new Request("https://example.test/view/id/pdf", {
      headers: { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1" },
    }))).toBeNull();
  });
});

describe("temporary CN-only country restriction", () => {
  it.each(["CN", "cn", " CN "])("denies %j even without a client IP", (country) => {
    for (const path of ["/", "/originals", "/archive", "/admin", "/api/events", "/_serverFn/action", "/view/id/pdf", "/view/id/download", "/view/id/print", "/assets/app.js", "/robots.txt"]) {
      for (const method of ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
        const response = checkCountryBlock(new Request("https://example.test" + path, { method, headers: { "cf-ipcountry": country } }));
        expect(response?.status).toBe(403);
        expect(response?.headers.get("cache-control")).toContain("no-store");
      }
    }
  });
  it("does not mistake browser locale or untrusted country claims for edge CN", () => {
    expect(checkCountryBlock(new Request("https://example.test/", {
      headers: { "cf-ipcountry": "US", "accept-language": "zh-CN", "x-vercel-ip-country": "CN" },
    }))).toBeNull();
  });
});

describe("temporary SG-only country restriction", () => {
  it.each(["SG", "sg", " SG "])("denies %j even without a client IP", (country) => {
    for (const path of ["/", "/originals", "/archive", "/admin", "/api/events", "/_serverFn/action", "/view/id/pdf", "/view/id/download", "/view/id/print", "/assets/app.js", "/robots.txt"]) {
      for (const method of ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
        const response = checkCountryBlock(new Request("https://example.test" + path, { method, headers: { "cf-ipcountry": country } }));
        expect(response?.status).toBe(403);
        expect(response?.headers.get("cache-control")).toContain("no-store");
      }
    }
  });
  it("does not mistake browser locale or untrusted country claims for edge SG", () => {
    expect(checkCountryBlock(new Request("https://example.test/", {
      headers: { "cf-ipcountry": "US", "accept-language": "en-SG", "x-vercel-ip-country": "SG" },
    }))).toBeNull();
  });
  it("keeps every other country allowed while SG is denied", () => {
    for (const country of ["US", "IL", "GB", "CA", "AU", "HK", "TW", "MO", "XX", ""]) {
      expect(checkCountryBlock(new Request("https://example.test/", {
        headers: { "cf-ipcountry": country, "cf-connecting-ip": "203.0.113.7" },
      }))).toBeNull();
    }
  });
});

describe("abuse IP denial response", () => {
  const denied = (path: string, init: RequestInit = {}) => checkCountryBlock(new Request(`https://example.test${path}`, {
    ...init, headers: { "cf-connecting-ip": "47.253.4.207", accept: "text/html", ...(init.headers ?? {}) },
  }));
  it.each(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])("denies %s with non-cacheable, safe response", async (method) => {
    const response = denied("/", { method });
    expect(response?.status).toBe(403);
    expect(response?.headers.get("cache-control")).toContain("no-store");
    expect(response?.headers.get("cloudflare-cdn-cache-control")).toBe("no-store");
    expect(response?.headers.get("x-content-type-options")).toBe("nosniff");
    if (method === "HEAD") expect(await response?.text()).toBe("");
  });
  it.each(["/api/signup", "/api", "/_serverFn", "/_serverFn/action"])("returns JSON for %s", async (path) => {
    const response = denied(path);
    expect(response?.headers.get("content-type")).toContain("application/json");
    expect(await response?.json()).toEqual({ error: "Access unavailable" });
  });
  it.each(["/view/id/pdf", "/view/id/download", "/view/id/print", "/assets/book.pdf"])("never serves an HTML/PDF impostor for %s", (path) => {
    expect(denied(path, { headers: { accept: "text/html,application/pdf" } })?.headers.get("content-type")).toContain("text/plain");
  });
});

describe("early exact-IP abuse denial", () => {
  it.each(["47.253.4.207", "47.253.152.120", "140.143.132.23", "180.153.197.207", "222.141.5.6", "222.141.5.10", "222.141.5.63", "222.141.5.74", "1.92.199.47", "222.141.5.32", "222.141.5.56", "222.141.5.54", "222.141.5.64", "222.141.5.25", "222.141.5.61"] )("denies %s on pages and APIs", (ip) => {
    for (const path of ["/", "/api/events", "/_serverFn/action", "/view/id", "/view/id/pdf", "/admin"]) {
      for (const method of ["GET", "HEAD", "POST"]) {
        const result = checkCountryBlock(new Request("https://example.test" + path, {
          method, headers: { "cf-connecting-ip": ip, "cf-ipcountry": "US", "user-agent": "arbitrary browser" },
        }));
        expect(result?.status).toBe(403);
        expect(result?.headers.get("cache-control")).toContain("no-store");
      }
    }
  });
  it.each(["222.141.5.7", "222.141.5.11", "222.141.5.62", "222.141.5.75"])("allows adjacent address %s", (ip) => {
    expect(checkCountryBlock(new Request("https://example.test/", { headers: { "cf-connecting-ip": ip, "cf-ipcountry": "US" } }))).toBeNull();
  });
  it("allows nearby addresses and ignores untrusted forwarded IP claims", () => {
    expect(checkCountryBlock(new Request("https://example.test/", { headers: {
      "cf-connecting-ip": "47.253.4.208", "cf-ipcountry": "US", "x-forwarded-for": "47.253.4.207",
    } }))).toBeNull();
  });
});


describe("temporary exact-IP abuse denials", () => {
  const expiresAt = Date.parse("2027-01-01T23:25:00Z");
  const temporaryIPs = ["43.172.194.134", "43.172.195.66", "161.120.182.163", "161.120.184.251", "43.172.194.214", "43.172.194.248", "43.172.195.232", "43.172.196.108", "43.172.196.143", "43.172.196.34", "43.172.197.164", "43.172.197.32", "43.172.197.41", "43.172.198.154", "43.172.198.181", "43.172.198.252", "43.172.198.82", "43.173.174.73", "43.173.175.6", "43.173.176.10", "43.173.176.191", "43.173.177.188", "43.173.177.205", "43.173.178.106", "43.173.178.183", "43.173.179.178", "43.173.180.122", "43.173.180.250", "43.173.181.152", "43.173.182.90"];
  it.each(temporaryIPs)("denies %s before expiration, allows at and after expiration", async (ip) => {
    const now = vi.spyOn(Date, "now").mockReturnValue(expiresAt - 1);
    try {
      for (const path of ["/", "/api/events", "/_serverFn/action", "/view/id/pdf", "/admin"]) {
        for (const method of ["GET", "HEAD", "POST"]) {
          const req = new Request("https://example.test" + path, { method, headers: { "cf-connecting-ip": ip, "cf-ipcountry": "US" } });
          now.mockReturnValue(expiresAt - 1);
          const res = checkCountryBlock(req);
          expect(res?.status).toBe(403);
          expect(res?.headers.get("cache-control")).toContain("no-store");
          if (method === "HEAD") expect(await res?.text()).toBe("");
          now.mockReturnValue(expiresAt);
          expect(checkCountryBlock(req)).toBeNull();
          now.mockReturnValue(expiresAt + 1);
          expect(checkCountryBlock(req)).toBeNull();
        }
      }
    } finally { now.mockRestore(); }
  });
  it("allows unlisted nearby Tencent addresses and preserves permanent blocks after expiry", () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(expiresAt - 1);
    try {
      for (const ip of ["192.0.2.135", "43.172.194.135", "43.172.195.67", "43.172.194.215", "43.173.180.251", "161.120.182.164", "222.141.5.1", "222.141.5.11", "222.141.5.26", "222.141.5.62"]) {
        expect(checkCountryBlock(new Request("https://example.test/", {headers: {"cf-connecting-ip": ip, "cf-ipcountry": "US"}}))).toBeNull();
      }
      now.mockReturnValue(expiresAt + 1);
      for (const ip of ["1.92.199.47", "222.141.5.32", "222.141.5.56", "222.141.5.54", "222.141.5.64"]) {
        expect(checkCountryBlock(new Request("https://example.test/", {headers: {"cf-connecting-ip": ip}}))?.status).toBe(403);
      }
    } finally { now.mockRestore(); }
  });
});
