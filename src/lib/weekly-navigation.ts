export const WEEKLY_COLLECTION_ANCHOR = "this-weeks-collection";
export const WEEKLY_COLLECTION_REQUEST = "tftt:weekly-collection";

export function requestWeeklyCollection(): void {
  document.dispatchEvent(new Event(WEEKLY_COLLECTION_REQUEST));
}

export function isWeeklyCollectionHash(hash: string): boolean {
  return hash.replace(/^#/, "") === WEEKLY_COLLECTION_ANCHOR;
}

/** Called after React commits the expanded choices, never before they exist. */
export function scrollToWeeklyCollection(): void {
  const target = document.getElementById(WEEKLY_COLLECTION_ANCHOR);
  if (!target) return;
  target.scrollIntoView?.({
    block: "start",
    behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "auto" : "smooth",
  });
  target.focus({ preventScroll: true });
}
export const MY_TABLE_ANCHOR = "my-shabbos-table";
export const MY_FAVORITES_ANCHOR = "my-favorites";
export const SAVED_REQUEST = "tftt:saved";

export function requestSaved(anchor: string): void {
  document.dispatchEvent(new CustomEvent(SAVED_REQUEST, { detail: anchor }));
}
