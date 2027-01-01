import { describe, expect, it } from "vitest";
import {
  buildInstallCalendarReport,
  classifyRow,
  type InstallCalendarRow,
} from "./install-calendar-report";

let seq = 0;
function row(
  session: string,
  event_name: string,
  occurred_at: string,
  extra: Partial<InstallCalendarRow> = {},
): InstallCalendarRow {
  seq += 1;
  return {
    event_id: `e-${seq}`,
    event_name,
    occurred_at,
    session_id: session,
    visitor_id: "v-" + session,
    path: "/",
    device_type: "mobile",
    source_group: "WhatsApp",
    as_organization: "Verizon Business",
    is_internal: false,
    country: "US",
    region: "NJ",
    city: "Passaic",
    user_agent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    ...extra,
  };
}
// Thursday Dec 31, 2026, 11:00 AM in New York.
const NOW = Date.parse("2026-12-31T16:00:00Z");
const FEATURE = new Set(["cta_impression", "app_install", "calendar_reminder", "outbound_click"]);
const report = (rows: InstallCalendarRow[]) =>
  buildInstallCalendarReport(
    rows.filter((r) => FEATURE.has(r.event_name ?? "") || r.utm_source),
    rows,
    NOW,
  );

/** A reader's visit: page view, scroll, heartbeat, a real pointer signal. */
const visit = (s: string, at: string, extra: Partial<InstallCalendarRow> = {}) => {
  const t = Date.parse(at);
  const iso = (ms: number) => new Date(t + ms).toISOString();
  return [
    row(s, "session_start", iso(0), { is_new_visitor: true, ...extra }),
    row(s, "page_view", iso(0), extra),
    row(s, "cta_impression", iso(0), {
      ...extra,
      metadata: { feature: "install_app", placement: "header" },
    }),
    row(s, "cta_impression", iso(0), {
      ...extra,
      metadata: { feature: "calendar_reminder", placement: "homepage" },
    }),
    row(s, "human_signal", iso(3_000), extra),
    row(s, "scroll_depth", iso(8_000), extra),
    row(s, "heartbeat", iso(15_000), extra),
    row(s, "heartbeat", iso(30_000), extra),
  ];
};

