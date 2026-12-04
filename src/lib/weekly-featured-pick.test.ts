import { describe, expect, it } from "vitest";
import { pickWeeklyOnePage } from "./weekly-featured-pick";

const row = (id: string, pageCount: number | null, slot: string | null = null) => ({
  id,
  page_count: pageCount,
  featured_slot: slot,
});

describe("weekly one-page featured pick", () => {
  it("uses an existing one-page editorial pick from the displayed collection", () => {
    expect(
      pickWeeklyOnePage([row("first", 1), row("chosen", 1, "quickest"), row("long", 4)])?.id,
    ).toBe("chosen");
  });

  it("falls back stably to the first available one-page selection", () => {
    const rows = [row("long", 2), row("one", 1), row("also-one", 1)];
    expect(pickWeeklyOnePage(rows)?.id).toBe("one");
    expect(pickWeeklyOnePage(rows)?.id).toBe("one");
  });

  it("changes only when the supplied weekly collection changes", () => {
    expect(pickWeeklyOnePage([row("next-week", 1)])?.id).toBe("next-week");
  });

  it("returns null for an empty collection or when no one-page selection exists", () => {
    expect(pickWeeklyOnePage([])).toBeNull();
    expect(pickWeeklyOnePage([row("unknown", null), row("long", 2)])).toBeNull();
  });
});
