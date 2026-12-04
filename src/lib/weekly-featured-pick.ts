export type WeeklyFeaturedCandidate = {
  id: string;
  page_count: number | null;
  featured_slot: string | null;
};

const EDITORIAL_PICK_SLOTS = new Set(["quickest", "featured", "weekly-pick", "weekly_pick"]);

/**
 * Pick one real, published one-page selection from the supplied displayed week.
 * An existing editorial slot wins; otherwise the server's stable collection
 * order supplies the fallback. No title, parsha, publication ID or prior week
 * is inferred here.
 */
export function pickWeeklyOnePage<T extends WeeklyFeaturedCandidate>(
  resources: readonly T[],
): T | null {
  const onePage = resources.filter((resource) => resource.page_count === 1);
  return (
    onePage.find((resource) =>
      EDITORIAL_PICK_SLOTS.has((resource.featured_slot ?? "").trim().toLowerCase()),
    ) ??
    onePage[0] ??
    null
  );
}