describe("P23 install and calendar report", () => {
  it("reads every record kind and ignores malformed ones", () => {
    expect(
      classifyRow(
        row("a", "cta_impression", "2026-12-31T15:00:00Z", {
          metadata: { feature: "install_app", placement: "pdf_return" },
        }),
      ),
    ).toBeNull();
    expect(
      classifyRow(
        row("a", "app_install", "2026-12-31T15:00:00Z", {
          metadata: { action: "button_click", placement: "signup" },
        }),
      ),
    ).toEqual({ feature: "install", step: "click", placement: "homepage" });
    expect(
      classifyRow(
        row("a", "calendar_reminder", "2026-12-31T15:00:00Z", {
          metadata: { action: "provider_click", placement: "pdf_return", provider: "ics" },
        }),
      ),
    ).toMatchObject({ feature: "calendar", step: "ics", placement: "pdf_return" });
    expect(
      classifyRow(
        row("a", "outbound_click", "2026-12-31T15:00:00Z", {
          metadata: { target_host: "www.google.com" },
        }),
      ),
    ).toBeNull();
    expect(
      classifyRow(row("a", "page_view", "2026-12-31T15:00:00Z", { utm_source: "Calendar" })),
    ).toMatchObject({ step: "return" });
  });

  it("counts the install funnel without treating accepted as installed", () => {
    const at = "2026-12-31T15:00:00Z";
    const rows = [
      ...visit("a", at),
      row("a", "app_install", "2026-12-31T15:00:20Z", {
        metadata: { action: "button_click", placement: "header" },
      }),
      row("a", "app_install", "2026-12-31T15:00:21Z", {
        metadata: { action: "prompt_shown", placement: "header" },
      }),
      row("a", "app_install", "2026-12-31T15:00:25Z", {
        metadata: { action: "prompt_accepted", placement: "header" },
      }),
      ...visit("b", "2026-12-31T14:00:00Z"),
      row("b", "app_install", "2026-12-31T14:00:20Z", {
        metadata: { action: "button_click", placement: "header" },
      }),
      row("b", "app_install", "2026-12-31T14:00:21Z", {
        metadata: { action: "instructions_shown", placement: "header" },
      }),
    ];
    const t = report(rows).ranges.today.totals.install;
    expect(t).toMatchObject({
      seenVisitors: 2,
      tapVisitors: 2,
      taps: 2,
      instructionsVisitors: 1,
      promptShown: 1,
      promptAccepted: 1,
      browserInstalled: 0,
      tapRate: 1,
    });
  });

  it("counts one Google tap when both the reminder record and the link record exist", () => {
    const rows = [
      ...visit("a", "2026-12-31T15:00:00Z"),
      row("a", "calendar_reminder", "2026-12-31T15:00:20Z", {
        metadata: { action: "options_open", placement: "homepage" },
      }),
      row("a", "calendar_reminder", "2026-12-31T15:00:22Z", {
        metadata: { action: "provider_click", placement: "homepage", provider: "google" },
      }),
      row("a", "outbound_click", "2026-12-31T15:00:22.300Z", {
        metadata: { target_host: "calendar.google.com" },
      }),
      // Before this update only the link record exists; it still counts.
      ...visit("h", "2026-12-26T18:00:00Z", { is_new_visitor: false }),
      row("h", "outbound_click", "2026-12-26T18:00:20Z", {
        metadata: { target_host: "calendar.google.com" },
      }),
    ];
    const r = report(rows);
    expect(r.ranges.today.totals.calendar).toMatchObject({
      openVisitors: 1,
      googleTaps: 1,
      googleVisitors: 1,
      choiceVisitors: 1,
    });
    expect(r.ranges.all.totals.calendar.googleTaps).toBe(2);
    expect(r.trackingSince.googleTaps).toBe("2026-12-25T17:43:00.000Z");
  });

  it("sets aside Darka's audit address and owner test sessions but keeps the raw records", () => {
    const rows = [
      ...visit("darka", "2026-12-31T15:00:00Z", { ip_address: "45.63.18.99" }),
      row("darka", "app_install", "2026-12-31T15:00:20Z", {
        ip_address: "45.63.18.99",
        metadata: { action: "button_click", placement: "header" },
      }),
    ];
    const today = report(rows).ranges.today;
    expect(today.totals.install.tapVisitors).toBe(0);
    expect(today.setAside.internal).toBe(1);
    expect(today.rawRecords).toBeGreaterThan(0);
  });

  it("splits periods at Eastern midnight and Sunday week start", () => {
    const rows = [
      // 11:30 PM ET Wednesday Dec 30 = 04:30Z Dec 31: yesterday, not today.
      ...visit("late", "2026-12-31T04:30:00Z"),
      row("late", "calendar_reminder", "2026-12-31T04:30:20Z", {
        metadata: { action: "provider_click", placement: "pdf_return", provider: "ics" },
      }),
      // Saturday Dec 26 ET: last week.
      ...visit("shabbos", "2026-12-26T20:00:00Z"),
      row("shabbos", "calendar_reminder", "2026-12-26T20:00:20Z", {
        metadata: { action: "provider_click", placement: "homepage", provider: "ics" },
      }),
    ];
    const r = report(rows).ranges;
    expect(r.today.totals.calendar.icsTaps).toBe(0);
    expect(r.yesterday.totals.calendar).toMatchObject({ icsTaps: 1, icsPdfReturn: 1 });
    expect(r.week.totals.calendar.icsTaps).toBe(1);
    expect(r.previousWeek.totals.calendar).toMatchObject({ icsTaps: 1, icsHomepage: 1 });
    expect(r.all.totals.calendar.icsTaps).toBe(2);
  });

  it("breaks counted visitors down by new/returning, device, system, browser and placement", () => {
    const desktop =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0";
    const rows = [
      ...visit("a", "2026-12-31T15:00:00Z"),
      row("a", "app_install", "2026-12-31T15:00:20Z", {
        metadata: { action: "button_click", placement: "header" },
      }),
      ...visit("d", "2026-12-31T13:00:00Z", {
        device_type: "desktop",
        user_agent: desktop,
        is_new_visitor: false,
      }),
      row("d", "calendar_reminder", "2026-12-31T13:00:20Z", {
        device_type: "desktop",
        user_agent: desktop,
        metadata: { action: "provider_click", placement: "homepage", provider: "ics" },
      }),
    ];
    const today = report(rows).ranges.today;
    expect(today.byVisitorType.map((g) => g.label).sort()).toEqual(["New", "Returning"]);
    expect(today.byOs.find((g) => g.label === "iOS")?.installTapped).toBe(1);
    expect(today.byBrowser.find((g) => g.label === "Edge")?.calendarChose).toBe(1);
    expect(today.byPlacement.find((g) => g.label === "Header button")?.installTapped).toBe(1);
  });

  it("counts visits from the tagged calendar link and leaves tracking starts empty before data", () => {
    const empty = report([]);
    expect(empty.trackingSince.installTaps).toBeNull();
    expect(empty.trackingSince.impressions).toBeNull();
    const rows = visit("ret", "2026-12-31T14:05:00Z", { utm_source: "calendar" });
    expect(report(rows).ranges.today.totals.calendar).toMatchObject({
      returnVisitors: 1,
      returnVisits: 1,
    });
  });

  it("ignores records from before the report start and repeated event ids", () => {
    const old = row("o", "outbound_click", "2026-12-20T15:00:00Z", {
      metadata: { target_host: "calendar.google.com" },
    });
    const tap = row("a", "app_install", "2026-12-31T15:00:20Z", {
      metadata: { action: "button_click", placement: "header" },
    });
    const r = report([
      ...visit("o", "2026-12-20T14:59:00Z"),
      old,
      ...visit("a", "2026-12-31T15:00:00Z"),
      tap,
      { ...tap },
    ]);
    expect(r.ranges.all.totals.calendar.googleTaps).toBe(0);
    expect(r.ranges.today.totals.install.taps).toBe(1);
  });
});

import { classifySessions } from "./human-sessions";

