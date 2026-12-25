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
/** Menu entries for the homepage's saved features, reachable from any page. */
export const MY_TABLE_ANCHOR = "my-shabbos-table";
export const MY_FAVORITES_ANCHOR = "my-favorites";
export const PERSONAL_VIEW_REQUEST = "tftt:personal-view";
export type PersonalView = typeof MY_TABLE_ANCHOR | typeof MY_FAVORITES_ANCHOR;

export function personalViewFromHash(hash: string): PersonalView | null {
  const value = hash.replace(/^#/, "");
  return value === MY_TABLE_ANCHOR || value === MY_FAVORITES_ANCHOR ? value : null;
}

/** For a repeat tap on the homepage, where the address may not change. */
export function requestPersonalView(view: PersonalView): void {
  document.dispatchEvent(new CustomEvent(PERSONAL_VIEW_REQUEST, { detail: view }));
}
