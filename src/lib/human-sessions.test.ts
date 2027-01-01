import { describe, expect, it } from "vitest";
import { classifySessions, type SessionEventRow } from "./human-sessions";

const t0 = Date.parse("2026-09-24T22:00:00Z");
function ev(session: string, name: string, offsetMs: number, extra: Partial<SessionEventRow> = {}): SessionEventRow {
  return {
    event_name: name,
    occurred_at: new Date(t0 + offsetMs).toISOString(),
    visitor_id: `v-${session}`,
    session_id: session,
    device_type: "mobile",
    source_group: "WhatsApp",
    ...extra,
  };
}

describe("classifySessions (headline filter)", () => {
  it("excludes the owner-confirmed VPN QA session but keeps its raw event for auditing", () => {
    const testId = "497fe6bd-d9d4-495c-a9a9-a0da36c012f0";
    const rows = [
      { session_id: testId, visitor_id: "qa-browser", event_name: "page_view", occurred_at: "2026-10-11T08:22:12Z" },
      { session_id: testId, visitor_id: "qa-browser", event_name: "publication_click", occurred_at: "2026-10-11T08:22:19Z" },
      { session_id: "genuine-reader", visitor_id: "other-browser", event_name: "publication_click", occurred_at: "2026-10-11T08:25:19Z" },
    ];
    const result = classifySessions(rows);
    expect(result.sessions.get(testId)?.events).toBe(2);
    expect(result.confidence.get(testId)).toBe("internal_test");
    expect(result.humanIds.has(testId)).toBe(false);
    expect(result.humanIds.has("genuine-reader")).toBe(true);
  });

  it("excludes the two owner-run Belgium link tests from 2026-12-30", () => {
    const ids = ["08010a70-0f60-4321-816e-b5053a84e23c", "7ab3d940-ee5a-444e-9431-e3e1a5aea619"];
    const rows = ids.flatMap((id) => [
      {
        session_id: id,
        visitor_id: `qa-${id}`,
        event_name: "page_view",
        occurred_at: "2026-12-30T07:38:00Z",
        source_group: "WhatsApp",
      },
      {
        session_id: id,
        visitor_id: `qa-${id}`,
        event_name: "publication_click",
        occurred_at: "2026-12-30T07:38:20Z",
        source_group: "WhatsApp",
      },
    ]);
    const result = classifySessions(rows);
    for (const id of ids) {
      expect(result.sessions.get(id)?.events).toBe(2);
      expect(result.confidence.get(id)).toBe("internal_test");
      expect(result.humanIds.has(id)).toBe(false);
    }
  });

  it("sets aside builder QA visits by exact network name and reports why, keeping every record", () => {
    const qaRows: SessionEventRow[] = [
      // Ordinary browser signature, no referrer, real-looking clicks: only the network name differs.
      ev("qa-run", "page_view", 0, { as_organization: "Lovable Sandbox", source_group: "Direct", device_type: "desktop" }),
      ev("qa-run", "human_signal", 1_000, { as_organization: "Lovable Sandbox" }),
      ev("qa-run", "publication_click", 2_000, { as_organization: "Lovable Sandbox" }),
      ev("qa-run", "pdf_open", 3_000, { as_organization: "Lovable Sandbox" }),
      ev("qa-infra", "page_view", 0, { as_organization: "Lovable Infra" }),
      ev("owner-phone", "page_view", 0, { is_internal: true, as_organization: "Lovable Sandbox" }),
      ev("editor", "page_view", 0, { referrer_host: "lovable.dev" }),
      // A similar-sounding network and the same country are NOT enough.
      ev("lookalike", "page_view", 0, { as_organization: "Lovable Sandbox Hosting AB" }),
      ev("lookalike", "publication_click", 4_000, { as_organization: "Lovable Sandbox Hosting AB" }),
      ev("reader-se", "page_view", 0, { as_organization: "Telia Company AB" }),
      ev("reader-se", "download", 5_000, { as_organization: "Telia Company AB" }),
    ];
    const result = classifySessions(qaRows);
    for (const id of ["qa-run", "qa-infra", "owner-phone", "editor"]) {
      expect(result.confidence.get(id), id).toBe("internal_test");
      expect(result.humanIds.has(id), id).toBe(false);
    }
    expect(result.sessions.get("qa-run")?.events).toBe(4);
    expect(result.sessions.get("qa-run")?.internalOrigin).toBe("qa_automation");
    // A signed owner-device marker outranks the network name.
    expect(result.sessions.get("owner-phone")?.internalOrigin).toBe("owner_device");
    expect(result.internalOrigins).toEqual({ owner_device: 1, owner_confirmed_qa: 0, qa_automation: 2, preview: 1 });
    expect(Object.values(result.internalOrigins).reduce((a, b) => a + b, 0)).toBe(result.counts.internal_test);
    expect(result.humanIds.has("lookalike")).toBe(true);
    expect(result.humanIds.has("reader-se")).toBe(true);
  });

  const rows: SessionEventRow[] = [
    ...Array.from({ length: 42 }, (_, i) => ev(`amz-${i}`, "page_view", i * 60_000, { as_organization: "Amazon.com Inc." })),
    ...Array.from({ length: 15 }, (_, i) => ev(`cisco-${i}`, "page_view", i * 60_000, { as_organization: i % 2 ? "Cisco OpenDNS, LLC" : "Cisco OpenDNS LLC" })),
    ev("ms-human", "page_view", 0, { as_organization: "Microsoft Corporation" }),
    ev("ms-human", "human_signal", 2_000, { as_organization: "Microsoft Corporation" }),
    ev("reader", "page_view", 0),
    ev("reader", "download", 5_000),
    ev("served-only-reader", "download_served", 5_000),
    ev("auto-preview", "page_view", 0),
    ev("auto-preview", "pdf_open", 1_000),
    ev("deliberate-open", "page_view", 0),
    ev("deliberate-open", "publication_click", 1_000),
    ev("signal-only", "page_view", 0),
    ev("signal-only", "human_signal", 1_000),
    ev("uncertain", "page_view", 0),
    ev("internal", "page_view", 0, { is_internal: true }),
    ev("internal", "download", 1_000, { is_internal: true }),
  ];
  const result = classifySessions(rows);

  it("excludes Amazon/Cisco one-hit sessions as suspected automation", () => {
    expect(result.counts.suspected_automation).toBe(57);
  });

  it("keeps explicit interactions but not server redirects or automatic viewer loads", () => {
    expect(result.humanIds.has("ms-human")).toBe(false); // human_signal alone on Microsoft is not enough
    expect(result.confidence.get("ms-human")).toBe("uncertain");
    expect(result.humanIds.has("reader")).toBe(true);
    expect(result.humanIds.has("deliberate-open")).toBe(true);
    expect(result.humanIds.has("served-only-reader")).toBe(false);
    expect(result.humanIds.has("auto-preview")).toBe(false);
    expect(result.confidence.get("signal-only")).toBe("likely_human");
    expect(result.sessions.get("signal-only")?.meaningfulIntent).toBe(false);
  });

  it("excludes uncertain and internal sessions from the headline set", () => {
    expect(result.confidence.get("uncertain")).toBe("uncertain");
    expect(result.humanIds.has("uncertain")).toBe(false);
    expect(result.humanIds.has("internal")).toBe(false);
    expect(result.confidence.get("internal")).toBe("internal_test");
    expect(result.humanIds.size).toBe(3); // reader, deliberate open, and non-infrastructure signal-only
  });

  it("records a Noahide footer click without treating it as engaged Torah readership", () => {
    const r = classifySessions([
      ev("footer-only", "page_view", 0, { path: "/" }),
      ev("footer-only", "noahide_footer_click", 1000, { path: "/" }),
    ]);
    expect(r.sessions.get("footer-only")?.meaningfulIntent).toBe(false);
    expect(r.sessions.get("footer-only")?.engaged).toBe(false);
    expect(r.humanIds.has("footer-only")).toBe(false);
  });
});

