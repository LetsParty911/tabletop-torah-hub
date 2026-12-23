import { describe, it, expect } from "vitest";
import { blockedResponse, BLOCKED_CITIES, CITY_BLOCKING_ENABLED } from "./geo-block.server";

describe("blocked-city page", () => {
  it("is a 403 location notice, not a maintenance message", async () => {
    const res = blockedResponse();
    expect(res.status).toBe(403);
    const html = await res.text();
    expect(html).toContain("Not available from your location");
    expect(html).not.toMatch(/undergoing maintenance|Temporarily unavailable/i);
  });
  it("keeps the retired reference list unchanged and switched off", () => {
    expect(BLOCKED_CITIES.map((c) => c.label)).toEqual([
      "Ashburn, VA", "Hackensack, NJ", "Cranford, NJ", "Council Bluffs, IA", "Bayonne, NJ", "Carnegie, OK",
      "Blackburn, England", "The Dalles, OR", "Fulton, KY", "Langhorne, PA", "Flower Mound, TX",
    ]);
    expect(CITY_BLOCKING_ENABLED).toBe(false);
  });
});
