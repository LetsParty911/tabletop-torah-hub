import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { getLegacyPublicRedirect, recoveredLinkKind, LEGACY_SENDER_TARGET } from "./legacy-public-redirects";
import { K_REDIRECT_TARGET } from "./k-redirect";
import { recoveryCookie, takeRecoveryMarker } from "./link-recovery";
import { getSenderNetRedirectTarget } from "./sender-net-redirects";
import { captureEventAttribution, captureFirstTouch, getFirstTouch, getSessionId } from "./first-party-analytics";

const origin = "https://torahforthetable.com";

describe("legacy public redirects", () => {
  it.each([
    ["/beit", "beit_shemesh"],
    ["/rbsa", "rbs_aleph"],
    ["/rbsg", "rbs_gimmel"],
    ["/sunshine", "sunshine_magazine"],
    ["/shemeshlist", "shemeshlist"],
  ])("tracks Beit Shemesh outreach %s with a fixed source", (path, source) => {
    const destination = origin + "/?utm_source=" + source + "&utm_medium=referral&utm_campaign=beit_shemesh_outreach";
    for (const method of ["GET", "HEAD"]) {
      for (const variant of [path, path.toUpperCase(), path + "/", path.toUpperCase() + "/"]) {
        expect(getLegacyPublicRedirect(origin + variant + "?utm_source=wrong&utm_medium=wrong&utm_campaign=wrong&utm_content=wrong&utm_term=wrong&next=https://example.com&admin=1", method)).toEqual({
          status: 302, location: destination,
        });
      }
    }
    expect(getLegacyPublicRedirect(origin + path, "POST")).toBeUndefined();
    expect(getLegacyPublicRedirect(origin + path + "/extra")).toBeUndefined();
    const config = JSON.parse(readFileSync("vercel.json", "utf8"));
    // Vercel redirects append unmatched inbound query parameters. Keep these
    // aliases exclusively in request middleware so only fixed UTMs are emitted.
    expect(config.redirects.filter((r: { source: string }) => r.source === path)).toEqual([]);
  });
  it.each([
    ["/beit", "beit_shemesh"],
    ["/rbsa", "rbs_aleph"],
    ["/rbsg", "rbs_gimmel"],
    ["/sunshine", "sunshine_magazine"],
    ["/shemeshlist", "shemeshlist"],
  ])("retains campaign %s on a returning session and subsequent publication actions", (path, source) => {
    localStorage.clear();
    document.cookie = "tftt_vid=; Path=/; Max-Age=0";
    window.history.replaceState({}, "", "/");
    try {
      const first = captureFirstTouch("/");
      const session = getSessionId();
      const target = new URL(getLegacyPublicRedirect(origin + path)!.location);
      window.history.replaceState({}, "", target.pathname + target.search);
      const campaign = captureEventAttribution("/");
      expect(campaign).toMatchObject({
        utm_source: source,
        utm_medium: "referral",
        utm_campaign: "beit_shemesh_outreach",
        utm_content: null,
      });
      expect(getSessionId()).toBe(session);
      expect(getFirstTouch()?.utm_campaign).toBe(first.utm_campaign);
      window.history.replaceState({}, "", "/view/example");
      expect(captureEventAttribution("/view/example")).toMatchObject({
        utm_source: source,
        utm_medium: "referral",
        utm_campaign: "beit_shemesh_outreach",
      });
    } finally {
      localStorage.clear();
      document.cookie = "tftt_vid=; Path=/; Max-Age=0";
      window.history.replaceState({}, "", "/");
    }
  });
  it.each([
    ["/beit", "beit_shemesh"],
    ["/rbsa", "rbs_aleph"],
    ["/rbsg", "rbs_gimmel"],
    ["/sunshine", "sunshine_magazine"],
    ["/shemeshlist", "shemeshlist"],
  ])("recovers %s when a messaging app appends characters", (path, source) => {
    const expected = {
      status: 302,
      location: origin + "/?utm_source=" + source + "&utm_medium=referral&utm_campaign=beit_shemesh_outreach",
    };
    const suffixes = [
      ".", ",", "!", "?", ")", "*", "_", "~", "//", "%2A", "%20", ".%20",
      "\u200E", "\u200F", "\u2060", "\uFFFD", "\u200B", "\uFEFF", "\u00A0", "\u202C",
      "%E2%80%8E", "%e2%80%8f", "%E2%81%A0", "%EF%BF%BD", "*\u2060", ".\u200F", "/\u200E",
    ];
    for (const suffix of suffixes) {
      for (const method of ["GET", "HEAD"]) {
        expect(getLegacyPublicRedirect(origin + path + suffix, method), path + " + " + JSON.stringify(suffix)).toEqual(expected);
        expect(getLegacyPublicRedirect(origin + path.toUpperCase() + suffix, method)).toEqual(expected);
      }
      expect(getLegacyPublicRedirect(origin + path + suffix, "POST")).toBeUndefined();
    }
    // A stray question mark turns the rest into a query, which is ignored.
    expect(getLegacyPublicRedirect(origin + path + "?*&next=https://example.com")).toEqual(expected);
  });
  it("does not widen the outreach links beyond trailing junk", () => {
    for (const path of ["/beitx", "/beit-shemesh", "/beit/extra", "/beit./extra", "/x/beit", "/*beit", "/beit%2Fadmin", "/be.it", "/", "/.", "/*"]) {
      expect(getLegacyPublicRedirect(origin + path), path).toBeUndefined();
    }
    // Other pages are untouched by the suffix rule.
    expect(getLegacyPublicRedirect(origin + "/archive.")).toBeUndefined();
    // /sn now gets the same cleanup as every other short link (see below).
  });
  it("sends a bare parsha name to its parsha page and nothing else", () => {
    expect(getLegacyPublicRedirect(origin + "/vayechi")).toEqual({ status: 302, location: origin + "/parsha/vayechi" });
    expect(getLegacyPublicRedirect(origin + "/Lech-Lecha/?utm_source=x&next=/admin")).toEqual({
      status: 302, location: origin + "/parsha/lech-lecha?utm_source=x",
    });
    for (const path of ["/pesach", "/vayechi/5787", "/vayechix", "/about", "/archive", "/originals", "/parsha/vayechi"]) {
      expect(getLegacyPublicRedirect(origin + path), path).toBeUndefined();
    }
    expect(getLegacyPublicRedirect(origin + "/vayechi", "POST")).toBeUndefined();
  });
  it("keeps referral and campaign labels on a bare parsha link", () => {
    expect(getLegacyPublicRedirect(
      origin + "/vayechi?fbclid=IwAR0abc_123-x&ref=shul-bulletin&utm_source=facebook&utm_medium=social&utm_campaign=vayechi&utm_content=a&utm_term=b&utm_id=7&gclid=g1&msclkid=m1",
    )).toEqual({
      status: 302,
      location: origin + "/parsha/vayechi?utm_source=facebook&utm_medium=social&utm_campaign=vayechi&utm_content=a&utm_term=b&utm_id=7&ref=shul-bulletin&fbclid=IwAR0abc_123-x&gclid=g1&msclkid=m1",
    });
    // Destinations, admin flags and unknown keys never pass through.
    expect(getLegacyPublicRedirect(
      origin + "/shemos?ref=friend&next=https://example.com&redirect=/admin&admin=1&q=x&fbclid=",
    )).toEqual({ status: 302, location: origin + "/parsha/shemos?ref=friend" });
    // An oversized value is dropped rather than forwarded.
    expect(getLegacyPublicRedirect(origin + "/shemos?ref=" + "a".repeat(301))).toEqual({
      status: 302, location: origin + "/parsha/shemos",
    });
    // The fixed outreach links keep emitting only their own labels.
    expect(getLegacyPublicRedirect(origin + "/beit?ref=x&fbclid=y")).toEqual({
      status: 302,
      location: origin + "/?utm_source=beit_shemesh&utm_medium=referral&utm_campaign=beit_shemesh_outreach",
    });
  });
  it("does not create the rejected /bs redirect", () => {
    expect(getLegacyPublicRedirect(origin + "/bs")).toBeUndefined();
    const config = JSON.parse(readFileSync("vercel.json", "utf8"));
    expect(config.redirects.some((r: { source: string }) => r.source === "/bs")).toBe(false);
  });

  it.each(["/k", "/K", "/k/", "/K*", "/k%2A"])("recovers OurKehilla %s", (path) => {
    expect(getLegacyPublicRedirect(origin + path + "?utm_source=wrong")).toEqual({
      status: 302, location: K_REDIRECT_TARGET,
    });
  });
  it.each(["/k\u2060", "/k\uFFFD", "/k\u2060\uFFFD", "/K%E2%81%A0%EF%BF%BD/"])(
    "recovers the OurKehilla link %s without forwarding query overrides", (path) => {
      for (const method of ["GET", "HEAD"]) {
        expect(getLegacyPublicRedirect(origin + path + "?utm_source=wrong&next=/admin", method))
          .toEqual({ status: 302, location: K_REDIRECT_TARGET });
      }
      expect(getLegacyPublicRedirect(origin + path, "POST")).toBeUndefined();
    },
  );
  it.each(["/keep", "/k\u2060more", "/k%2Fadmin", "/k%EF%BF%BD/file", "/k%E2%81", "/k%25E2%2581%25A0"])(
    "leaves unrelated paths alone: %s", (path) => {
      expect(getLegacyPublicRedirect(origin + path)).toBeUndefined();
    },
  );
  it("attributes the Miketz and Zos Chanukah OurKehilla campaign independently", () => {
    const destination = "https://torahforthetable.com/?utm_source=ourkehilla&utm_medium=referral&utm_campaign=miketz_zos_chanukah_5787";
    for (const method of ["GET", "HEAD"]) {
      for (const path of ["/k-miketz-5787", "/K-MIKETZ-5787", "/k-miketz-5787/"]) {
        expect(getLegacyPublicRedirect(origin + path + "?utm_source=sender.net&utm_campaign=toldos_5787&next=https://example.com", method)).toEqual({ status: 302, location: destination });
      }
    }
    expect(getLegacyPublicRedirect(origin + "/k-miketz-5787", "POST")).toBeUndefined();
    expect(getLegacyPublicRedirect(origin + "/k-miketz-5787/extra")).toBeUndefined();
    expect(getLegacyPublicRedirect(origin + "/k")).toEqual({ status: 302, location: K_REDIRECT_TARGET });
  });
  it("attributes the Miketz and Zos Chanukah email without changing earlier campaigns", () => {
    const destination = "https://torahforthetable.com/?utm_source=sender.net&utm_medium=email&utm_campaign=miketz_zos_chanukah_5787";
    for (const method of ["GET", "HEAD"]) {
      for (const path of ["/sn-miketz-5787", "/SN-MIKETZ-5787", "/sn-miketz-5787/"]) {
        expect(getLegacyPublicRedirect(origin + path + "?utm_campaign=toldos_5787&next=https://example.com", method)).toEqual({ status: 302, location: destination });
      }
    }
    expect(getLegacyPublicRedirect(origin + "/sn-miketz-5787", "POST")).toBeUndefined();
    expect(getLegacyPublicRedirect(origin + "/sn-miketz-5787/extra")).toBeUndefined();
    const config = JSON.parse(readFileSync("vercel.json", "utf8"));
    expect(config.redirects.some((r: { source: string }) => r.source === "/sn-miketz-5787")).toBe(false);
  });
  it("keeps the original Sender.net campaign destination", () => {
    expect(getLegacyPublicRedirect(origin + "/sn")).toEqual({ status: 302, location: LEGACY_SENDER_TARGET });
    const config = JSON.parse(readFileSync("vercel.json", "utf8"));
    expect(config.redirects.find((r: { source: string }) => r.source === "/sn").destination).toBe(LEGACY_SENDER_TARGET);
  });
  it("recovers /search using the canonical archive without accepting a redirect destination", () => {
    expect(getLegacyPublicRedirect(origin + "/search?q=Yosef%20and%20Chanukah&utm_source=email&next=https://example.com")).toEqual({
      status: 302, location: origin + "/archive?q=Yosef+and+Chanukah&utm_source=email",
    });
    expect(getLegacyPublicRedirect(origin + "/search", "HEAD")).toEqual({ status: 302, location: origin + "/archive" });
    expect(getLegacyPublicRedirect(origin + "/search?q=x", "POST")).toBeUndefined();
    const long = getLegacyPublicRedirect(origin + "/search?q=" + "a".repeat(150));
    expect(new URL(long!.location).searchParams.get("q")).toHaveLength(100);
  });
  it("restores the Toldos collection and attribution without unsafe query parameters", () => {
    const result = getLegacyPublicRedirect(origin + "/YOUR-TOLDOS-PAGE?utm_source=sender.net&utm_medium=email&utm_campaign=toldos_5787&next=https://example.com");
    expect(result).toEqual({
      status: 301, location: origin + "/parsha/toldos/5787?utm_source=sender.net&utm_medium=email&utm_campaign=toldos_5787",
    });
  });
  it("restores the published Vayetzei edition", () => {
    expect(getLegacyPublicRedirect(origin + "/vayetzei/parsha-q-a-1", "HEAD")).toEqual({
      status: 301, location: origin + "/view/72dd2c29-aa71-4341-8d32-2711b9a4f3a2",
    });
  });
  it.each([
    "/pdf/TorahForTheTable-Vayeishev-5787-ParshaInPictures.pdf",
    "/pdf/torahforthetable-vayeishev-5787-the-parsha-in-pictures.pdf",
    "/PDF/TORAHFORTHETABLE-VAYEISHEV-5787-PARSHAINPICTURES.PDF",
    "/pdf/torahforthetable-vayeishev-5787-the-parsha-in-pictures.pdf/",
  ])("recovers the Vayeishev Illustrated Parsha PDF %s", (path) => {
    for (const method of ["GET", "HEAD"]) {
      expect(getLegacyPublicRedirect(origin + path, method)).toEqual({
        status: 301,
        location: origin + "/view/7ac5f882-6cf4-42ad-bab8-41fb28a59352/pdf",
      });
    }
    expect(getLegacyPublicRedirect(origin + path, "POST")).toBeUndefined();
  });
  it("preserves attribution only on historical Illustrated Parsha PDF links", () => {
    const path = "/pdf/TorahForTheTable-Vayeishev-5787-ParshaInPictures.pdf";
    expect(getLegacyPublicRedirect(origin + path + "?utm_source=sender.net&utm_campaign=vayeishev_5787&admin=1&next=https://example.com")).toEqual({
      status: 301,
      location: origin + "/view/7ac5f882-6cf4-42ad-bab8-41fb28a59352/pdf?utm_source=sender.net&utm_campaign=vayeishev_5787",
    });
  });
  it.each([
    "/pdf/unknown.pdf",
    "/pdf/torahforthetable-vayeishev-5786-the-parsha-in-pictures.pdf",
    "/pdf/torahforthetable-vayishlach-5787-the-parsha-in-pictures.pdf",
    "/view/7ac5f882-6cf4-42ad-bab8-41fb28a59352/pdf",
  ])("does not redirect unrelated or canonical PDF URLs %s", (path) => {
    expect(getLegacyPublicRedirect(origin + path)).toBeUndefined();
  });
  it.each(["/", "/parsha", "/parsha/vayetzei", "/sn-family", "/sn-children", "/sn-deeper", "/sn-main", "/sn-footer", "/admin", "/k/other", "/unknown"])("does not intercept %s", (path) => {
    expect(getLegacyPublicRedirect(origin + path)).toBeUndefined();
  });
  it("does not redirect mutation requests or change Sender.net bundle paths", () => {
    expect(getLegacyPublicRedirect(origin + "/sn", "POST")).toBeUndefined();
    expect(getSenderNetRedirectTarget("/sn-family")).toContain("utm_content=family");
    expect(getSenderNetRedirectTarget("/sn-children")).toContain("utm_content=children");
    expect(getSenderNetRedirectTarget("/sn-deeper")).toContain("utm_content=deeper");
  });
  it("retains both request middleware handlers in their original order", () => {
    const source = readFileSync("src/start.ts", "utf8");
    expect(source).toContain("countryGate, dotOrgRedirect, legacyPublicLinks, senderNetShortLinks, junkPathGate, vpnGate");
    expect(source).toContain("getLegacyPublicRedirect(request.url, request.method)");
  });
});

