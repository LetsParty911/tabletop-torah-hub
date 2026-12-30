// @vitest-environment node
// Regression guard for the LIVE visitor-alert v11 first-load Miami suppression.
// docs/visitor-alert-live-v11/cluster.ts is a byte-exact copy of the deployed
// source (read-only, 30 Dec 2026). R5 must keep this behaviour and never take
// over or change the first-load path.
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  EXPECTED_USER_AGENT,
  isAutomationCluster,
  isDecemberAutomationCluster,
  mayBeAutomationCluster,
} from "../../../docs/visitor-alert-live-v11/cluster";

const LIVE_CLUSTER_SHA256 = "8e49966fa27281c8db0ae4eee27afc1a84d8ab87508c038cade5f17961e02515";
const record = {
  session_id: "s1",
  city: "Miami",
  asn: 13335,
  as_organization: "Cloudflare, Inc.",
  source_group: "Direct",
};
const view = {
  ip_address: "104.28.0.1", // synthetic, inside the range the live rule checks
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

describe("visitor-alert v11 first-load Miami suppression (live behaviour preserved)", () => {
  it("the snapshot is byte-identical to the deployed v11 source", () => {
    const sha = createHash("sha256")
      .update(readFileSync("docs/visitor-alert-live-v11/cluster.ts"))
      .digest("hex");
    expect(sha).toBe(LIVE_CLUSTER_SHA256);
  });

  it("suppresses the exact December 29 Miami first-load signature", () => {
    expect(isDecemberAutomationCluster(record, view)).toBe(true);
    expect(isDecemberAutomationCluster({ ...record, city: "  MIAMI " }, view)).toBe(true);
  });

  it.each([
    ["another city", { city: "Fort Lauderdale" }, {}],
    ["another network", { asn: 7922, as_organization: "Comcast Cable Communications, LLC" }, {}],
    ["a campaign visit", { source_group: "Shul Poster" }, {}],
    ["an address outside the observed range", {}, { ip_address: "104.29.0.1" }],
    ["another browser version", {}, { user_agent: EXPECTED_USER_AGENT }],
    ["a referrer", {}, { referrer_host: "mail.google.com" }],
    ["campaign tags", {}, { utm_source: "ourkehilla" }],
    ["a phone", {}, { sec_ch_mobile: "?1" }],
    ["another language", {}, { accept_language: "he-IL,he;q=0.9" }],
  ])("keeps alerting for %s", (_label, r, v) => {
    expect(isDecemberAutomationCluster({ ...record, ...r }, { ...view, ...v })).toBe(false);
  });

  it("keeps the separate Chrome 119 daily grouping, and does not confuse the two", () => {
    const v119 = {
      ...view,
      user_agent: EXPECTED_USER_AGENT,
      sec_ch_ua: null,
      sec_ch_platform: null,
      sec_ch_mobile: null,
    };
    expect(isAutomationCluster(record, v119)).toBe(true);
    expect(isDecemberAutomationCluster(record, v119)).toBe(false);
    expect(isAutomationCluster(record, view)).toBe(false);
    expect(mayBeAutomationCluster({ ...record, session_id: null })).toBe(false);
  });

  it("R5 code and SQL never touch the first-load path", () => {
    const files = [
      "src/lib/notifications/mature.ts",
      "docs/notifications/2026-12-30-r5-mature-alerts.sql",
      "docs/notifications/2026-12-30-r5-mature-alerts.rollback.sql",
    ];
    for (const f of files) {
      const src = readFileSync(f, "utf8").replace(/^\s*(--|\/\/).*$/gm, "");
      expect(src, f).not.toMatch(
        /visitor_alert_queue|visitor_alert_push|visitor_alert_cluster_daily|claim_visitor_alert_cluster_day|functions\/visitor-alert/,
      );
    }
  });
});
