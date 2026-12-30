import { describe, expect, it } from "vitest";
import {
  CLUSTER_152_USER_AGENT,
  PASSIVE_READER_MAX_VIEWER_OPENS,
  classifySessions,
  isDeclaredAgentUserAgent,
  type SessionEventRow,
} from "./human-sessions";

// Owner decision 29 Dec 2026: desktop readers who open a PDF in the embedded
// viewer and keep it on screen count as readers even without a click or scroll.
const t0 = Date.parse("2026-12-24T20:00:00Z");
const desktopChrome =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36";
function ev(
  session: string,
  name: string,
  offsetMs: number,
  extra: Partial<SessionEventRow> = {},
): SessionEventRow {
  return {
    event_name: name,
    occurred_at: new Date(t0 + offsetMs).toISOString(),
    path: `/view/abc`,
    visitor_id: `v-${session}`,
    session_id: session,
    device_type: "desktop",
    source_group: "Direct",
    user_agent: desktopChrome,
    as_organization: "Comcast Cable Communications, LLC",
    ...extra,
  };
}
/** session_start, page_view, viewer load at 1 s, then heartbeats every 15 s of the page clock. */
function viewer(
  session: string,
  heartbeatsAt: number[],
  extra: Partial<SessionEventRow> = {},
): SessionEventRow[] {
  return [
    ev(session, "session_start", 0, extra),
    ev(session, "page_view", 10, extra),
    ev(session, "pdf_open", 1_000, extra),
    ...heartbeatsAt.map((ms) => ev(session, "heartbeat", ms, extra)),
  ];
}

describe("passive desktop PDF reader rule", () => {
  it("counts a viewer that stayed on screen 15 s or more after the PDF loaded", () => {
    const r = classifySessions(viewer("reader", [15_000, 30_000]));
    expect(r.confidence.get("reader")).toBe("likely_human");
    expect(r.humanIds.has("reader")).toBe(true);
    expect(r.passiveReaderIds.has("reader")).toBe(true);
  });

  it("does not count an automatic viewer load that never stayed on screen", () => {
    const r = classifySessions(viewer("auto", []));
    expect(r.confidence.get("auto")).toBe("uncertain");
    expect(r.humanIds.has("auto")).toBe(false);
    expect(r.passiveReaderIds.size).toBe(0);
  });

  it("does not count a heartbeat that comes less than 15 s after the load", () => {
    const r = classifySessions(
      viewer("short", [15_000], {}).map((row) =>
        row.event_name === "heartbeat"
          ? { ...row, occurred_at: new Date(t0 + 14_999).toISOString() }
          : row,
      ),
    );
    expect(r.humanIds.has("short")).toBe(false);
  });

  it("ignores heartbeats from before the viewer loaded", () => {
    const rows = [
      ev("before", "session_start", 0),
      ev("before", "heartbeat", 15_000),
      ev("before", "heartbeat", 30_000),
      ev("before", "pdf_open", 31_000),
    ];
    expect(classifySessions(rows).humanIds.has("before")).toBe(false);
  });

  it("reads compacted heartbeat rows through their last occurrence", () => {
    const rows = [
      ev("compact", "page_view", 0),
      ev("compact", "pdf_open", 1_000),
      {
        ...ev("compact", "heartbeat", 15_000),
        event_count: 4,
        last_occurred_at: new Date(t0 + 60_000).toISOString(),
      },
    ];
    expect(classifySessions(rows).passiveReaderIds.has("compact")).toBe(true);
  });

  it("never counts the 29 Dec Chrome 152 Cloudflare cluster", () => {
    const r = classifySessions(
      viewer("cluster", [15_000, 30_000, 45_000], {
        user_agent: CLUSTER_152_USER_AGENT,
        as_organization: "Cloudflare, Inc.",
      }),
    );
    expect(r.humanIds.has("cluster")).toBe(false);
    expect(r.passiveReaderIds.has("cluster")).toBe(false);
  });

  it("does not treat the Chrome 152 user agent alone as the cluster", () => {
    const r = classifySessions(
      viewer("chrome152-home", [16_000, 31_000], { user_agent: CLUSTER_152_USER_AGENT }),
    );
    expect(r.humanIds.has("chrome152-home")).toBe(true);
  });

  it("does not count passive viewing on cloud infrastructure networks", () => {
    for (const org of [
      "Microsoft Corporation",
      "Amazon.com, Inc.",
      "Cloudflare, Inc.",
      "Google Cloud",
    ]) {
      const r = classifySessions(
        viewer(`infra-${org}`, [15_000, 30_000], { as_organization: org }),
      );
      expect(r.humanIds.has(`infra-${org}`), org).toBe(false);
    }
  });

  it("does not count declared crawlers, preview fetchers or AI agents", () => {
    for (const ua of [
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ChatGPT-User/1.0; +https://openai.com/bot)",
      "Mozilla/5.0 (compatible; Claude-User/1.0)",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/150.0.0.0 Safari/537.36",
    ]) {
      expect(isDeclaredAgentUserAgent(ua), ua).toBe(true);
      const r = classifySessions(viewer("agent", [15_000, 30_000], { user_agent: ua }));
      expect(r.humanIds.has("agent"), ua).toBe(false);
    }
    expect(isDeclaredAgentUserAgent(desktopChrome)).toBe(false);
  });

  it("keeps internal, Lovable and owner-excluded sessions out", () => {
    const r = classifySessions([
      ...viewer("owner", [15_000, 30_000], { is_internal: true }),
      ...viewer("preview", [15_000, 30_000], { referrer_host: "id-preview.lovable.app" }),
      ...viewer("desmoines", [15_000, 30_000], {
        as_organization: "Microsoft Corporation",
        city: "Des Moines",
        region: "Iowa",
        country: "US",
      }),
    ]);
    expect(r.confidence.get("owner")).toBe("internal_test");
    expect(r.confidence.get("preview")).toBe("internal_test");
    expect(r.confidence.get("desmoines")).toBe("suspected_automation");
    expect(r.humanIds.size).toBe(0);
  });

  it(`does not count more than ${PASSIVE_READER_MAX_VIEWER_OPENS} viewer loads with no interaction`, () => {
    const rows = [
      ev("many", "page_view", 0),
      ...Array.from({ length: PASSIVE_READER_MAX_VIEWER_OPENS + 1 }, (_, i) =>
        ev("many", "pdf_open", 1_000 + i * 2_000, { path: `/view/p${i}` }),
      ),
      ev("many", "heartbeat", 30_000),
    ];
    expect(classifySessions(rows).humanIds.has("many")).toBe(false);
  });

  it("leaves readers who clicked or showed a human signal on their existing rule", () => {
    const r = classifySessions([
      ...viewer("clicked", [15_000], {}),
      ev("clicked", "publication_click", 500),
      ...viewer("signal", [15_000], {}),
      ev("signal", "human_signal", 2_000),
    ]);
    expect(r.confidence.get("clicked")).toBe("likely_human");
    expect(r.confidence.get("signal")).toBe("likely_human");
    expect(r.passiveReaderIds.size).toBe(0);
  });

  it("is not set aside by the one-hit burst rule when the visit lasted", () => {
    const rows = Array.from({ length: 9 }, (_, i) =>
      viewer(`office-${i}`, [16_000, 31_000]),
    ).flat();
    expect(classifySessions(rows).passiveReaderIds.size).toBe(9);
  });
});