describe("Mikeitz permanent URL aliases", () => {
  it.each(["miketz", "mikketz", "mikaitz"])("redirects %s to the established canonical URL", slug => {
    const url = origin + "/parsha/" + slug + "?utm_source=email&next=https://example.com";
    for (const method of ["GET", "HEAD"]) {
      expect(getLegacyPublicRedirect(url, method)).toEqual({ status: 301, location: origin + "/parsha/mikeitz?utm_source=email" });
    }
    expect(getLegacyPublicRedirect(url, "POST")).toBeUndefined();
  });
  it("does not redirect the canonical URL or invent collections", () => {
    expect(getLegacyPublicRedirect(origin + "/parsha/mikeitz")).toBeUndefined();
    expect(getLegacyPublicRedirect(origin + "/parsha/miketz/5787")).toBeUndefined();
    expect(getLegacyPublicRedirect(origin + "/parsha/unknown")).toBeUndefined();
  });
});

describe("a reader link missing its ID", () => {
  it("goes to the archive and keeps only campaign labels", () => {
    for (const path of ["/view", "/view/"]) {
      expect(getLegacyPublicRedirect(origin + path + "?utm_source=whatsapp&next=https://example.com")).toEqual({
        status: 302, location: origin + "/archive?utm_source=whatsapp",
      });
    }
    expect(getLegacyPublicRedirect(origin + "/view", "POST")).toBeUndefined();
  });

  it("leaves real reader pages and their PDF routes alone", () => {
    const id = "32a4de33-4e3e-49fe-b658-1db8410ae827";
    for (const path of ["/view/" + id, "/view/" + id + "/pdf", "/view/" + id + "/download", "/viewer"]) {
      expect(getLegacyPublicRedirect(origin + path), path).toBeUndefined();
    }
  });
});

