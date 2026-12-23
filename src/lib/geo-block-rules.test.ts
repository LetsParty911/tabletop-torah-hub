import { describe, it, expect } from "vitest";
import { isBlockedIp, shouldCheckBlockedIp, matchBlockedCity, BLOCKED_CITIES } from "./geo-block.server";

describe("exact IP block", () => {
  it("matches only the exact IP", () => {
    expect(isBlockedIp("12.75.139.6")).toBe(true);
    expect(isBlockedIp(" 12.75.139.6 ")).toBe(true);
    expect(isBlockedIp("12.75.139.60")).toBe(false);
    expect(isBlockedIp("12.75.139.7")).toBe(false);
    expect(isBlockedIp(null)).toBe(false);
  });
  it("covers pages, PDFs, downloads and APIs but not admin/server functions", () => {
    for (const p of ["/", "/view/x", "/view/x/pdf", "/view/x/download", "/api/track-view", "/r"]) {
      expect(shouldCheckBlockedIp(p)).toBe(true);
    }
    for (const p of ["/admin", "/admin-analytics", "/_serverFn/abc"]) {
      expect(shouldCheckBlockedIp(p)).toBe(false);
    }
  });
});

describe("Fulton, KY city rule", () => {
  it("blocks exact Fulton + Kentucky + US", () => {
    expect(matchBlockedCity({ city: "Fulton", region: "Kentucky", country: "US" })?.label).toBe("Fulton, KY");
    expect(matchBlockedCity({ city: "fulton", region: "KY", country: "us" })).not.toBeNull();
  });
  it("does not block other Kentucky cities or other Fultons", () => {
    expect(matchBlockedCity({ city: "Louisville", region: "Kentucky", country: "US" })).toBeNull();
    expect(matchBlockedCity({ city: "Fulton", region: "New York", country: "US" })).toBeNull();
    expect(matchBlockedCity({ city: "Fulton", region: "Kentucky", country: "CA" })).toBeNull();
  });
  it("has exactly the eleven retired reference rules, each a complete exact match", () => {
    expect(BLOCKED_CITIES).toHaveLength(11);
    for (const rule of BLOCKED_CITIES) {
      expect(rule.city).toBe(rule.city.trim().toLowerCase());
      expect(rule.regions.length).toBeGreaterThan(0);
      expect(rule.country).toMatch(/^[a-z]{2}$/);
      expect(matchBlockedCity({ city: rule.city, region: rule.regions[0] ?? "", country: rule.country })?.label).toBe(rule.label);
    }
    expect(new Set(BLOCKED_CITIES.map((rule) => rule.label)).size).toBe(11);
  });
});

describe("Flower Mound, TX city rule", () => {
  it("blocks exact Flower Mound + Texas + US, including TX abbreviation", () => {
    expect(matchBlockedCity({ city: "Flower Mound", region: "Texas", country: "US" })?.label).toBe("Flower Mound, TX");
    expect(matchBlockedCity({ city: "flower mound", region: "TX", country: "us" })?.label).toBe("Flower Mound, TX");
  });
  it("does not block neighboring cities or same city in another region or country", () => {
    expect(matchBlockedCity({ city: "Lewisville", region: "Texas", country: "US" })).toBeNull();
    expect(matchBlockedCity({ city: "Flower Mound", region: "NJ", country: "US" })).toBeNull();
    expect(matchBlockedCity({ city: "Flower Mound", region: "TX", country: "CA" })).toBeNull();
  });
});

describe("Langhorne, PA city rule", () => {
  it("blocks exact Langhorne, Pennsylvania, US, including abbreviation", () => {
    expect(matchBlockedCity({ city: "Langhorne", region: "Pennsylvania", country: "US" })?.label).toBe("Langhorne, PA");
    expect(matchBlockedCity({ city: "langhorne", region: "PA", country: "us" })?.label).toBe("Langhorne, PA");
  });
  it("does not block neighboring towns or other states", () => {
    expect(matchBlockedCity({ city: "Newtown", region: "PA", country: "US" })).toBeNull();
    expect(matchBlockedCity({ city: "Langhorne", region: "NJ", country: "US" })).toBeNull();
    expect(matchBlockedCity({ city: "Langhorne", region: "PA", country: "CA" })).toBeNull();
  });
});
