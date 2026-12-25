import { describe, expect, it } from "vitest";
import { dayKind, evaluateDailyHealth } from "./analytics-health-daily";
import type { ReportRow } from "./engagement-report";

let n = 0;
function visit(
  day: string,
  visitor: string,
  events: string[] = [
    "session_start",
    "page_view",
    "publication_impression",
    "publication_click",
    "pdf_route_result",
  ],
): ReportRow[] {
  return events.map((event_name, i) => {
    n += 1;
    return {
      event_id: `h${n}`,
      event_name,
      occurred_at: `${day}T15:00:${String(i).padStart(2, "0")}Z`,
      visitor_id: visitor,
      session_id: `${visitor}-${day}`,
      path: "/",
      source_group: "Direct",
      metadata:
        event_name === "publication_click"
          ? { action: "open_pdf", action_id: `${visitor}-${day}` }
          : event_name === "pdf_route_result"
            ? { action_id: `${visitor}-${day}`, http_status: 302 }
            : {},
    };
  });
}
const crowd = (day: string, size: number, events?: string[]) =>
  Array.from({ length: size }, (_, i) => visit(day, `v${i}`, events)).flat();
// Thursdays before 24 December 2026.
const usual = ["2026-12-17", "2026-12-10", "2026-12-03"].flatMap((day) => crowd(day, 30));
const status = (rows: ReportRow[], day: string, name: string) =>
  evaluateDailyHealth(rows, day).checks.find((c) => c.name === name)!.status;

describe("day kind", () => {
  it("recognises Shabbos, Yom Tov and closures", () => {
    expect(dayKind("2026-12-26")).toBe("shabbos");
    expect(dayKind("2026-12-24")).toBe("normal");
    expect(dayKind("2027-04-22")).toBe("yom_tov"); // 15 Nisan
    expect(dayKind("2026-10-05")).toBe("normal"); // Chol Hamoed
    expect(dayKind("2026-12-24", ["2026-12-24"])).toBe("closure");
  });
});

describe("daily tracking health", () => {
  it("is quiet on an ordinary day", () => {
    expect(evaluateDailyHealth([...usual, ...crowd("2026-12-24", 28)], "2026-12-24").status).toBe(
      "ok",
    );
  });

  it("flags a missing event type and a sharp decline", () => {
    const rows = [
      ...usual,
      ...crowd("2026-12-24", 5, ["session_start", "page_view", "publication_click"]),
    ];
    expect(status(rows, "2026-12-24", "Missing events")).toBe("attention");
    expect(status(rows, "2026-12-24", "Unexpected decline")).toBe("attention");
  });

  it("does not judge volume on Shabbos", () => {
    const saturdays = ["2026-12-19", "2026-12-12", "2026-12-05"].flatMap((day) => crowd(day, 30));
    const health = evaluateDailyHealth([...saturdays, ...crowd("2026-12-26", 1)], "2026-12-26");
    expect(health.dayKind).toBe("shabbos");
    expect(health.checks.filter((c) => c.status === "skipped").map((c) => c.name)).toEqual([
      "Missing events",
      "Unexpected decline",
    ]);
    expect(health.status).toBe("ok");
  });

  it("flags repeated events, repeated missing pages and unanswered downloads", () => {
    const day = "2026-12-24";
    const today = crowd(day, 30);
    const repeats = today
      .filter((r) => r.event_name === "page_view")
      .slice(0, 8)
      .map((r) => ({ ...r, event_id: `${r.event_id}-again` }));
    const extra = Array.from(
      { length: 6 },
      (_, i): ReportRow => ({
        event_id: `x${i}`,
        event_name: "download",
        occurred_at: `${day}T16:00:0${i}Z`,
        visitor_id: "v0",
        session_id: `v0-${day}`,
        path: "/",
        metadata: { action_id: `lost-${i}` },
      }),
    );
    const missing = Array.from(
      { length: 3 },
      (_, i): ReportRow => ({
        event_id: `m${i}`,
        event_name: "error",
        occurred_at: `${day}T17:00:0${i}Z`,
        visitor_id: "v1",
        session_id: `v1-${day}`,
        path: "/gone",
        metadata: { error_code: "not_found" },
      }),
    );
    const rows = [...usual, ...today, ...repeats, ...extra, ...missing];
    expect(status(rows, day, "Duplicate events")).toBe("attention");
    expect(status(rows, day, "Broken routes")).toBe("attention");
    expect(status(rows, day, "Delivery failures")).toBe("attention");
  });
});
