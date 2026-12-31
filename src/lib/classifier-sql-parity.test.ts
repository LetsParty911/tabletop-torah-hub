// P16 / R5: keeps the proposed analytics_sessions_classified SQL in step with the
// admin app's session-confidence policy, and pins the Beijing / Shanghai / Miami
// regressions. Reads the reviewed SQL files only; nothing touches a database.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  classifySessions,
  MEANINGFUL_INTENT,
  OPEN_PDF_BURST_COUNT,
  OPEN_PDF_BURST_WINDOW_MS,
  RAPID_PUBLICATION_CLICK_COUNT,
  RAPID_PUBLICATION_MAX_SPAN_MS,
  type SessionEventRow,
} from "./human-sessions";
import { DARKA_AGENT_IPS, INFRASTRUCTURE_ORGANIZATIONS, QA_TEST_ORGANIZATIONS } from "./traffic-confidence";

const DIR = "docs/analytics-classification/";
const candidate = readFileSync(DIR + "2026-12-30-r5-session-confidence.sql", "utf8");
const rollback = readFileSync(DIR + "2026-12-30-r5-session-confidence.rollback.sql", "utf8");
const appSource = readFileSync("src/lib/human-sessions.ts", "utf8");

const CONTRACT = [
  "session_id",
  "visitor_id",
  "started_at",
  "ended_at",
  "active_span_seconds",
  "page_views",
  "human_signals",
  "download_actions",
  "interaction_actions",
  "is_internal",
  "as_organization",
  "device_type",
  "city",
  "region",
  "country",
  "source_group",
  "is_new_visitor",
  "traffic_class",
  "counts_as_qualified_visitor",
];

describe("R5 view candidate keeps the 19-column contract", () => {
  it("selects the contract columns in order", () => {
    const finalSelect = candidate.slice(
      candidate.lastIndexOf("\n SELECT s.session_id"),
      candidate.indexOf("   FROM s\n"),
    );
    const names = [...finalSelect.matchAll(/(?:s\.(\w+)|AS (\w+))\s*(?:,|\n|$)/g)].map(
      (m) => m[1] ?? m[2],
    );
    expect(names).toEqual(CONTRACT);
    expect(candidate).toContain("RAISE EXCEPTION 'analytics_sessions_classified contract changed");
  });
  it("rollback restores the definition recorded on 2026-12-31 and checks it", () => {
    expect(rollback).toContain("3179574dc55e6a045c475db7f33f14ea");
    expect(rollback).toContain("FROM evidence;");
    expect(rollback).not.toMatch(/REVOKE|DROP /);
  });
  it("never counts uncertain sessions", () => {
    expect(candidate).toMatch(
      /WHEN l\.confidence = ANY \(ARRAY\['high_confidence_human', 'likely_human'\]\) THEN true/,
    );
    expect(candidate).toMatch(/ELSE NULL::boolean\s+END AS counts_as_qualified_visitor/);
    expect(candidate).toMatch(/ELSE 'uncertain'/);
  });
});

