import { describe, expect, it } from "vitest";
import { claimJourneyStart } from "./use-homepage-section-impression";

function memory() {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };
}

describe("homepage journey start", () => {
  it("counts once per visit across reloads and again for a new visit", () => {
    const storage = memory();
    expect(claimJourneyStart("s1:homepage_journey_start:home", storage)).toBe(true);
    expect(claimJourneyStart("s1:homepage_journey_start:home", storage)).toBe(false);
    expect(claimJourneyStart("s2:homepage_journey_start:home", storage)).toBe(true);
  });
  it("keeps tracking when storage is unavailable", () => {
    expect(claimJourneyStart("s1", null)).toBe(true);
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => {} };
    expect(claimJourneyStart("s1", broken)).toBe(true);
  });
});