describe("2026-10-16 passive cloud-infrastructure sessions", () => {
  it("labels a passive Cloudflare privacy-page visit as suspected automation", () => {
    const org = { as_organization: "Cloudflare, Inc.", device_type: "desktop", source_group: "Direct", path: "/privacy" };
    const r = classifySessions([
      ev("cf-privacy", "session_start", 0, org),
      ev("cf-privacy", "page_view", 16, org),
    ]);
    expect(r.confidence.get("cf-privacy")).toBe("suspected_automation");
    expect(r.counts.suspected_automation).toBe(1);
    expect(r.humanIds.has("cf-privacy")).toBe(false);
  });

  it("does not qualify a passive Microsoft PDF-viewer load as deliberate readership", () => {
    const org = { as_organization: "Microsoft Corporation", device_type: "desktop", source_group: "Direct", path: "/view/11111111-1111-4111-8111-111111111111/pdf" };
    const r = classifySessions([
      ev("ms-auto-viewer", "session_start", 0, org),
      ev("ms-auto-viewer", "page_view", 16, org),
      ev("ms-auto-viewer", "pdf_open", 700, org),
      ev("ms-intent", "page_view", 1000, org),
      ev("ms-intent", "publication_click", 1500, org),
    ]);
    expect(r.humanIds.has("ms-auto-viewer")).toBe(false);
    expect(r.humanIds.has("ms-intent")).toBe(true);
  });

  function passive(session: string, org: string, extra: Partial<SessionEventRow> = {}): SessionEventRow[] {
    const base = { as_organization: org, source_group: "Direct", device_type: "desktop", ...extra };
    return [
      ev(session, "page_view", 0, base),
      ev(session, "publication_impression", 500, base),
      ev(session, "publication_impression", 600, base),
      ev(session, "page_view", 4_000, base),
      ...Array.from({ length: 12 }, (_, i) => ev(session, "heartbeat", 1_000 + i * 2_000, base)),
    ];
  }

  it("excludes Microsoft Corporation 2 pages + 2 impressions + 12 heartbeats in 23s", () => {
    const r = classifySessions(passive("ms-passive", "Microsoft Corporation"));
    expect(r.humanIds.has("ms-passive")).toBe(false);
    expect(r.confidence.get("ms-passive")).not.toBe("likely_human");
    expect(r.sessions.get("ms-passive")?.events).toBe(16); // raw rows retained
  });

  it("excludes the same pattern from Microsoft Azure Cloud westus2, even on mobile/referral", () => {
    const r = classifySessions(passive("azure-passive", "Microsoft Azure Cloud (westus2)", { device_type: "mobile", source_group: "WhatsApp" }));
    expect(r.humanIds.has("azure-passive")).toBe(false);
    expect(r.confidence.get("azure-passive")).toBe("uncertain");
  });

  it("excludes a short infrastructure session with only a generic human_signal", () => {
    const org = { as_organization: "Microsoft Azure Cloud (eastus)" };
    const r = classifySessions([ev("az-sig", "page_view", 0, org), ev("az-sig", "human_signal", 1_500, org)]);
    expect(r.humanIds.has("az-sig")).toBe(false);
  });

  it("still counts deliberate publication_click, download or search from infrastructure", () => {
    const org = { as_organization: "Microsoft Corporation" };
    for (const action of ["publication_click", "download", "search"]) {
      const sid = `infra-${action}`;
      const r = classifySessions([...passive(sid, "Microsoft Corporation"), ev(sid, action, 5_000, org)]);
      expect(r.humanIds.has(sid)).toBe(true);
    }
  });

  it("preserves non-infrastructure passive browsing across two distinct routes", () => {
    const rows = passive("isp-reader", "Verizon Business", { device_type: "mobile", source_group: "WhatsApp" })
      .map((row, index) => row.event_name === "page_view"
        ? { ...row, path: index === 0 ? "/" : "/parsha/noach" }
        : row);
    const r = classifySessions(rows);
    expect(r.confidence.get("isp-reader")).toBe("likely_human");
  });

  it("keeps owner/internal sessions internal and the canonical counts consistent", () => {
    const rows = [
      ...passive("ms-passive", "Microsoft Corporation"),
      ev("owner", "page_view", 0, { is_internal: true, as_organization: "Microsoft Corporation" }),
      ev("owner", "publication_click", 1_000, { is_internal: true }),
    ];
    const r = classifySessions(rows);
    expect(r.confidence.get("owner")).toBe("internal_test");
    const total = Object.values(r.counts).reduce((a, b) => a + b, 0);
    expect(total).toBe(r.sessions.size);
    expect(r.humanIds.size).toBe(r.counts.high_confidence_human + r.counts.likely_human);
  });
});

