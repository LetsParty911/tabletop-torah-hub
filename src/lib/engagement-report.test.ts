import { describe, expect, it } from "vitest";
import {
  channelOf,
  channelReport,
  comparisonWindows,
  firstSeenByVisitor,
  reconcilePdfActions,
  summarizeWindow,
  type ReportRow,
} from "./engagement-report";

let n = 0;
function row(
  event_name: string,
  at: string,
  visitor: string,
  extra: Partial<ReportRow> = {},
): ReportRow {
  n += 1;
  return {
    event_id: `e${n}`,
    event_name,
    occurred_at: at,
    visitor_id: visitor,
    session_id: `${visitor}-${at.slice(0, 10)}`,
    path: "/",
    country: "US",
    device_type: "mobile",
    source_group: "Direct",
    metadata: {},
    ...extra,
  };
}
const open = (at: string, visitor: string, action: string, extra: Partial<ReportRow> = {}) =>
  row("publication_click", at, visitor, {
    publication_id: "p1",
    publication_title: "One",
    metadata: { action: "open_pdf", action_id: action },
    ...extra,
  });
const history = (rows: ReportRow[]) => ({
  priorVisitors: new Set<string>(),
  firstSeen: firstSeenByVisitor(rows),
});

describe("New York comparison windows", () => {
  // Friday 25 December 2026, 10:00 in New York.
  const [thursday, friday, week] = comparisonWindows(new Date("2026-12-25T15:00:00Z"));

  it("compares a finished Thursday in full and an unfinished Friday by the same hours", () => {
    expect(thursday).toMatchObject({
      inProgress: false,
      current: { start: "2026-12-24T05:00:00.000Z", end: "2026-12-25T05:00:00.000Z" },
      previous: { start: "2026-12-17T05:00:00.000Z", end: "2026-12-18T05:00:00.000Z" },
    });
    expect(friday).toMatchObject({
      inProgress: true,
      current: { start: "2026-12-25T05:00:00.000Z", end: "2026-12-25T15:00:00.000Z" },
      previous: { start: "2026-12-18T05:00:00.000Z", end: "2026-12-18T15:00:00.000Z" },
    });
  });

  it("covers seven completed days against the seven before", () => {
    expect(week).toMatchObject({
      current: { start: "2026-12-18T05:00:00.000Z", end: "2026-12-25T05:00:00.000Z" },
      previous: { start: "2026-12-11T05:00:00.000Z", end: "2026-12-18T05:00:00.000Z" },
    });
  });
});

describe("window summary", () => {
  const window = { start: "2026-12-18T05:00:00Z", end: "2026-12-25T05:00:00Z" };

  it("separates new from returning readers and leaves internal visits out", () => {
    const rows = [
      open("2026-12-10T12:00:00Z", "old", "a0"),
      open("2026-12-19T12:00:00Z", "old", "a1"),
      open("2026-12-19T13:00:00Z", "fresh", "a2"),
      open("2026-12-19T13:00:05Z", "fresh", "a2"),
      open("2026-12-19T14:00:00Z", "owner", "a3", { is_internal: true }),
    ];
    const summary = summarizeWindow(rows, window, history(rows));
    expect(summary).toMatchObject({
      visitors: 2,
      newVisitors: 1,
      returningVisitors: 1,
      openClicks: 2,
      pdfVisitors: 2,
    });
    expect(summary.sessions.qualified).toBe(
      summary.sessions.highConfidence + summary.sessions.likelyHuman,
    );
    expect(summary.excluded.internal).toBe(1);
    expect(summary.publications).toEqual([
      { id: "p1", title: "One", visitors: 2, opens: 2, downloads: 0 },
    ]);
    expect(summary.countries).toEqual([{ label: "US", visitors: 2 }]);
  });
});

describe("advertising channels", () => {
  it("names the three campaigns from their link tags", () => {
    expect(
      channelOf({ utm_source: "sender.net", referrer_host: null, source_group: "Email" }).channel,
    ).toBe("Sender.net email");
    expect(
      channelOf({ utm_source: "ourkehilla.", referrer_host: null, source_group: "Other Campaign" }),
    ).toEqual({ channel: "OurKehilla", detail: "ourkehilla" });
    for (const source of [
      "beit_shemesh",
      "rbs_aleph",
      "rbs_gimmel",
      "sunshine_magazine",
      "shemeshlist",
    ]) {
      expect(
        channelOf({ utm_source: source, referrer_host: null, source_group: "Other Campaign" }),
      ).toEqual({ channel: "Beit Shemesh", detail: source });
    }
    expect(channelOf({ utm_source: null, referrer_host: null, source_group: null }).channel).toBe(
      "Direct",
    );
  });

  it("keeps a whole visit under the link it arrived through", () => {
    const at = "2026-12-20T12:00:00Z";
    const rows = [
      row("page_view", at, "a", { utm_source: "rbs_aleph", source_group: "Other Campaign" }),
      open("2026-12-20T12:01:00Z", "a", "k1"),
      open("2026-12-20T12:02:00Z", "b", "k2"),
    ];
    const report = channelReport(
      rows,
      { start: "2026-12-18T05:00:00Z", end: "2026-12-25T05:00:00Z" },
      history(rows),
    );
    expect(report.find((c) => c.channel === "Beit Shemesh")).toMatchObject({
      visitors: 1,
      sessions: 1,
      newVisitors: 1,
      openClicks: 1,
      details: [{ label: "rbs_aleph", sessions: 1 }],
    });
    expect(report.find((c) => c.channel === "Direct")).toMatchObject({
      visitors: 1,
      openClicks: 1,
    });
  });
});

describe("PDF reconciliation by action id", () => {
  it("never counts a request without a server response as delivered, or a retry twice", () => {
    const at = (s: number) => `2026-12-20T12:00:${String(s).padStart(2, "0")}Z`;
    const result = (action: string | null, status: number, name = "pdf_route_result") =>
      row(name, at(30), "a", {
        metadata: action ? { action_id: action, http_status: status } : {},
      });
    const rows = [
      open(at(1), "a", "ok"),
      open(at(2), "a", "ok"),
      open(at(3), "a", "bad"),
      open(at(4), "a", "silent"),
      row("publication_click", at(5), "a", { metadata: { action: "open_pdf" } }),
      row("download", at(6), "a", { metadata: { action_id: "dl" } }),
      result("ok", 302),
      result("bad", 404),
      result("dl", 0, "download_served"),
      result("orphan", 302),
      result(null, 302),
      row("pdf_open", at(7), "a"),
    ];
    expect(
      reconcilePdfActions(rows, { start: "2026-12-20T00:00:00Z", end: "2026-12-21T00:00:00Z" }),
    ).toEqual({
      openPdf: { requested: 3, redirected: 1, failed: 1, noResult: 1, withoutActionId: 1 },
      downloads: { requested: 1, redirected: 1, failed: 0, noResult: 0, withoutActionId: 0 },
      serverResultsWithoutClick: 1,
      serverResultsWithoutActionId: 1,
      automaticViewerLoads: 1,
    });
  });
});
