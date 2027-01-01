import { describe, expect, it } from "vitest";
import { briefInsightsWeekNote } from "./brief-insights-note";

describe("P40 Brief Insights week note", () => {
  it("points to this week's printable edition", () => {
    expect(briefInsightsWeekNote("Vayigash", 1, true)).toBe(
      "This week's Brief Insights for Vayigash are in the printable edition below. Insights from earlier weeks follow.",
    );
  });
  it("plural and no earlier weeks", () => {
    expect(briefInsightsWeekNote("Vayigash", 2, false)).toBe(
      "This week's Brief Insights for Vayigash are in the printable editions below.",
    );
  });
  it("never says nothing is available", () => {
    for (const n of [0, 1])
      for (const e of [true, false]) {
        expect(briefInsightsWeekNote("X", n, e).toLowerCase()).not.toContain("no online");
      }
    expect(briefInsightsWeekNote("X", 0, false)).toBe(
      "Every printable Brief Insights edition is in the archive.",
    );
  });
});
