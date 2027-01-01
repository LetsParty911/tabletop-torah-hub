import { describe, expect, it } from "vitest";
import {
  CHROME152_WINDOWS_UA,
  emptyBotPatternCounts,
  hasQuickClickBurst,
  isChrome152WindowsSignature,
  isCloudNetwork,
  isCloudflareChrome152Group,
  isDeclaredAgent,
  isMalformedViewVisit,
  isPdfLandingPath,
  isQuickClickNoSignal,
  labelBotPattern,
  newYorkDay,
  summarizeBotPatternsByDay,
  type BotPatternEvidence,
} from "./bot-patterns";

const CHROME152 =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";
const t0 = Date.parse("2026-12-29T15:00:00Z");

function evidence(extra: Partial<BotPatternEvidence> = {}): BotPatternEvidence {
  return {
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    organizationIsCloudflare: false,
    infrastructureNetwork: false,
    privacyRelay: false,
    referrerHost: null,
    landingPath: "/",
    device: "desktop",
    humanSignal: false,
    heartbeats: 0,
    scrollSignals: 0,
    meaningfulIntent: false,
    pageviews: 1,
    distinctPagePaths: 1,
    clickTimes: [],
    firstAt: t0,
    durationMs: 0,
    ...extra,
  };
}

describe("bot pattern helpers", () => {
  it("matches the exact Windows Chrome 152 string only", () => {
    expect(CHROME152_WINDOWS_UA).toBe(CHROME152.toLowerCase());
    expect(isChrome152WindowsSignature(CHROME152)).toBe(true);
    expect(isChrome152WindowsSignature(CHROME152.replace("152.0.0.0", "152.0.7000.12"))).toBe(
      false,
    );
    expect(isChrome152WindowsSignature(null)).toBe(false);
  });

  it("recognises PDF landing pages and declared agents", () => {
    expect(isPdfLandingPath("/view/abc-123")).toBe(true);
    expect(isPdfLandingPath("/view")).toBe(false);
    expect(isPdfLandingPath("/publication/x")).toBe(false);
    expect(isDeclaredAgent("Googlebot/2.1 (+http://www.google.com/bot.html)")).toBe(true);
    expect(isDeclaredAgent(CHROME152)).toBe(false);
  });

  it("finds 5 clicks inside 10 seconds, not 5 spread wider", () => {
    expect(hasQuickClickBurst([0, 2_000, 4_000, 6_000, 8_000].map((d) => t0 + d))).toBe(true);
    expect(hasQuickClickBurst([0, 3_000, 6_000, 9_000, 12_000].map((d) => t0 + d))).toBe(false);
    expect(hasQuickClickBurst([t0, t0 + 1])).toBe(false);
  });
});

describe("isCloudNetwork", () => {
  it("adds the clouds of the Dec 2026 waves to the shared list", () => {
    expect(isCloudNetwork("Shenzhen Tencent Computer Systems Company Limited")).toBe(true);
    expect(isCloudNetwork("HUAWEI CLOUDS")).toBe(true);
    expect(isCloudNetwork("Alibaba (US) Technology Co., Ltd.")).toBe(true);
    expect(isCloudNetwork("Google Cloud")).toBe(true);
    expect(isCloudNetwork("Comcast Cable Communications, LLC")).toBe(false);
    expect(isCloudNetwork("Hot-Net internet services Ltd.")).toBe(false);
    expect(isCloudNetwork(null)).toBe(false);
  });
});

describe("Cloudflare robot group", () => {
  const base = {
    userAgent: CHROME152,
    organizationIsCloudflare: true,
    infrastructureNetwork: true,
  };
  it("matches the signature on any landing page", () => {
    expect(
      isCloudflareChrome152Group(
        evidence({ ...base, landingPath: "/view/11111111-1111-4111-8111-111111111111" }),
      ),
    ).toBe(true);
    expect(isCloudflareChrome152Group(evidence({ ...base, landingPath: "/parsha/vayechi" }))).toBe(
      true,
    );
  });
  it("needs every part: Cloudflare, exact browser, no referrer, no human signal", () => {
    expect(isCloudflareChrome152Group(evidence({ ...base, organizationIsCloudflare: false }))).toBe(
      false,
    );
    expect(
      isCloudflareChrome152Group(evidence({ ...base, userAgent: "Mozilla/5.0 Chrome/131.0.0.0" })),
    ).toBe(false);
    expect(
      isCloudflareChrome152Group(evidence({ ...base, referrerHost: "chat.whatsapp.com" })),
    ).toBe(false);
    expect(isCloudflareChrome152Group(evidence({ ...base, humanSignal: true }))).toBe(false);
  });
});

