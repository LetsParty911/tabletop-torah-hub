import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getLegacyPublicRedirect, LEGACY_SENDER_TARGET } from "./legacy-public-redirects";
import { K_REDIRECT_TARGET } from "./k-redirect";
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
    expect(getLegacyPublicRedirect(origin + "/sn.")).toBeUndefined();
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
    expect(source).toContain("countryGate, dotOrgRedirect, legacyPublicLinks, senderNetShortLinks, vpnGate");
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

// Verify dedicated route handlers use the same fixed redirect as middleware.
import { outreachRouteOptions } from "./legacy-public-redirects.route";

describe("explicit outreach route fallbacks", () => {
  it.each(["/beit", "/rbsa", "/rbsg", "/sunshine", "/shemeshlist"] as const)("serves %s for GET and HEAD", (path) => {
    const options = outreachRouteOptions(path);
    for (const handler of [options.server.handlers.GET, options.server.handlers.HEAD]) {
      const response = handler();
      expect(response.status).toBe(302);
      expect(response.headers.get("Location")).toBe(getLegacyPublicRedirect(origin + path)!.location);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
    }
    expect(readFileSync("src/routes" + path + ".ts", "utf8")).toContain('createFileRoute("' + path + '")(outreachRouteOptions("' + path + '"))');
  });
});
