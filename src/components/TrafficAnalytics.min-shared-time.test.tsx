// @vitest-environment jsdom
// Owner decision 29 Dec 2026: below 6 hours of shared time the collection screen says
// "Comparison not available" and shows no previous numbers.
import { describe, it, vi, expect, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";

const scenario: { traffic: unknown } = { traffic: null };
vi.mock("@/integrations/supabase/admin-analytics-canonical", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  adminCanonicalCollectionTraffic: vi.fn(async () => scenario.traffic),
}));

afterEach(() => cleanup());

describe("Collection performance: minimum shared time", () => {
  it("Yom Kippur 5787 vs Ha'azinu 5787: 'Comparison not available', no previous numbers", async () => {
    const canon = await import("@/integrations/supabase/admin-analytics-canonical");
    const { buildCollectionWindowsR3, matchedCollectionComparison } = await import("@/lib/collection-windows");
    const { default: TrafficAnalytics } = await import("@/components/TrafficAnalytics");
    const at = new Date("2026-09-24T00:00:00Z");
    const w = buildCollectionWindowsR3([
      { parsha_key: "Ha'azinu", created_at: "2026-09-17T04:02:46.665Z", jewish_year: 5787 },
      { parsha_key: "Yom Kippur", created_at: "2026-09-17T04:05:00.360Z", jewish_year: 5787 },
      { parsha_key: "Sukkos", created_at: "2026-09-23T22:03:02.445Z", jewish_year: 5787 },
    ], at);
    const i = w.findIndex((x) => x.parsha === "Yom Kippur");
    const m = matchedCollectionComparison(w, i, at);
    expect(m.available).toBe(false);
    const empty = canon.summarizeCanonical([]);
    scenario.traffic = {
      parshas: w.map((x) => x.parsha),
      collectionKeys: w.map((x) => x.key),
      selectedKey: w[i]!.key,
      comparisonBasis: { ...m },
      selectedParsha: "Yom Kippur",
      previousParsha: null,
      currentWindow: w[i],
      previousWindow: null,
      current: { ...empty, uniqueVisitors: 41, sessions: 57 },
      previous: empty,
      currentSubscribers: 4,
      previousSubscribers: 0,
      subscriberConversion: 4 / 41,
      previousSubscriberConversion: 0,
    };
    const { container } = render(<TrafficAnalytics accessToken="test-token-not-real" />);
    await waitFor(() => expect(screen.getAllByText(/collection\s+window/i).length).toBeGreaterThan(0));
    const text = container.textContent ?? "";
    expect(text).toContain("Comparison not available: less than 6 hours of shared time with Ha'azinu.");
    expect(text).not.toContain("No earlier collection to compare with");
    const previousLines = [...container.querySelectorAll("div")]
      .map((d) => d.textContent ?? "")
      .filter((t) => t.startsWith("Previous: "));
    expect(previousLines.length).toBe(6);
    for (const line of previousLines) expect(line).toBe("Previous: Comparison not available");
    expect(text).toContain("57 sessions now · comparison not available");
    expect(text).not.toMatch(/\b0 previous\b/);
  });
});