/**
 * Regression modelled on the October 14 dashboard discrepancy:
 * a first-page alert, a separate scroll/heartbeat-heavy session with no
 * page_view, another first-page alert, and a brief heartbeat session.
 * The reporting classifier deliberately doesn't infer a human reader solely
 * from elapsed time, scrolling or render-time impressions.
 */
describe("recorded traffic versus reader-qualified sessions", () => {
  it("preserves four passive sessions without promoting them to qualified readers", () => {
    const rows: SessionEventRow[] = [
      ev("page-only-a", "session_start", 0),
      ev("page-only-a", "page_view", 1),
      ev("scroll-heavy-b", "session_start", 12_000),
      ev("scroll-heavy-b", "publication_impression", 15_000),
      ev("scroll-heavy-b", "scroll_depth", 33_000),
      ev("scroll-heavy-b", "heartbeat", 48_000),
      ev("scroll-heavy-b", "scroll_depth", 105_000),
      ev("scroll-heavy-b", "heartbeat", 150_000),
      ev("page-only-c", "session_start", 180_000),
      ev("page-only-c", "page_view", 180_001),
      ev("heartbeat-d", "session_start", 240_000),
      ev("heartbeat-d", "page_view", 240_001),
      ev("heartbeat-d", "heartbeat", 255_000),
      ev("heartbeat-d", "heartbeat", 271_000),
    ];
    const result = classifySessions(rows);
    expect(result.sessions.size).toBe(4);
    expect(result.counts.uncertain).toBe(4);
    expect(result.counts.suspected_automation).toBe(0);
    expect(result.humanIds.size).toBe(0);
    expect(result.sessions.get("scroll-heavy-b")?.pageviews).toBe(0);
    expect(result.sessions.get("scroll-heavy-b")?.impressions).toBe(1);
  });

  it("promotes a session to qualified readership when a deliberate action is recorded", () => {
    const result = classifySessions([
      ev("read-action", "session_start", 0),
      ev("read-action", "page_view", 1),
      ev("read-action", "publication_click", 10_000),
    ]);
    expect(result.humanIds.has("read-action")).toBe(true);
    expect(result.counts.likely_human).toBe(1);
  });
});

