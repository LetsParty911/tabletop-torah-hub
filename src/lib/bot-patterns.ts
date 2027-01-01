import { isInfrastructureOrganization, normalizeOrganization } from "./traffic-confidence";
import { isMalformedViewPath, isSitemapGluedViewPath } from "./malformed-view-path";

// P36 Bot control: reporting-only bot pattern labels.
//
// Every session that is NOT counted as a reader (and is not internal/test)
// gets one pattern label, so the admin dashboard can show which kind of robot
// traffic arrived each day. Labels never delete or rewrite rows, and apart
// from the two rules marked "counts" below they never change whether a session
// is counted: that decision stays in traffic-confidence.ts.
//
// Patterns come from the 14-day read-only review of Dec 18 - Jan 1 (P36 step 1).
// No country, city or provider is excluded by name.

export type BotPattern =
  | "malformed_view_path"
  | "cloudflare_chrome152_group"
  | "quick_click_no_signal"
  | "declared_agent"
  | "home_pdf_landing"
  | "cloud_network"
  | "other_unqualified";

export const BOT_PATTERNS: readonly BotPattern[] = [
  "malformed_view_path",
  "cloudflare_chrome152_group",
  "quick_click_no_signal",
  "declared_agent",
  "home_pdf_landing",
  "cloud_network",
  "other_unqualified",
];

export const BOT_PATTERN_LABELS: Record<BotPattern, string> = {
  malformed_view_path: "Broken publication addresses (sitemap crawler)",
  cloudflare_chrome152_group: "Cloudflare robot group (Windows Chrome 152)",
  quick_click_no_signal: "Quick clicks with no human signal",
  declared_agent: "Declared robots and assistants",
  home_pdf_landing: "0-second PDF landings (home connections)",
  cloud_network: "Cloud and datacenter networks",
  other_unqualified: "Other set-aside sessions",
};

export const BOT_PATTERN_EXPLANATIONS: Record<BotPattern, string> = {
  malformed_view_path:
    "Asks for a /view/ address that is not one publication id, e.g. the id with the sitemap's date, 'weekly' and priority glued on. No link on the site leads there.",
  cloudflare_chrome152_group:
    "One exact Windows Chrome 152 signature arriving through Cloudflare's network, with no referrer and no human signal.",
  quick_click_no_signal:
    "From a cloud or datacenter network: 2+ publication clicks or downloads in a visit of 5 seconds or less, or 5+ inside 10 seconds, with no human signal, heartbeat or scrolling.",
  declared_agent: "The browser names itself as a robot, crawler or assistant.",
  home_pdf_landing:
    "A desktop visit from an ordinary network that lands on a PDF page with no referrer and leaves within a second, without any action.",
  cloud_network: "Cloud hosting or security network without enough evidence of a reader.",
  other_unqualified: "Not counted as a reader, without matching a named pattern.",
};

/** The exact browser signature of the Cloudflare robot group seen Dec 18 - Jan 1. */
export const CHROME152_WINDOWS_UA =
  "mozilla/5.0 (windows nt 10.0; win64; x64) applewebkit/537.36 (khtml, like gecko) chrome/152.0.0.0 safari/537.36";

/** Click-burst cap: this many clicks inside the window, with no human evidence. */
export const QUICK_CLICK_BURST_COUNT = 5;
export const QUICK_CLICK_BURST_WINDOW_MS = 10_000;
/** A first action this soon after arriving, with no human evidence. */
export const QUICK_CLICK_MAX_SESSION_MS = 5_000;

// "(?<!cu)" keeps CUBOT-brand Android phones from reading as robots.
const DECLARED_AGENT_UA =
  /(?<!cu)bot\b|crawler|spider|crawling|headless|puppeteer|playwright|python-requests|python-urllib|curl\/|wget\/|go-http-client|okhttp|claude|chatgpt|perplexity|anthropic|bytespider|petalbot/i;

export function isDeclaredAgent(userAgent: string | null | undefined): boolean {
  return typeof userAgent === "string" && DECLARED_AGENT_UA.test(userAgent);
}

/**
 * Cloud and datacenter networks for the bot patterns: the shared
 * infrastructure list plus the clouds seen in the Dec 2026 robot waves
 * (Tencent, Huawei Cloud, Alibaba, and other hosting companies).
 */
const EXTRA_CLOUD_NETWORKS =
  /tencent|huawei cloud|huawei clouds|alibaba|aliyun|baidu|ucloud|kingsoft cloud|vultr|choopa|linode|m247|datacamp|contabo|scaleway|hostinger|ionos/;

export function isCloudNetwork(org: string | null | undefined): boolean {
  return isInfrastructureOrganization(org) || EXTRA_CLOUD_NETWORKS.test(normalizeOrganization(org));
}

export function isChrome152WindowsSignature(userAgent: string | null | undefined): boolean {
  return typeof userAgent === "string" && userAgent.trim().toLowerCase() === CHROME152_WINDOWS_UA;
}

export function isPdfLandingPath(path: string | null | undefined): boolean {
  return typeof path === "string" && /^\/view\/[^/]+/.test(path.trim());
}