describe("R5 view candidate uses the app's policy constants", () => {
  it("same infrastructure networks", () => {
    const m = candidate.match(/a\.organization ~ '\(([^)]*)\)' AS cloud/);
    expect(m?.[1].split("|").map((s) => s.replace(/\\\./g, "."))).toEqual(
      INFRASTRUCTURE_ORGANIZATIONS,
    );
  });
  it("same builder QA networks and owner-confirmed QA sessions", () => {
    for (const org of QA_TEST_ORGANIZATIONS) expect(candidate).toContain(`'${org}'`);
    const ids = appSource.slice(
      appSource.indexOf("KNOWN_OWNER_QA_SESSION_IDS"),
      appSource.indexOf("]);", appSource.indexOf("KNOWN_OWNER_QA_SESSION_IDS")),
    );
    for (const id of ids.match(/[0-9a-f]{8}-[0-9a-f-]{27}/g) ?? [])
      expect(candidate).toContain(`'${id}'`);
  });
  it("same Darka agent addresses, exact match with the ::ffff: prefix removed", () => {
    const m = candidate.match(/ev\.ip = ANY \(ARRAY\[([^\]]+)\]\)/);
    expect(new Set(m?.[1].split(",").map((s) => s.trim().replace(/'/g, "")))).toEqual(new Set(DARKA_AGENT_IPS));
    expect(candidate).toContain("'^::ffff:'");
    expect(candidate).not.toMatch(/ev\.ip (LIKE|~|<<)/);
  });
  it("same rapid passive start rule as the app (and as the live view since 30 Dec), uncertain", () => {
    expect(appSource).toContain("durationMs <= 100");
    expect(candidate).toMatch(/a\.session_starts > 0 AND a\.source = 'Direct' AND a\.device = 'desktop' AND a\.pageviews = 1 AND a\.human_signals > 0\s+AND NOT a\.intent AND a\.heartbeats = 0 AND a\.duration_ms <= 100 AS rapid_passive_start/);
    expect(candidate).toContain("WHEN p.open_pdf_burst OR p.rapid_passive_start OR p.rapid_publication_burst OR p.rapid_uncorroborated_intent THEN 'uncertain'");
  });
  it("applies only on top of the live definition the rollback restores", () => {
    const pre = candidate.indexOf("3179574dc55e6a045c475db7f33f14ea");
    expect(pre).toBeGreaterThan(-1);
    expect(pre).toBeLessThan(candidate.indexOf("CREATE OR REPLACE VIEW public.analytics_sessions_classified"));
    expect(rollback).toContain("rapid_passive_start");
  });
  it("same deliberate-action events", () => {
    const m = candidate.match(/bool_or\(ev\.event_name = ANY \(ARRAY\[([^\]]*)\]\)\)/);
    expect(new Set(m?.[1].split(",").map((s) => s.trim().replace(/'/g, "")))).toEqual(
      new Set(MEANINGFUL_INTENT),
    );
  });
  it("same burst thresholds", () => {
    expect(candidate).toContain(
      `>= ${RAPID_PUBLICATION_CLICK_COUNT} AND a.duration_ms <= ${RAPID_PUBLICATION_MAX_SPAN_MS}`,
    );
    expect(candidate).toContain(`lag(taps.tap_ms, ${OPEN_PDF_BURST_COUNT - 1})`);
    expect(candidate).toContain(`span <= ${OPEN_PDF_BURST_WINDOW_MS}`);
  });
  it("no rule reads country, region or city except the owner's Des Moines exclusion", () => {
    const policy = candidate.slice(
      candidate.indexOf("), ev AS ("),
      candidate.indexOf("\n SELECT s.session_id"),
    );
    const geo = policy.match(/ev\.(country|region|city)\b[^,]*/g) ?? [];
    expect(geo.join(" ")).not.toMatch(/china|beijing|shanghai|miami|'cn'|'il'/i);
    expect(policy.match(/'des moines'/g)).toHaveLength(1);
  });
});

const T0 = Date.parse("2026-12-28T15:00:00.000Z");
type Geo = Partial<SessionEventRow>;
function ev(sid: string, event_name: string, ms: number, extra: Geo = {}): SessionEventRow {
  return {
    event_name,
    occurred_at: new Date(T0 + ms).toISOString(),
    path: "/",
    visitor_id: `v-${sid}`,
    session_id: sid,
    device_type: "desktop",
    source_group: "Direct",
    referrer_host: null,
    user_agent: "Mozilla/5.0",
    is_internal: false,
    as_organization: "Example Broadband",
    city: "Brooklyn",
    region: "New York",
    country: "US",
    metadata: {},
    ...extra,
  };
}
const burst = (sid: string, clicks: number, spanMs: number, geo: Geo) => [
  ev(sid, "page_view", 0, geo),
  ...Array.from({ length: clicks }, (_, i) =>
    ev(sid, "publication_click", Math.round((i * spanMs) / (clicks - 1)), {
      ...geo,
      metadata: { action: "download" },
    }),
  ),
];
const reader = (sid: string, geo: Geo) => [
  ev(sid, "page_view", 0, geo),
  ev(sid, "human_signal", 4_000, geo),
  ev(sid, "publication_click", 9_000, { ...geo, metadata: { action: "download" } }),
  ev(sid, "page_view", 40_000, { ...geo, path: "/archive" }),
];
const BEIJING: Geo = {
  country: "CN",
  region: "Beijing",
  city: "Beijing",
  as_organization: "China Unicom Beijing",
};
const SHANGHAI: Geo = {
  country: "CN",
  region: "Shanghai",
  city: "Shanghai",
  as_organization: "China Telecom",
};
const MIAMI: Geo = { country: "US", region: "Florida", city: "Miami" };

describe("Beijing / Shanghai / Miami regressions (country-neutral)", () => {
  it("rapid Beijing and Shanghai click bursts are uncertain and never counted", () => {
    const r = classifySessions([
      ...burst("bj", 25, 1_773, BEIJING),
      ...burst("sh", 48, 2_103, SHANGHAI),
    ]);
    expect(r.confidence.get("bj")).toBe("uncertain");
    expect(r.confidence.get("sh")).toBe("uncertain");
    expect(r.humanIds.size).toBe(0);
  });
  it("the same burst gets the same label from any country", () => {
    for (const geo of [
      { country: "US", city: "Passaic", region: "New Jersey" },
      { country: "IL", city: "Jerusalem", region: "Jerusalem" },
    ]) {
      expect(classifySessions(burst("x", 25, 1_773, geo)).confidence.get("x")).toBe("uncertain");
    }
  });
  it("ordinary readers in Beijing, Shanghai and Miami are counted", () => {
    const r = classifySessions([
      ...reader("bj", BEIJING),
      ...reader("sh", SHANGHAI),
      ...reader("mia", { ...MIAMI, as_organization: "Comcast Cable" }),
    ]);
    expect([...r.humanIds].sort()).toEqual(["bj", "mia", "sh"]);
  });
  it("Miami cloud one-page visits stay automated; the same visit on a home network is only uncertain", () => {
    const r = classifySessions([
      ev("cloud", "page_view", 0, { ...MIAMI, as_organization: "DigitalOcean, LLC" }),
      ev("home", "page_view", 120_000, { ...MIAMI, as_organization: "Comcast Cable" }),
    ]);
    expect(r.confidence.get("cloud")).toBe("suspected_automation");
    expect(r.confidence.get("home")).toBe("uncertain");
    expect(r.humanIds.has("home")).toBe(false);
  });
});

// Quality report (reporting.traffic_quality_daily_v1): the app hides internal_test
// sessions (builder QA networks, owner-confirmed QA sessions); the report must hide
// the same ones. The candidate maps internal_test to traffic_class 'internal', so the
// report reads traffic_class as well as the raw is_internal flag.
const TQ_LIVE_MD5 = "fe965c0874c9b3e6d5ed7543829eeba1";
const tqBody = (sql: string) => {
  const start = sql.indexOf("VIEW reporting.traffic_quality_daily_v1");
  return sql.slice(start, sql.indexOf("GROUP BY report_date_et, source, quality;", start));
};

describe("Quality report hides the same test sessions as the app", () => {
  it("a session is internal when is_internal OR traffic_class = 'internal'", () => {
    expect(tqBody(candidate)).toContain(
      "WHEN COALESCE(c.is_internal, false) OR c.traffic_class = 'internal'::text THEN 'internal'::text",
    );
    expect(tqBody(candidate)).toContain("WHERE quality <> 'internal'::text");
    expect(candidate).toMatch(/WHEN l\.confidence = 'internal_test' THEN 'internal'::text/);
  });
  it("changes exactly one line of the live definition, guarded and reversible", () => {
    const after = tqBody(candidate).split("\n");
    const before = tqBody(rollback).split("\n");
    expect(after).toHaveLength(before.length);
    const changed = after.filter((line, i) => line !== before[i]);
    expect(changed).toEqual([
      "                    WHEN COALESCE(c.is_internal, false) OR c.traffic_class = 'internal'::text THEN 'internal'::text",
    ]);
    expect(candidate).toContain(TQ_LIVE_MD5);
    expect(rollback).toContain(TQ_LIVE_MD5);
    expect(candidate).toContain("traffic_quality_daily_v1 WITH (security_invoker = true)");
    expect(rollback).toContain("traffic_quality_daily_v1 WITH (security_invoker = true)");
    expect(candidate.indexOf("traffic_quality_daily_v1 WITH")).toBeLessThan(
      candidate.lastIndexOf("COMMIT;"),
    );
  });
  it("builder QA and owner-confirmed QA are internal_test in the app, ordinary readers are not", () => {
    const r = classifySessions([
      ...reader("qa-net", { as_organization: QA_TEST_ORGANIZATIONS[0] }),
      ...reader("497fe6bd-d9d4-495c-a9a9-a0da36c012f0", {}),
      ...reader("real", { as_organization: "Comcast Cable" }),
    ]);
    expect(r.confidence.get("qa-net")).toBe("internal_test");
    expect(r.confidence.get("497fe6bd-d9d4-495c-a9a9-a0da36c012f0")).toBe("internal_test");
    expect(r.confidence.get("real")).not.toBe("internal_test");
  });
});


describe("R5.1 rapid uncorroborated intent", () => {
  it("short single-page download without server outcome is uncertain independent of geography", () => {
    for (const geo of [BEIJING, SHANGHAI, MIAMI, {country:"US",city:"Brooklyn"}]) {
      const r = classifySessions([ev("x", "page_view", 0, geo), ev("x", "download", 2500, geo)]);
      expect(r.confidence.get("x")).toBe("uncertain");
    }
  });
  it("keeps a corroborated quick route or a human signal eligible", () => {
    const r = classifySessions([ev("x","page_view",0),ev("x","publication_click",100),ev("x","pdf_route_result",300,{metadata:{http_status:302}}),ev("y","page_view",0),ev("y","human_signal",100),ev("y","download",200)]);
    expect(r.humanIds.has("x")).toBe(true);
    expect(r.humanIds.has("y")).toBe(true);
  });
});
