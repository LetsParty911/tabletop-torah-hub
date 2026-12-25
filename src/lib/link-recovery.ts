/**
 * Counts readers who arrived through a repaired link. The redirect sets a
 * two-minute flag holding only the kind of repair (no identifier); the page
 * that loads in a real browser records it once and removes it. Link scanners
 * that follow redirects without running the page are therefore never counted.
 */
const NAME = "tftt_lr";
export type RecoveryKind = "short_link" | "page";

export function recoveryCookie(kind: RecoveryKind, secure: boolean): string {
  return `${NAME}=${kind}; Path=/; Max-Age=120; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export function takeRecoveryMarker(): RecoveryKind | null {
  try {
    const match = document.cookie.match(/(?:^|;\s*)tftt_lr=(short_link|page)(?:;|$)/);
    if (!match) return null;
    document.cookie = `${NAME}=; Path=/; Max-Age=0`;
    return match[1] as RecoveryKind;
  } catch {
    return null;
  }
}
