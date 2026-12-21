import { describe, expect, it } from "vitest";
import { DISCOVERY_SERIES, pickDiscoveryIssue } from "./discovery-rotation";

const week = (parsha: string, year = 5787) => DISCOVERY_SERIES.map((publication_id, i) => ({ id: `item-${i}`, publication_id, parsha_key: parsha, jewish_year: year }));

describe("reviewed discovery rotation", () => {
  it("rotates by edition, not clicks or row order", () => {
    const rows = week("Vayigash");
    const pick = pickDiscoveryIssue(rows, "Vayigash", 5787);
    expect(pick).not.toBeNull();
    expect(pickDiscoveryIssue([...rows].reverse(), "Vayigash", 5787)).toEqual(pick);
    expect(pickDiscoveryIssue(week("Vayechi"), "Vayechi", 5787)?.publication_id).not.toBe(pick?.publication_id);
  });
  it("uses available canonical IDs only, even on a fallback edition", () => {
    const rows = week("Vayigash");
    expect(pickDiscoveryIssue([rows[1]!], "Vayigash", 5787)).toEqual(rows[1]);
    expect(pickDiscoveryIssue(rows, "Vayechi", 5787)).toBeNull();
    expect(pickDiscoveryIssue(rows, "Vayigash", 5786)).toBeNull();
    expect(pickDiscoveryIssue([{ ...rows[0]!, publication_id: null }], "Vayigash", 5787)).toBeNull();
    expect(pickDiscoveryIssue([], "Vayigash", 5787)).toBeNull();
  });
});
