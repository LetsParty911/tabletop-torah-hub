// @vitest-environment node
// P42: the draft SQL view carries the same two P36 rules as the app classifier, in the same order.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CHROME152_WINDOWS_UA } from "./bot-patterns";
import { classifySession } from "./traffic-confidence";

const sql = readFileSync("docs/analytics-classification/2027-01-01-p42-p36-rules.sql", "utf8");
const labels = sql.slice(sql.indexOf("), labels AS ("));

describe("P42 SQL view draft matches the app classifier", () => {
  it("uses the app's exact Chrome 152 signature", () => {
    expect(sql).toContain(`= '${CHROME152_WINDOWS_UA}'::text`);
  });

  it("sets the Cloudflare robot group aside before scanner, bursts and deliberate actions (as classifySession does)", () => {
    const at = (s: string) => labels.indexOf(s);
    expect(at("WHEN p.cloudflare_robot_group THEN 'suspected_automation'")).toBeGreaterThan(at("WHEN p.rotating_tencent"));
    expect(at("WHEN p.cloudflare_robot_group")).toBeLessThan(at("WHEN p.scanner"));
    expect(at("p.quick_click_no_signal THEN 'uncertain'")).toBeLessThan(at("WHEN p.intent THEN"));
  });

  it("the app gives the same answers for the same evidence", () => {
    const base = { humanSignal: false, meaningfulIntent: true, pageviews: 1, impressions: 0, durationMs: 3000 };
    expect(classifySession({ ...base, cloudflareRobotGroup: true })).toBe("suspected_automation");
    expect(classifySession({ ...base, quickClickNoSignal: true })).toBe("uncertain");
  });

  it("is guarded against a changed live view and never writes raw rows", () => {
    expect(sql).toMatch(/md5\(pg_get_viewdef\('public\.analytics_sessions_classified'::regclass,true\)\) <> '10969fe687e974bc63746b64bfe9bc72'/);
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE)\b/i);
  });
});