describe("France and Washington forensic patterns (reporting only)", () => {
  const paris = { source_group: "Direct", device_type: "desktop", as_organization: "Orange S.A", path: "/" };
  const amazon = { source_group: "Direct", device_type: "desktop", as_organization: "Amazon.com, Inc.", path: "/" };
  const google = { source_group: "Direct", device_type: "desktop", as_organization: "Google LLC", path: "/" };
  const rows: SessionEventRow[] = [
    ev("paris-passive", "session_start", 0, paris),
    ...Array.from({ length: 5 }, (_, i) => ev("paris-passive", "page_view", i * 30_000, paris)),
    ...Array.from({ length: 65 }, (_, i) => ev("paris-passive", "heartbeat", i * 15_000, paris)),
    ev("paris-interacted", "page_view", 1_000_000, paris),
    ev("paris-interacted", "human_signal", 1_002_000, paris),
    ev("paris-filtered", "page_view", 1_050_000, paris),
    ev("paris-filtered", "filter_change", 1_052_000, paris),
    ev("dc-hosted", "session_start", 2_000_000, amazon),
    ev("dc-hosted", "page_view", 2_000_001, amazon),
    ev("dc-google", "session_start", 3_000_000, google),
    ev("dc-google", "page_view", 3_000_001, google),
  ];

  it("excludes a Paris browser that keeps loading only the homepage despite dozens of heartbeats", () => {
    const r = classifySessions(rows);
    expect(r.confidence.get("paris-passive")).toBe("uncertain");
    expect(r.humanIds.has("paris-passive")).toBe(false);
    expect(r.sessions.get("paris-passive")?.pagePaths.size).toBe(1);
    expect(r.sessions.get("paris-passive")?.events).toBe(71);
  });

  it("retains actual human-like actions as likely visits, not proof of Torah use", () => {
    const r = classifySessions(rows);
    expect(r.confidence.get("paris-interacted")).toBe("likely_human");
    expect(r.confidence.get("paris-filtered")).toBe("likely_human");
    expect(r.sessions.get("paris-interacted")?.accessedPdf).toBe(false);
    expect(r.sessions.get("paris-filtered")?.accessedPdf).toBe(false);
  });

  it("excludes passive Amazon-hosted Washington traffic without assuming Google LLC is Googlebot", () => {
    const r = classifySessions(rows);
    expect(r.confidence.get("dc-hosted")).toBe("suspected_automation");
    expect(r.confidence.get("dc-google")).toBe("uncertain");
    expect(r.humanIds.has("dc-google")).toBe(false);
  });
});

