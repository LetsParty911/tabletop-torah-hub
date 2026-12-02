import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Structural guards complement, rather than replace, real-browser zero-result tests.
describe("archive recovery affordances", () => {
  const route = readFileSync("src/routes/archive.tsx", "utf8");
  it("keeps filter controls mounted for a nonempty library even when results are empty", () => {
    expect(route).toContain('{archiveTotal > 0 && (');
    expect(route).not.toContain('{years.length > 0 && (');
    expect(route).not.toContain('.filter(({ audience, count }) => audience === "All" || count > 0)');
  });
  it("offers the same reset action directly in the no-match state", () => {
    const empty = route.slice(route.indexOf("No matches for these filters."), route.indexOf('id="archive-results"'));
    expect(empty).toContain("onClick={clearAllFilters}");
    expect(empty).toContain("Clear all filters");
    expect(route).toContain("navigate({ search: {} as never, resetScroll: false })");
  });
});
