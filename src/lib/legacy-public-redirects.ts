import { K_REDIRECT_TARGET } from "./k-redirect";

const SITE = "https://torahforthetable.com";
export const LEGACY_SENDER_TARGET =
  SITE + "/?utm_source=sender.net&utm_medium=email&utm_campaign=toldos_5787";

type LegacyRedirect = { status: 301 | 302; location: string };

export function getLegacyPublicRedirect(
  requestUrl: string,
  method = "GET",
): LegacyRedirect | undefined {
  if (method !== "GET" && method !== "HEAD") return undefined;
  const url = new URL(requestUrl);
  const path = url.pathname.replace(/\/$/, "").toLowerCase();

  if (path === "/k" || path === "/k*" || path === "/k%2a") {
    return { status: 302, location: K_REDIRECT_TARGET };
  }
  if (path === "/sn") {
    return { status: 302, location: LEGACY_SENDER_TARGET };
  }

  // One canonical search interface; no alternate results or arbitrary destinations.
  if (path === "/search") {
    const target = new URL("/archive", SITE);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
    if (q) target.searchParams.set("q", q);
    for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
      for (const value of url.searchParams.getAll(key)) target.searchParams.append(key, value);
    }
    return { status: 302, location: target.toString() };
  }

  const contentPath = path === "/your-toldos-page"
    ? "/parsha/toldos/5787"
    : path === "/vayetzei/parsha-q-a-1"
      ? "/view/72dd2c29-aa71-4341-8d32-2711b9a4f3a2"
      : undefined;
  if (!contentPath) return undefined;

  // Preserve campaign attribution only; never accept a redirect destination
  // or other arbitrary query value from the incoming link.
  const target = new URL(contentPath, SITE);
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
    for (const value of url.searchParams.getAll(key)) target.searchParams.append(key, value);
  }
  return { status: 301, location: target.toString() };
}