describe("quick clicks with no signal", () => {
  const quick = {
    infrastructureNetwork: true,
    meaningfulIntent: true,
    clickTimes: [t0, t0 + 1_500],
    durationMs: 2_000,
  };
  it("matches two clicks in a visit of 5 seconds or less from a cloud network", () => {
    expect(isQuickClickNoSignal(evidence(quick))).toBe(true);
  });
  it("leaves fast readers on home, phone and privacy-relay networks alone", () => {
    expect(isQuickClickNoSignal(evidence({ ...quick, infrastructureNetwork: false }))).toBe(false);
    expect(isQuickClickNoSignal(evidence({ ...quick, privacyRelay: true }))).toBe(false);
  });
  it("does not match a single fast click (a reader who knew what they wanted)", () => {
    expect(isQuickClickNoSignal(evidence({ ...quick, clickTimes: [t0], durationMs: 0 }))).toBe(
      false,
    );
  });
  it("does not match when there is any human evidence", () => {
    expect(isQuickClickNoSignal(evidence({ ...quick, humanSignal: true }))).toBe(false);
    expect(isQuickClickNoSignal(evidence({ ...quick, heartbeats: 1 }))).toBe(false);
    expect(isQuickClickNoSignal(evidence({ ...quick, scrollSignals: 1 }))).toBe(false);
  });
  it("does not match a longer visit unless it holds a burst", () => {
    expect(isQuickClickNoSignal(evidence({ ...quick, durationMs: 60_000 }))).toBe(false);
    const burst = [0, 1_000, 2_000, 3_000, 4_000].map((d) => t0 + d);
    expect(
      isQuickClickNoSignal(
        evidence({ ...quick, clickTimes: burst, durationMs: 60_000, distinctPagePaths: 6 }),
      ),
    ).toBe(true);
  });
});

describe("labelBotPattern", () => {
  it("gives the first matching pattern", () => {
    expect(
      labelBotPattern(
        evidence({
          userAgent: CHROME152,
          organizationIsCloudflare: true,
          infrastructureNetwork: true,
        }),
      ),
    ).toBe("cloudflare_chrome152_group");
    expect(
      labelBotPattern(
        evidence({
          infrastructureNetwork: true,
          meaningfulIntent: true,
          clickTimes: [t0, t0 + 500],
          durationMs: 1_000,
        }),
      ),
    ).toBe("quick_click_no_signal");
    expect(labelBotPattern(evidence({ userAgent: "python-requests/2.31" }))).toBe("declared_agent");
    expect(
      labelBotPattern(evidence({ landingPath: "/view/11111111-1111-4111-8111-111111111111" })),
    ).toBe("home_pdf_landing");
    expect(labelBotPattern(evidence({ infrastructureNetwork: true }))).toBe("cloud_network");
    expect(labelBotPattern(evidence({ device: "mobile", landingPath: "/archive" }))).toBe(
      "other_unqualified",
    );
  });
});

describe("summarizeBotPatternsByDay", () => {
  it("groups by New York day, newest first", () => {
    // 03:00 UTC on Dec 30 is still Dec 29 in New York.
    const late = Date.parse("2026-12-30T03:00:00Z");
    expect(newYorkDay(late)).toBe("2026-12-29");
    const days = summarizeBotPatternsByDay([
      { firstAt: late, pattern: "cloud_network" },
      { firstAt: Date.parse("2026-12-29T15:00:00Z"), pattern: "cloudflare_chrome152_group" },
      { firstAt: Date.parse("2026-12-31T15:00:00Z"), pattern: "quick_click_no_signal" },
    ]);
    expect(days.map((d) => d.day)).toEqual(["2026-12-31", "2026-12-29"]);
    expect(days[1].total).toBe(2);
    expect(days[1].counts).toEqual({
      ...emptyBotPatternCounts(),
      cloud_network: 1,
      cloudflare_chrome152_group: 1,
    });
  });
});

describe("P36b malformed_view_path", () => {
  const ID = "f650a03e-fd8c-4731-b74e-72adcefa0877";
  it("labels a sitemap-glued landing even with a human signal", () => {
    const e = evidence({ landingPath: `/view/${ID}2026-09-03weekly0.6`, humanSignal: true });
    expect(isMalformedViewVisit(e)).toBe(true);
    expect(labelBotPattern(e)).toBe("malformed_view_path");
  });
  it("P36c: labels a no-date glued landing (/weekly1.0) even with a human signal", () => {
    const e = evidence({ landingPath: "/weekly1.0", humanSignal: true });
    expect(isMalformedViewVisit(e)).toBe(true);
    expect(labelBotPattern(e)).toBe("malformed_view_path");
  });
  it("labels a glued page later in the session", () => {
    expect(
      isMalformedViewVisit(evidence({ pagePaths: ["/", `/view/${ID}2026-09-03weekly0.6`] })),
    ).toBe(true);
  });
  it("labels other broken /view/ addresses only without a human signal", () => {
    expect(isMalformedViewVisit(evidence({ landingPath: "/view/nope" }))).toBe(true);
    expect(isMalformedViewVisit(evidence({ landingPath: "/view/nope", humanSignal: true }))).toBe(
      false,
    );
  });
  it("leaves a real publication visit alone", () => {
    const e = evidence({ landingPath: `/view/${ID}`, pagePaths: [`/view/${ID}/pdf`] });
    expect(isMalformedViewVisit(e)).toBe(false);
    expect(labelBotPattern(e)).not.toBe("malformed_view_path");
  });
});
