import { describe, expect, it } from "vitest";
import { linkTagMetadata, summarizeFeatureAdoption, tablePdfFailureReason } from "./feature-adoption";

describe("extra link tags on a visit record", () => {
  it("keeps ref, utm_term and utm_id values but only the kind of an advertising click id", () => {
    expect(linkTagMetadata("?ref=partner&utm_term=parsha&utm_id=9&fbclid=AbC123&utm_source=wa")).toEqual({
      link_ref: "partner", link_utm_term: "parsha", link_utm_id: "9", link_click_id: "fbclid",
    });
    expect(JSON.stringify(linkTagMetadata("?gclid=secret-click-value"))).not.toContain("secret-click-value");
  });
  it("records nothing for links without these tags", () => {
    expect(linkTagMetadata("")).toEqual({});
    expect(linkTagMetadata("?utm_source=wa&utm_medium=social&ref=%20")).toEqual({});
  });
});

describe("feature adoption counts", () => {
  it("counts Favorites from existing filter_change rows without counting a retry twice", () => {
    const save = { event_id: "e1", event_name: "filter_change", session_id: "s1", metadata: { filter: "favorites", action: "save_series", series_id: "a" } };
    const result = summarizeFeatureAdoption([
      save, save,
      { event_id: "e2", event_name: "filter_change", session_id: "s1", metadata: { filter: "favorites", action: "remove_series" } },
      { event_id: "e3", event_name: "filter_change", session_id: "s2", metadata: { filter: "favorites", value: true } },
      { event_id: "e4", event_name: "filter_change", session_id: "s2", metadata: { filter: "favorites", value: false } },
      { event_id: "e5", event_name: "filter_change", session_id: "s3", metadata: { filter: "audience" } },
    ]);
    expect(result.favorites).toEqual({ saves: 1, removes: 1, viewOpens: 1, sessions: 2 });
  });

  it("counts one print copy per preparation, however often it is reopened", () => {
    const row = (id: string, action: string, attempt: string, session = "s1") =>
      ({ event_id: id, event_name: "my_table_pdf", session_id: session, metadata: { action, attempt_id: attempt } });
    const result = summarizeFeatureAdoption([
      row("1", "prepare", "a"), row("2", "ready", "a"), row("3", "open", "a"), row("4", "open", "a"), row("5", "save", "a"),
      row("6", "prepare", "b", "s2"), row("7", "failed", "b", "s2"),
      { event_id: "8", event_name: "my_table_open", session_id: "s3", metadata: {} },
    ]);
    expect(result.tablePdf).toEqual({ attempts: 2, ready: 1, failed: 1, opened: 1, saved: 1, sessions: 2 });
  });

  it("groups link tags by visit", () => {
    const result = summarizeFeatureAdoption([
      { event_id: "1", event_name: "session_start", session_id: "s1", metadata: { link_ref: "partner", link_click_id: "fbclid" } },
      { event_id: "2", event_name: "page_view", session_id: "s1", metadata: { link_ref: "partner", link_click_id: "fbclid" } },
      { event_id: "3", event_name: "page_view", session_id: "s2", metadata: { link_ref: "partner" } },
    ]);
    expect(result.linkTags.refs).toEqual([{ label: "partner", sessions: 2 }]);
    expect(result.linkTags.clickIds).toEqual([{ label: "fbclid", sessions: 1 }]);
  });
});

describe("print copy failure reason", () => {
  it("never carries the error text", () => {
    expect(tablePdfFailureReason(new Error("Couldn’t prepare “Some Title”. Try again"))).toBe("publication_unavailable");
    expect(tablePdfFailureReason(new Error("boom"))).toBe("assembly_failed");
  });
});
