import { describe, expect, it } from "vitest";
import { buildAnalyticsReport, type EventRow } from "./admin-analytics-canonical";
import { summarizeFeatureAdoption } from "@/lib/feature-adoption";

let n = 0;
const ev = (o: Partial<EventRow> = {}): EventRow =>
  ({
    event_name: "page_view",
    event_id: `e-${++n}`,
    occurred_at: `2026-10-08T18:${String(n % 60).padStart(2, "0")}:00Z`,
    visitor_id: "v1",
    session_id: "s1",
    is_new_visitor: true,
    path: "/",
    device_type: "mobile",
    source_group: "WhatsApp",
    user_agent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
    metadata: {},
    ...o,
  }) as EventRow;

describe("R3 feature-only segmentation", () => {
  it("separates feature-only sessions from qualified readers", () => {
    const rows = [
      // s1: qualified reader (Open PDF click) who also saved a favorite
      ev({ event_name: "session_start" }),
      ev(),
      ev({
        event_name: "publication_click",
        publication_id: "p1",
        publication_title: "P1",
        metadata: { action: "open_pdf" },
      }),
      ev({ event_name: "filter_change", metadata: { filter: "favorites", action: "save_series" } }),
      // s2: feature-only (My Table and Favorites, no Torah-use action)
      ev({ event_name: "session_start", session_id: "s2", visitor_id: "v2" }),
      ev({ session_id: "s2", visitor_id: "v2" }),
      ev({ event_name: "my_table_add", session_id: "s2", visitor_id: "v2" }),
      ev({
        event_name: "filter_change",
        session_id: "s2",
        visitor_id: "v2",
        metadata: { filter: "favorites", action: "save_series" },
      }),
      // s3: plain visit, no feature use
      ev({ event_name: "session_start", session_id: "s3", visitor_id: "v3" }),
      ev({ session_id: "s3", visitor_id: "v3" }),
    ];
    const report = buildAnalyticsReport(rows, new Set());
    expect(report.featureAdoption.segments).toEqual({
      featureSessions: 2,
      qualifiedFeatureSessions: 1,
      featureOnlySessions: 1,
    });
    // Existing figures are unchanged: both sessions still count as feature use.
    expect(report.featureAdoption.favorites.sessions).toBe(2);
    expect(report.featureAdoption.tableUse.addSessions).toBe(1);
  });

  it("adds no segments when the caller does not pass qualified sessions", () => {
    const out = summarizeFeatureAdoption([{ event_name: "my_table_add", session_id: "x" }]);
    expect(out.segments).toBeUndefined();
  });

  it("counts a session once across several features", () => {
    const out = summarizeFeatureAdoption(
      [
        { event_name: "my_table_add", session_id: "x" },
        { event_name: "my_table_open", session_id: "x", metadata: { count: 2 } },
        {
          event_name: "filter_change",
          session_id: "x",
          metadata: { filter: "favorites", value: true },
        },
      ],
      new Set(),
    );
    expect(out.segments).toEqual({
      featureSessions: 1,
      qualifiedFeatureSessions: 0,
      featureOnlySessions: 1,
    });
  });
});