/** True when any rolling window (both ends included) holds the burst count. */
export function hasQuickClickBurst(times: number[]): boolean {
  const sorted = [...times].sort((a, b) => a - b);
  for (let i = QUICK_CLICK_BURST_COUNT - 1; i < sorted.length; i += 1) {
    if (sorted[i]! - sorted[i - QUICK_CLICK_BURST_COUNT + 1]! <= QUICK_CLICK_BURST_WINDOW_MS)
      return true;
  }
  return false;
}

export type BotPatternEvidence = {
  userAgent: string | null;
  organizationIsCloudflare: boolean;
  /** Cloud or datacenter network (isCloudNetwork). */
  infrastructureNetwork: boolean;
  /** Cloudflare or Fastly privacy relay (e.g. iCloud Private Relay) that carries ordinary phone browsing. */
  privacyRelay: boolean;
  referrerHost: string | null;
  landingPath: string | null;
  device: string;
  humanSignal: boolean;
  heartbeats: number;
  scrollSignals: number;
  meaningfulIntent: boolean;
  pageviews: number;
  distinctPagePaths: number;
  /** Times of publication clicks and downloads. */
  clickTimes: number[];
  firstAt: number;
  durationMs: number;
  /** Every page path of the visit (landing included). */
  pagePaths?: readonly string[];
};

/**
 * Counts (P36b): a visit to a broken /view/ address. The sitemap-glued form
 * (id + date + "weekly" + priority) is a robot whatever else it does; any
 * other broken /view/ address counts as a robot only without a human signal.
 */
export function isMalformedViewVisit(e: BotPatternEvidence): boolean {
  const paths = [e.landingPath, ...(e.pagePaths ?? [])];
  if (paths.some((p) => isSitemapGluedViewPath(p))) return true;
  return !e.humanSignal && paths.some((p) => isMalformedViewPath(p));
}

/**
 * Counts: the Cloudflare robot group signature. Exact browser string, Cloudflare
 * network, no referrer and no human signal, all together. (Dec 18 - Jan 1:
 * 1,378 sessions, not one with a referrer or a human signal.)
 */
export function isCloudflareChrome152Group(e: BotPatternEvidence): boolean {
  return (
    e.organizationIsCloudflare &&
    isChrome152WindowsSignature(e.userAgent) &&
    !e.referrerHost &&
    !e.humanSignal
  );
}

/**
 * Counts: quick clicks from a cloud or datacenter network (privacy relays
 * excepted) with no human evidence at all (no human signal, no heartbeat, no
 * scrolling). Either 2+ clicks in a visit of 5 seconds or less on at most two
 * pages, or 5+ clicks inside 10 seconds.
 */
export function isQuickClickNoSignal(e: BotPatternEvidence): boolean {
  // Only on a cloud or datacenter network (not a privacy relay): the existing
  // policy keeps fast readers on home and phone networks counted.
  if (!e.infrastructureNetwork || e.privacyRelay) return false;
  if (!e.meaningfulIntent || e.humanSignal || e.heartbeats > 0 || e.scrollSignals > 0) return false;
  if (e.clickTimes.length === 0) return false;
  // A single click is not enough: one fast click can be a real reader who
  // knew what they wanted. Two or more inside a short visit is the pattern.
  const shortVisit =
    e.clickTimes.length >= 2 &&
    e.durationMs <= QUICK_CLICK_MAX_SESSION_MS &&
    e.distinctPagePaths <= 2;
  return shortVisit || hasQuickClickBurst(e.clickTimes);
}

function isHomePdfLanding(e: BotPatternEvidence): boolean {
  return (
    e.device === "desktop" &&
    !e.infrastructureNetwork &&
    !e.referrerHost &&
    isPdfLandingPath(e.landingPath) &&
    e.durationMs <= 1_000 &&
    e.pageviews <= 1 &&
    !e.humanSignal &&
    !e.meaningfulIntent
  );
}

/** One label per set-aside session; first match wins. */
export function labelBotPattern(e: BotPatternEvidence): BotPattern {
  if (isMalformedViewVisit(e)) return "malformed_view_path";
  if (isCloudflareChrome152Group(e)) return "cloudflare_chrome152_group";
  if (isQuickClickNoSignal(e)) return "quick_click_no_signal";
  if (isDeclaredAgent(e.userAgent)) return "declared_agent";
  if (isHomePdfLanding(e)) return "home_pdf_landing";
  if (e.infrastructureNetwork) return "cloud_network";
  return "other_unqualified";
}

export type BotPatternCounts = Record<BotPattern, number>;

export function emptyBotPatternCounts(): BotPatternCounts {
  return Object.fromEntries(BOT_PATTERNS.map((p) => [p, 0])) as BotPatternCounts;
}

export type BotPatternDay = { day: string; total: number; counts: BotPatternCounts };

const NY_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** New York calendar day (YYYY-MM-DD) of a timestamp. */
export function newYorkDay(ms: number): string {
  return NY_DAY.format(new Date(ms));
}

/** Set-aside sessions per New York day and pattern, newest day first. */
export function summarizeBotPatternsByDay(
  sessions: Array<{ firstAt: number; pattern: BotPattern }>,
): BotPatternDay[] {
  const days = new Map<string, BotPatternDay>();
  for (const s of sessions) {
    if (!s.firstAt) continue;
    const day = newYorkDay(s.firstAt);
    const entry = days.get(day) ?? { day, total: 0, counts: emptyBotPatternCounts() };
    entry.counts[s.pattern] += 1;
    entry.total += 1;
    days.set(day, entry);
  }
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
}
