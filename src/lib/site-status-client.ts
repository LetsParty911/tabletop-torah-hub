/**
 * Browser-side memory of the site's open/maintenance answer (issue #313).
 *
 * Every client-side reload of the router, including the one that runs when a
 * phone wakes, asks the server again whether the site is open. A dropped or
 * unreadable answer is not news about the site: it must not replace a page the
 * reader is already looking at with the maintenance screen.
 *
 * The server still decides on every full page load, and still fails closed
 * there. Memory only: nothing is written to storage.
 */

/** `verified: false` means the server could not read the setting and is guessing. */
export type SiteStatus = { enabled: boolean; verified: boolean };

let known: boolean | null = null;

/** Accept only a real answer; a captive-portal or proxy page is a failure. */
export function readSiteStatus(value: unknown): SiteStatus {
  if (value && typeof value === "object" && typeof (value as SiteStatus).enabled === "boolean") {
    return { enabled: (value as SiteStatus).enabled, verified: (value as SiteStatus).verified !== false };
  }
  throw new TypeError("Malformed site status response");
}

/** No-op on the server, where one reader's answer must not serve another. */
export function rememberSiteStatus(enabled: unknown): void {
  if (typeof window === "undefined" || typeof enabled !== "boolean") return;
  known = enabled;
}

/** The last answer this tab received, or null when it has never had one. */
export function knownSiteStatus(): boolean | null {
  return typeof window === "undefined" ? null : known;
}

/** A guess never overrides an answer this tab already has. */
export function settleSiteStatus(status: SiteStatus): { enabled: boolean } {
  const previous = knownSiteStatus();
  if (!status.verified && previous !== null) return { enabled: previous };
  if (status.verified) rememberSiteStatus(status.enabled);
  return { enabled: status.enabled };
}

export function forgetSiteStatusForTests(): void {
  known = null;
}
