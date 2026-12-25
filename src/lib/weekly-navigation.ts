export const WEEKLY_COLLECTION_ANCHOR = "this-weeks-collection";
export const WEEKLY_COLLECTION_REQUEST = "tftt:weekly-collection";

export function requestWeeklyCollection(): void {
  document.dispatchEvent(new Event(WEEKLY_COLLECTION_REQUEST));
}

export function isWeeklyCollectionHash(hash: string): boolean {
  return hash.replace(/^#/, "") === WEEKLY_COLLECTION_ANCHOR;
}

/**
 * Called after React commits the expanded choices, never before they exist.
 * With a publication ID, a returning reader lands on the card they opened.
 */
export function scrollToWeeklyCollection(resourceId?: string | null): void {
  const section = document.getElementById(WEEKLY_COLLECTION_ANCHOR);
  if (!section) return;
  const card = resourceId
    ? Array.from(section.querySelectorAll<HTMLElement>("[data-resource-id]")).find(el => el.dataset.resourceId === resourceId)
    : undefined;
  (card ?? section).scrollIntoView?.({
    block: card ? "center" : "start",
    behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "auto" : "smooth",
  });
  section.focus({ preventScroll: true });
}
