import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getLegacyPublicRedirect, LEGACY_SENDER_TARGET } from "./legacy-public-redirects";
import { K_REDIRECT_TARGET } from "./k-redirect";
import { getSenderNetRedirectTarget } from "./sender-net-redirects";

const origin = "https://torahforthetable.com";

describe("legacy public redirects", () => {
  it.each(["/k", "/K", "/k/", "/K*", "/k%2A"])("recovers OurKehilla %s", (path) => {
    expect(getLegacyPublicRedirect(origin + path + "?utm_source=wrong")).toEqual({
      status: 302, location: K_REDIRECT_TARGET,
    });
  });
  it("keeps the original Sender.net campaign destination", () => {
    expect(getLegacyPublicRedirect(origin + "/sn")).toEqual({ status: 302, location: LEGACY_SENDER_TARGET });
    const config = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"));
    expect(config.redirects.find((r: { source: string }) => r.source === "/sn").destination).toBe(LEGACY_SENDER_TARGET);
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
    const source = readFileSync(new URL("../start.ts", import.meta.url), "utf8");
    expect(source).toContain("countryGate, dotOrgRedirect, legacyPublicLinks, senderNetShortLinks, vpnGate");
    expect(source).toContain("getLegacyPublicRedirect(request.url, request.method)");
  });
});
