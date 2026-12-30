import { describe, expect, it } from "vitest";
import { checkCountryBlock } from "./country-block.server";

describe("no country restriction for public visitors", () => {
  const countries = ["IN", "PK", "BD", "VN", "CN", "IL", "US", "GB", "TW", "HK", "RU", "IR", "", "XX", "T1", "ZZ", "in"];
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
  it.each(["47.253.4.207", "47.253.152.120", "140.143.132.23", "180.153.197.207", "222.141.5.6", "222.141.5.10", "222.141.5.63", "222.141.5.74"] )("denies %s on pages and APIs", (ip) => {
    for (const path of ["/", "/api/events", "/_serverFn/action", "/admin"]) {
      for (const method of ["GET", "HEAD", "POST"]) {
        const result = checkCountryBlock(new Request("https://example.test" + path, {
          method, headers: { "cf-connecting-ip": ip, "cf-ipcountry": "CN", "user-agent": "arbitrary browser" },
        }));
        expect(result?.status).toBe(403);
        expect(result?.headers.get("cache-control")).toContain("no-store");
      }
    }
  });
  it.each(["222.141.5.7", "222.141.5.11", "222.141.5.62", "222.141.5.75"])("allows adjacent address %s", (ip) => {
    expect(checkCountryBlock(new Request("https://example.test/", { headers: { "cf-connecting-ip": ip, "cf-ipcountry": "CN" } }))).toBeNull();
  });
  it("allows nearby addresses and ignores untrusted forwarded IP claims", () => {
    expect(checkCountryBlock(new Request("https://example.test/", { headers: {
      "cf-connecting-ip": "47.253.4.208", "cf-ipcountry": "US", "x-forwarded-for": "47.253.4.207",
    } }))).toBeNull();
  });
});
