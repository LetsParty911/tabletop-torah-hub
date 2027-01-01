// @vitest-environment node
// P42: draft visitor-alert v12 — the Chrome 152 first-load fingerprint without the Miami pin.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  EXPECTED_USER_AGENT,
  isAutomationCluster,
  isDecemberAutomationCluster,
} from "../../../docs/visitor-alert-v12-draft/cluster";

const record = {
  session_id: "s1",
  city: "Miami",
  asn: 13335,
  as_organization: "Cloudflare, Inc.",
  source_group: "Direct",
};
const view = {
  ip_address: "104.28.0.1", // synthetic, inside the range the rule checks
  user_agent: EXPECTED_USER_AGENT.replace("Chrome/119.0.0.0", "Chrome/152.0.0.0"),
  accept_language: "en-US,en;q=0.9",
  referrer_host: null,
  utm_source: null,
  utm_medium: null,
  utm_campaign: null,
  sec_ch_ua: '"Not?A_Brand";v="24", "Chromium";v="152", "Google Chrome";v="152"',
  sec_ch_platform: '"Windows"',
  sec_ch_mobile: "?0",
};

describe("visitor-alert v12 draft: Chrome 152 fingerprint in any Cloudflare exit city", () => {
  it.each(["Miami", "South Fulton", "Newark", "Reston", "Amsterdam", "Flower Mound", "Montijo", null])(
    "suppresses the exact fingerprint from %s (the 8 v11 leaks replayed)",
    (city) => {
      expect(isDecemberAutomationCluster({ ...record, city }, view)).toBe(true);
    },
  );

  it.each([
    ["a home network", { asn: 7922, as_organization: "Comcast Cable Communications, LLC" }, {}],
    ["a Miami reader on Breezeline", { asn: 11776, as_organization: "Breezeline" }, {}],
    ["a campaign visit", { source_group: "Shul Poster" }, {}],
    ["an address outside the observed range", {}, { ip_address: "104.29.0.1" }],
    ["an Apple relay address", {}, { ip_address: "172.225.0.1" }],
    ["another browser version", {}, { user_agent: EXPECTED_USER_AGENT.replace("119.0.0.0", "153.0.0.0") }],
    ["a Mac", {}, { sec_ch_platform: '"macOS"' }],
    ["a referrer", {}, { referrer_host: "mail.google.com" }],
    ["campaign tags", {}, { utm_source: "ourkehilla" }],
    ["a phone", {}, { sec_ch_mobile: "?1" }],
    ["another language", {}, { accept_language: "he-IL,he;q=0.9" }],
    ["missing client hints", {}, { sec_ch_ua: null }],
  ])("keeps alerting for %s", (_label, r, v) => {
    expect(isDecemberAutomationCluster({ ...record, ...r }, { ...view, ...v })).toBe(false);
  });

  it("keeps the Chrome 119 daily grouping unchanged", () => {
    const v119 = { ...view, user_agent: EXPECTED_USER_AGENT, sec_ch_ua: null, sec_ch_platform: null, sec_ch_mobile: null };
    expect(isAutomationCluster(record, v119)).toBe(true);
    expect(isDecemberAutomationCluster(record, v119)).toBe(false);
  });

  it("changes only the city condition compared with live v11", () => {
    const strip = (s: string) => s.replace(/\/\*\*[\s\S]*?\*\/\n/g, "");
    const v11 = strip(readFileSync("docs/visitor-alert-live-v11/cluster.ts", "utf8"));
    const v12 = strip(readFileSync("docs/visitor-alert-v12-draft/cluster.ts", "utf8"));
    expect(v12).toBe(
      v11.replace(' || record.city?.trim().toLowerCase() !== "miami") return false;', ") return false;"),
    );
  });
});