describe("short links shared with punctuation", () => {
  const suffixes = ["*", ".", ",", "!", ")", "_", "%2A", "%E2%80%8F", "%E2%81%A0"];
  const codes = ["wa", "st", "l", "wap", "wam", "waz", "s", "j", "r", "aw", "ae", "sn-family", "sn-footer"];

  it.each(codes)("sends /%s with trailing junk to the clean short link", (code) => {
    for (const suffix of suffixes) {
      expect(getLegacyPublicRedirect(`https://torahforthetable.com/${code}${suffix}`)).toEqual({
        status: 302,
        location: `https://torahforthetable.com/${code}`,
      });
    }
  });

  it("leaves the clean links to their own handlers, so nothing loops", () => {
    for (const code of codes) {
      expect(getLegacyPublicRedirect(`https://torahforthetable.com/${code}`)).toBeUndefined();
      expect(getLegacyPublicRedirect(`https://torahforthetable.com/${code}/`)).toBeUndefined();
    }
  });

  it("keeps the fixed targets for /k and /sn with the same junk", () => {
    for (const suffix of ["", ".", "*", "%E2%81%A0"]) {
      expect(getLegacyPublicRedirect(`https://torahforthetable.com/k${suffix}`)?.location).toContain("utm_campaign=ourkehilla");
      expect(getLegacyPublicRedirect(`https://torahforthetable.com/sn${suffix}`)?.location).toContain("utm_campaign=toldos_5787");
    }
  });

  it("does not treat other addresses as short links", () => {
    for (const path of ["/wax", "/start.", "/about.", "/sn-other.", "/view."]) {
      expect(getLegacyPublicRedirect(`https://torahforthetable.com${path}`)).toBeUndefined();
    }
  });
});