describe("P23 impressions never inflate visitors", () => {
  it("an impression stamped at its page view leaves every visit's classification unchanged", () => {
    // A rapid passive desktop start (the shared rule flags it) and an ordinary reader.
    const bot = (withImpression: boolean) => {
      const base = {
        device_type: "desktop",
        source_group: "Direct",
        as_organization: "Example Cloud",
        user_agent: "Mozilla/5.0 (Windows NT 10.0) Chrome/131.0",
      };
      return [
        row("bot", "session_start", "2026-12-31T15:00:00.000Z", base),
        row("bot", "page_view", "2026-12-31T15:00:00.000Z", base),
        row("bot", "human_signal", "2026-12-31T15:00:00.040Z", base),
        ...(withImpression
          ? [
              row("bot", "cta_impression", "2026-12-31T15:00:00.000Z", {
                ...base,
                metadata: { feature: "install_app", placement: "header" },
              }),
            ]
          : []),
      ];
    };
    const reader = visit("reader", "2026-12-31T15:00:00Z").filter(
      (r) => r.event_name !== "cta_impression",
    );
    const without = classifySessions([...bot(false), ...reader]);
    const withIt = classifySessions([
      ...bot(true),
      ...reader,
      ...visit("reader", "2026-12-31T15:00:00Z").filter((r) => r.event_name === "cta_impression"),
    ]);
    expect([...withIt.confidence]).toEqual([...without.confidence]);
    expect([...withIt.humanIds].sort()).toEqual([...without.humanIds].sort());
    expect(without.ruleFlagged.has("bot")).toBe(true);
    expect(withIt.ruleFlagged.has("bot")).toBe(true);
    expect(withIt.humanIds.has("reader")).toBe(true);
  });

  it("an impression alone is not a deliberate action in this report", () => {
    const base = {
      device_type: "desktop",
      source_group: "Direct",
      as_organization: "Example Cloud",
    };
    const rows = [
      row("p", "session_start", "2026-12-31T15:00:00.000Z", base),
      row("p", "page_view", "2026-12-31T15:00:00.000Z", base),
      row("p", "human_signal", "2026-12-31T15:00:00.040Z", base),
      row("p", "cta_impression", "2026-12-31T15:00:00.000Z", {
        ...base,
        metadata: { feature: "install_app", placement: "header" },
      }),
    ];
    const today = report(rows).ranges.today;
    expect(today.totals.install.seenVisitors).toBe(0);
    expect(today.setAside.automated + today.setAside.unverified).toBe(1);
  });
});

describe("P23 historic and current coverage", () => {
  it("counts taps without exposure but never adds them to conversions", () => {
    const at = "2026-12-31T14:00:00Z";
    const rows = [
      ...visit("a", at),
      ...visit("b", at).filter((r) => r.event_name !== "cta_impression"),
      row("b", "outbound_click", at, { metadata: { target_host: "calendar.google.com" } }),
      row("b", "app_install", at, { metadata: { action: "button_click", placement: "header" } }),
      row("a", "calendar_reminder", at, {
        metadata: { action: "provider_click", provider: "google", placement: "homepage" },
      }),
      row("a", "outbound_click", at, { metadata: { target_host: "calendar.google.com" } }),
    ];
    const r = report(rows);
    expect(r.trackingSince.calendarChoices).toBeNull();
    expect(r.ranges.today.totals.calendar).toMatchObject({ choiceRate: 1, googleTaps: 2 });
    expect(r.ranges.today.totals.install).toMatchObject({ tapRate: 0, taps: 1 });
    expect(r.ranges.today.rawRecords).toBe(6);
  });
  it("P42: dates the calendar button from its own first impression, not the older Install App card", () => {
    const rows = [
      // the Install App card was already live on 28 Dec
      row("old", "session_start", "2026-12-28T14:00:00Z", { is_new_visitor: true }),
      row("old", "cta_impression", "2026-12-28T14:00:00Z", {
        metadata: { feature: "install_app", placement: "header" },
      }),
      // the calendar button's first impression: 31 Dec 3:52 PM New York time
      row("new", "session_start", "2026-12-31T20:52:00Z", { is_new_visitor: true }),
      row("new", "cta_impression", "2026-12-31T20:52:00Z", {
        metadata: { feature: "calendar_reminder", placement: "homepage" },
      }),
    ];
    const r = report(rows);
    expect(r.trackingSince.impressions).toBe("2026-12-28T14:00:00.000Z");
    expect(r.trackingSince.calendarButtonSeen).toBe("2026-12-31T20:52:00.000Z");
    expect(r.trackingSince.calendarChoices).toBeNull();
  });
  it("a browser new yesterday can return today", () => {
    const days = report([
      ...visit("one", "2026-12-30T14:00:00Z"),
      ...visit("two", "2026-12-31T14:00:00Z", { visitor_id: "v-one", is_new_visitor: false }),
    ]).ranges;
    expect(days.yesterday.byVisitorType.map((g) => g.label)).toEqual(["New"]);
    expect(days.today.byVisitorType.map((g) => g.label)).toEqual(["Returning"]);
  });
});
