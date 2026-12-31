import { K_REDIRECT_TARGET } from "./k-redirect";
import { PARSHIYOS } from "./parshiyos";
import { isYomTovReading, readingSlug } from "./reading-page";

const SITE = "https://torahforthetable.com";
export const LEGACY_SENDER_TARGET =
  SITE + "/?utm_source=sender.net&utm_medium=email&utm_campaign=toldos_5787";

// Permanent campaign labels; redirects stay temporary so destinations can be updated.
const BEIT_SHEMESH_SOURCES = new Map<string, string>([
  ["/beit", "beit_shemesh"],
  ["/rbsa", "rbs_aleph"],
  ["/rbsg", "rbs_gimmel"],
  ["/sunshine", "sunshine_magazine"],
  ["/shemeshlist", "shemeshlist"],
]);

// Readers type or share a parsha name on its own (/vayechi). Only exact names
// of weekly readings qualify, so no other address changes.
const BARE_PARSHA_SLUGS = new Set(
  PARSHIYOS.filter((name) => !isYomTovReading(name)).map(readingSlug),
);

type LegacyRedirect = { status: 301 | 302; location: string };

// Short links served elsewhere (routes and the Sender.net middleware). A copy
// with punctuation glued on is sent to the clean address, so that handler and
// its click record run once, exactly as for an untouched link.
const SHORT_LINK_PATHS = new Set([
  "/wa", "/st", "/l", "/wap", "/wam", "/waz", "/s", "/j", "/r", "/aw", "/ae", "/aisleone",
  "/sn-family", "/sn-children", "/sn-deeper", "/sn-main", "/sn-footer",
]);

// Referral and campaign labels a shared parsha link may legitimately carry:
// the campaign tags plus the click identifiers and "ref" label that social
// networks, ad platforms and partner sites add. Nothing else is forwarded, so
// a link can never smuggle a destination or an arbitrary value through.
export const SHARED_LINK_ATTRIBUTION_PARAMS: readonly string[] = [
  "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "utm_id",
  "ref", "fbclid", "gclid", "msclkid",
];
const ATTRIBUTION_VALUE_MAX = 300;

/** Copies only allowlisted attribution labels, in their incoming order per key. */
function copyAttributionParams(from: URL, to: URL): void {
  for (const key of SHARED_LINK_ATTRIBUTION_PARAMS) {
    for (const value of from.searchParams.getAll(key)) {
      if (value && value.length <= ATTRIBUTION_VALUE_MAX) to.searchParams.append(key, value);
    }
  }
}