describe("Nov 5 Shopfeed email scanner reporting regression", () => {
  it("excludes cloud scanner clicks even when its first-touch referrer appears only on session_start", () => {
    const network = { source_group: "Referral", device_type: "desktop", as_organization: "Microsoft Corporation" };
    const r = classifySessions([
      ev("scanner-click", "session_start", 0, { ...network, referrer_host: "r.email1.shopfeed.com" }),
      ev("scanner-click", "page_view", 20, network),
      ev("scanner-click", "human_signal", 70, network),
      ev("scanner-click", "publication_click", 100, network),
      ev("scanner-passive", "session_start", 1_000, { ...network, referrer_host: "r.email1.shopfeed.com" }),
      ev("scanner-passive", "page_view", 1_020, network),
    ]);
    expect(r.sessions.get("scanner-click")?.events).toBe(4); // audit rows unchanged
    expect(r.sessions.get("scanner-click")?.meaningfulIntent).toBe(true); // the click is still recorded
    expect(r.confidence.get("scanner-click")).toBe("uncertain");
    expect(r.confidence.get("scanner-passive")).toBe("suspected_automation");
    expect(r.humanIds.has("scanner-click")).toBe(false);
    expect(r.ruleFlagged.has("scanner-click")).toBe(true);
    expect(r.humanIds.has("scanner-passive")).toBe(false);
  });

  it("keeps email/WhatsApp users on consumer networks and ordinary enterprise referrals", () => {
    const r = classifySessions([
      ev("shopfeed-consumer", "session_start", 0, { referrer_host: "r.email1.shopfeed.com", as_organization: "Verizon Business", source_group: "Referral" }),
      ev("shopfeed-consumer", "publication_click", 100, { as_organization: "Verizon Business" }),
      ev("ourkehilla", "session_start", 1_000, { source_group: "OurKehilla", as_organization: "Cablevision Systems Corp." }),
      ev("ourkehilla", "publication_click", 1_100),
      ev("whatsapp", "session_start", 2_000, { source_group: "WhatsApp", as_organization: "T-Mobile USA, Inc." }),
      ev("whatsapp", "download", 2_100),
      ev("safelinks", "session_start", 3_000, { referrer_host: "safelinks.protection.outlook.com", as_organization: "Microsoft Corporation" }),
      ev("safelinks", "publication_click", 3_100, { as_organization: "Microsoft Corporation" }),
    ]);
    for (const sid of ["shopfeed-consumer", "ourkehilla", "whatsapp", "safelinks"]) {
      expect(r.humanIds.has(sid)).toBe(true);
    }
  });
});

describe("Dec 31 rotating Tencent reporting-only rule", () => {
  const base = { asn: 132203, device_type: "desktop", source_group: "Direct", ip_address: "192.0.2.1" };
  const rotating = (duration: number, change: Partial<SessionEventRow> = {}) => [
    ev("rot", "session_start", 0, { ...base, ...change }),
    ev("rot", "page_view", 2, { ...base, ...change, ip_address: "192.0.2.2" }),
    ev("rot", "human_signal", duration, { ...base, ...change, ip_address: "192.0.2.2" }),
  ];
  for (const ms of [52, 135, 142, 215, 250]) {
    it(`sets aside verified pattern at ${ms} ms and preserves every row`, () => {
      const rows = rotating(ms);
      const r = classifySessions(rows);
      expect(r.confidence.get("rot")).toBe("suspected_automation");
      expect(r.humanIds.has("rot")).toBe(false);
      expect(r.sessions.get("rot")?.events).toBe(3);
    });
  }
  it("does not exclude a single-address reader, another provider, or a longer session", () => {
    expect(classifySessions(rotating(215).map(row => ({...row, ip_address: "192.0.2.1"}))).humanIds.has("rot")).toBe(true);
    expect(classifySessions(rotating(215, {asn: 12322})).humanIds.has("rot")).toBe(true);
    expect(classifySessions(rotating(251)).humanIds.has("rot")).toBe(true);
  });
  it("preserves mobile, non-direct, deliberate actions, served downloads and heartbeat evidence", () => {
    expect(classifySessions(rotating(215,{device_type:"mobile"})).humanIds.has("rot")).toBe(true);
    expect(classifySessions(rotating(215,{source_group:"WhatsApp"})).humanIds.has("rot")).toBe(true);
    for (const name of ["publication_click","download","heartbeat","download_served"]) {
      expect(classifySessions([...rotating(215),ev("rot",name,220,base)]).humanIds.has("rot")).toBe(true);
    }
  });
  it("normalizes mapped addresses and does not infer IP rotation from address formatting", () => {
    expect(classifySessions(rotating(215).map((row,i)=>({...row,ip_address:i ? "::ffff:192.0.2.1/32":"192.0.2.1"}))).humanIds.has("rot")).toBe(true);
  });
  it("internal traffic still wins", () => {
    expect(classifySessions(rotating(215,{is_internal:true})).confidence.get("rot")).toBe("internal_test");
  });
});