describe("addresses damaged by unseen characters", () => {
  const origin = "https://torahforthetable.com";
  const id = "7ac5f882-6cf4-42ad-bab8-41fb28a59352";

  it.each(["/%E2%81%A0k", "/%E2%80%8Fk%E2%81%A0", "/k%C2%AD", "/k%E2%81%A0%EF%BF%BD"])("repairs %s", (path) => {
    expect(getLegacyPublicRedirect(origin + path)).toEqual({ status: 302, location: K_REDIRECT_TARGET });
    expect(recoveredLinkKind(origin + path)).toBe("short_link");
  });
  it.each([
    ["/view/" + id + "%E2%81%A0%EF%BF%BD", "/view/" + id],
    ["/view/" + id + "/pdf%E2%81%A0", "/view/" + id + "/pdf"],
    ["/parsha/vayechi%EF%BF%BD", "/parsha/vayechi"],
    ["/publication/parsha-puzzles%E2%80%8F", "/publication/parsha-puzzles"],
    ["/archive%E2%81%A0", "/archive"],
  ])("recovers the page %s, keeping only attribution", (path, clean) => {
    expect(getLegacyPublicRedirect(origin + path + "?utm_source=sender.net&next=https://example.com"))
      .toEqual({ status: 302, location: origin + clean + "?utm_source=sender.net" });
    expect(recoveredLinkKind(origin + path)).toBe("page");
    expect(getLegacyPublicRedirect(origin + path, "POST")).toBeUndefined();
    // The repaired address is not redirected again.
    expect(getLegacyPublicRedirect(origin + clean)).toBeUndefined();
  });
  it("repairs a damaged bare parsha name", () => {
    expect(getLegacyPublicRedirect(origin + "/vayechi%E2%81%A0")).toEqual({ status: 302, location: origin + "/parsha/vayechi" });
  });
  it.each(["/admin%E2%81%A0", "/api%E2%81%A0/events", "//example.org%E2%81%A0", "/%2F%2Fexample.org%E2%81%A0", "/view/not-an-id%E2%81%A0", "/archive.", "/k%E2%81%A0more"])(
    "does not redirect %s", (path) => {
      expect(getLegacyPublicRedirect(origin + path)).toBeUndefined();
    },
  );
  it("marks nothing for clean links", () => {
    for (const path of ["/k", "/K/", "/", "/archive", "/view/" + id]) expect(recoveredLinkKind(origin + path), path).toBeUndefined();
  });
  it("carries only the kind of repair to the page, once", () => {
    expect(recoveryCookie("page", true)).toBe("tftt_lr=page; Path=/; Max-Age=120; SameSite=Lax; Secure");
    const jar = { value: "other=1; tftt_lr=short_link" };
    vi.stubGlobal("document", {
      get cookie() { return jar.value; },
      set cookie(next: string) { if (next.startsWith("tftt_lr=;")) jar.value = "other=1"; },
    });
    try {
      expect(takeRecoveryMarker()).toBe("short_link");
      expect(takeRecoveryMarker()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