// Messaging apps (WhatsApp bold/italic markers, sentence punctuation, invisible
// direction marks in Hebrew chats) glue extra characters onto a pasted link.
// The URL parser percent-encodes the invisible ones, so both forms are listed.
const SHARED_LINK_SUFFIX =
  /(?:[/*_~.,;:!?)\]>'"]|%(?:20|22|2a|5d|3e|60|c2%a0))+$/;

// Characters nobody can see (word joiner, zero-width and direction marks, soft
// hyphen) and the replacement character never belong in these addresses,
// wherever an email or chat tool happened to insert them.
const UNSEEN_CHARACTERS =
  /%(?:c2%ad|e2%80%8[b-f]|e2%80%a[a-e]|e2%81%a0|e2%81%a[6-9]|ef%bb%bf|ef%bf%bd)/g;

// Pages worth recovering when unseen characters are all that damaged the
// address. Each shape is same-site and cannot begin a protocol-relative URL.
const RECOVERABLE_PAGE =
  /^\/(?:view\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\/(?:pdf|download))?|(?:parsha|publication)\/[a-z0-9-]+(?:\/\d{4})?|archive|publications|originals|about|contact)$/;

function withoutUnseenCharacters(path: string): string {
  return path.replace(UNSEEN_CHARACTERS, "").replace(/\/$/, "");
}

/** Removes only trailing junk from an already lower-cased path; never touches the middle. */
export function stripSharedLinkSuffix(path: string): string {
  return path.replace(SHARED_LINK_SUFFIX, "");
}

export function getLegacyPublicRedirect(
  requestUrl: string,
  method = "GET",
): LegacyRedirect | undefined {
  if (method !== "GET" && method !== "HEAD") return undefined;
  const url = new URL(requestUrl);
  const requested = url.pathname.replace(/\/$/, "").toLowerCase();
  const path = withoutUnseenCharacters(requested);
  const damaged = path !== requested;

  const cleaned = stripSharedLinkSuffix(path);
  if (cleaned === "/k") {
    return { status: 302, location: K_REDIRECT_TARGET };
  }
  if (cleaned === "/amazing") {
    return { status: 302, location: SITE + "/?utm_source=amazing&utm_medium=referral&utm_campaign=amazing" };
  }
  if (cleaned === "/sn") {
    return { status: 302, location: LEGACY_SENDER_TARGET };
  }
  if ((damaged || cleaned !== path) && SHORT_LINK_PATHS.has(cleaned)) {
    return { status: 302, location: SITE + cleaned };
  }
  if (path === "/sn-miketz-5787") {
    return { status: 302, location: SITE + "/?utm_source=sender.net&utm_medium=email&utm_campaign=miketz_zos_chanukah_5787" };
  }
  if (path === "/k-miketz-5787") {
    return { status: 302, location: SITE + "/?utm_source=ourkehilla&utm_medium=referral&utm_campaign=miketz_zos_chanukah_5787" };
  }

  const outreachSource = BEIT_SHEMESH_SOURCES.get(cleaned);
  if (outreachSource) {
    return {
      status: 302,
      location: SITE + "/?utm_source=" + outreachSource + "&utm_medium=referral&utm_campaign=beit_shemesh_outreach",
    };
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

  // A reader link cut off before its ID. There is no edition to guess.
  if (path === "/view") {
    const target = new URL("/archive", SITE);
    copyAttributionParams(url, target);
    return { status: 302, location: target.toString() };
  }

  if (BARE_PARSHA_SLUGS.has(path.slice(1))) {
    const target = new URL("/parsha/" + path.slice(1), SITE);
    copyAttributionParams(url, target);
    return { status: 302, location: target.toString() };
  }

  // Recover the two observed historical filenames using the stable edition ID.
  // The canonical PDF endpoint resolves the current published storage object.
  const illustratedVayeishevPdf =
    path === "/pdf/torahforthetable-vayeishev-5787-parshainpictures.pdf" ||
    path === "/pdf/torahforthetable-vayeishev-5787-the-parsha-in-pictures.pdf";
  const contentPath = illustratedVayeishevPdf
    ? "/view/7ac5f882-6cf4-42ad-bab8-41fb28a59352/pdf"
    : path === "/your-toldos-page"
      ? "/parsha/toldos/5787"
      : path === "/vayetzei/parsha-q-a-1"
        ? "/view/72dd2c29-aa71-4341-8d32-2711b9a4f3a2"
        : ["/parsha/miketz", "/parsha/mikketz", "/parsha/mikaitz"].includes(path)
          ? "/parsha/mikeitz"
          : undefined;
  if (!contentPath) {
    if (!damaged || !RECOVERABLE_PAGE.test(path)) return undefined;
    const target = new URL(path, SITE);
    copyAttributionParams(url, target);
    return { status: 302, location: target.toString() };
  }

  // Preserve campaign attribution only; never accept a redirect destination
  // or other arbitrary query value from the incoming link.
  const target = new URL(contentPath, SITE);
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
    for (const value of url.searchParams.getAll(key)) target.searchParams.append(key, value);
  }
  return { status: 301, location: target.toString() };
}

/** Which kind of damaged address a redirect repaired, for counting; undefined for a clean one. */
export function recoveredLinkKind(requestUrl: string): "short_link" | "page" | undefined {
  const requested = new URL(requestUrl).pathname.replace(/\/$/, "").toLowerCase();
  const cleaned = stripSharedLinkSuffix(withoutUnseenCharacters(requested));
  if (cleaned === requested) return undefined;
  const short = cleaned === "/k" || cleaned === "/amazing" || cleaned === "/sn" || /^\/(?:sn|k)-miketz-5787$/.test(cleaned)
    || SHORT_LINK_PATHS.has(cleaned) || BEIT_SHEMESH_SOURCES.has(cleaned);
  return short ? "short_link" : "page";
}