describe("P36 bot patterns", () => {
  const CHROME152 = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";
  const desk = { device_type: "desktop", source_group: "Direct", referrer_host: null };

  it("sets aside the Cloudflare Chrome 152 group and labels it", () => {
    const cf = { ...desk, user_agent: CHROME152, as_organization: "Cloudflare, Inc.", path: "/parsha/vayechi" };
    const rows = [ev("cf1", "session_start", 0, cf), ev("cf1", "page_view", 0, cf)];
    const result = classifySessions(rows);
    expect(result.confidence.get("cf1")).toBe("suspected_automation");
    expect(result.humanIds.has("cf1")).toBe(false);
    expect(result.patterns.get("cf1")).toBe("cloudflare_chrome152_group");
    expect(result.patternCounts.cloudflare_chrome152_group).toBe(1);
  });

  it("moves two quick clicks with no human signal from a cloud network to uncertain", () => {
    const home = { ...desk, user_agent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0 Safari/537.36", as_organization: "Shenzhen Tencent Computer Systems Company Limited", path: "/view/11111111-1111-4111-8111-111111111111" };
    const rows = [
      ev("q1", "page_view", 0, home),
      ev("q1", "publication_click", 1_000, home),
      ev("q1", "publication_click", 2_000, home),
    ];
    const result = classifySessions(rows);
    expect(result.confidence.get("q1")).toBe("uncertain");
    expect(result.patterns.get("q1")).toBe("quick_click_no_signal");
  });

  it("keeps two quick clicks on a home network counted", () => {
    const home = { ...desk, as_organization: "Comcast Cable", path: "/view/11111111-1111-4111-8111-111111111111" };
    const rows = [
      ev("h2", "page_view", 0, home),
      ev("h2", "publication_click", 1_000, home),
      ev("h2", "publication_click", 2_000, home),
    ];
    expect(classifySessions(rows).humanIds.has("h2")).toBe(true);
  });

  it("keeps one quick click counted", () => {
    const rows = [ev("one", "publication_click", 0, { ...desk, as_organization: "Hot-Net internet services Ltd.", path: "/publication/x" })];
    const result = classifySessions(rows);
    expect(result.humanIds.has("one")).toBe(true);
    expect(result.patterns.has("one")).toBe(false);
  });

  it("does not touch a reader with a human signal", () => {
    const cf = { ...desk, user_agent: CHROME152, as_organization: "Cloudflare, Inc.", path: "/" };
    const rows = [
      ev("r1", "page_view", 0, cf),
      ev("r1", "human_signal", 4_000, cf),
      ev("r1", "publication_click", 9_000, cf),
    ];
    const result = classifySessions(rows);
    expect(result.confidence.get("r1")).not.toBe("suspected_automation");
    expect(result.patterns.get("r1")).not.toBe("cloudflare_chrome152_group");
  });
});

describe("P36b sitemap-crawler visits to broken /view/ addresses", () => {
  const ID = "f650a03e-fd8c-4731-b74e-72adcefa0877";
  const desk = { device_type: "desktop", source_group: "Direct", referrer_host: null, as_organization: "Comcast Cable" };

  it("sets the glued-address session aside and labels it", () => {
    const glued = { ...desk, path: `/view/${ID}2026-09-03weekly0.6` };
    const rows = [ev("sm1", "session_start", 0, glued), ev("sm1", "page_view", 0, glued), ev("sm1", "heartbeat", 30_000, glued)];
    const result = classifySessions(rows);
    expect(result.confidence.get("sm1")).toBe("suspected_automation");
    expect(result.humanIds.has("sm1")).toBe(false);
    expect(result.patterns.get("sm1")).toBe("malformed_view_path");
    expect(result.patternCounts.malformed_view_path).toBe(1);
  });

  it("keeps a real reader of the same publication counted", () => {
    const ok = { ...desk, path: `/view/${ID}` };
    const rows = [ev("ok1", "page_view", 0, ok), ev("ok1", "human_signal", 3_000, ok), ev("ok1", "pdf_open", 8_000, ok)];
    const result = classifySessions(rows);
    expect(result.humanIds.has("ok1")).toBe(true);
    expect(result.patterns.has("ok1")).toBe(false);
  });
});

