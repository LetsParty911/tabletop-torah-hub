import { describe, expect, it } from "vitest";
import { currentOriginalBundles, originalBundleFilename, originalBundlePageCount, originalBundlePrepareLabel, type OriginalBundleResource } from "@/lib/original-bundles";
import { ORIGINAL_PROMOTION_SERIES as PROMOTION_CATALOG } from "@/lib/originals-promotion";

// Retired bundle trial: fixtures keep the seven bundled series in their original order.
const ORIGINAL_PROMOTION_SERIES = ["qa", "stories", "margins", "ramban", "chizkuni", "medrash", "questions"].map(
  (key) => PROMOTION_CATALOG.find((series) => series.key === key)!,
);

const currentResources = ORIGINAL_PROMOTION_SERIES.map((series, index) => ({
  id: `current-${index}`,
  title: series.title,
  url: `https://example.test/current-${index}.pdf`,
  parsha_key: "vayetzei",
  publication_id: series.publicationId,
}));

function bundle(resources: readonly OriginalBundleResource[], key = "vayetzei", fallback = false) {
  return currentOriginalBundles(resources, key, fallback);
}

describe("currentOriginalBundles", () => {
  it("uses the approved three audiences and exact seven canonical series", () => {
    const result = bundle(currentResources);
    expect(result.map((item) => item.title)).toEqual(["Children's Bundle", "Family Bundle", "Deeper Learning Bundle"]);
    expect(result.map((item) => item.items.map(({ series }) => series.key))).toEqual([
      ["qa", "stories"],
      ["medrash", "questions"],
      ["margins", "ramban", "chizkuni"],
    ]);
    expect(result.every((item) => item.isComplete)).toBe(true);
    expect(result.map((item) => item.availableCount)).toEqual([2, 2, 3]);
  });

  it("marks partial availability without presenting the bundle as complete", () => {
    const result = bundle(currentResources.filter((resource) => resource.publication_id !== ORIGINAL_PROMOTION_SERIES[1]?.publicationId));
    expect(result[0]?.availableCount).toBe(1);
    expect(result[0]?.isComplete).toBe(false);
    expect(result[0]?.items[1]?.resource).toBeNull();
    expect(result[1]?.isComplete).toBe(true);
  });

  it("rejects historical or missing-week editions even when the series ID matches", () => {
    const historical = currentResources.map((resource) => ({ ...resource, parsha_key: "toldos" }));
    const result = bundle([...historical, { ...currentResources[0]!, parsha_key: null }]);
    expect(result.every((item) => item.availableCount === 0 && !item.isComplete)).toBe(true);
  });

  it("makes every bundle unavailable for a fallback collection", () => {
    const result = bundle(currentResources, "vayetzei", true);
    expect(result.every((item) => item.availableCount === 0 && !item.isComplete)).toBe(true);
  });

  it("matches reading keys consistently without matching by title", () => {
    const impostor = { ...currentResources[0]!, publication_id: null, title: ORIGINAL_PROMOTION_SERIES[0]!.title };
    const canonical = { ...currentResources[0]!, parsha_key: "Parshas Vayetzei" };
    const result = bundle([impostor, canonical], "Vayetzei");
    expect(result[0]?.items[0]?.resource?.id).toBe(canonical.id);
    expect(result[0]?.availableCount).toBe(1);
  });

  it("uses only complete and valid page-count metadata and computes the action label from the publication count", () => {
    const counted = currentResources.map(resource => ({ ...resource, page_count: 2 }));
    expect(bundle(counted).map(originalBundlePageCount)).toEqual([4, 4, 6]);
    expect(originalBundlePageCount(bundle(currentResources)[0]!)).toBeNull();
    expect(originalBundlePageCount(bundle(counted.slice(1))[0]!)).toBeNull();
    expect(originalBundlePrepareLabel(2)).toBe("Combine Both Publications into One PDF");
    expect(originalBundlePrepareLabel(3)).toBe("Combine All Three Publications into One PDF");
    expect(originalBundlePrepareLabel(4)).toBe("Combine 4 Publications into One PDF");
  });

  it("creates a clean descriptive PDF filename", () => {
    expect(originalBundleFilename(bundle(currentResources)[0]!, "Parshas Vayetzei 5787")).toBe("Childrens-Bundle-Parshas-Vayetzei-5787.pdf");
  });
});
