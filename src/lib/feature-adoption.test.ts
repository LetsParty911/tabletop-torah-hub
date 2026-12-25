import { describe, expect, it } from "vitest";
import { linkTagMetadata, summarizeFeatureAdoption, summarizeReaderAdoption, tablePdfFailureReason } from "./feature-adoption";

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

describe("readers versus actions for Favorites and My Shabbos Table", () => {
  const row = (id: string, event_name: string, visitor_id: string, metadata: Record<string, unknown>) =>
    ({ event_id: id, event_name, visitor_id, session_id: `s-${visitor_id}`, metadata });

  it("separates distinct readers from total actions and counts later engagement", () => {
    const { favorites } = summarizeReaderAdoption([
      row("1", "filter_change", "a", { filter: "favorites", action: "save_series" }),
      row("2", "filter_change", "a", { filter: "favorites", action: "save_series" }),
      row("3", "filter_change", "b", { filter: "favorites", action: "save_series" }),
      row("4", "filter_change", "a", { filter: "favorites", action: "remove_series" }),
      row("5", "filter_change", "a", { filter: "favorites", value: true }),
      row("6", "publication_click", "a", { action: "open_pdf", action_id: "x", favorite_series: true }),
      row("7", "download", "a", { action_id: "y", favorites_view: true }),
      row("8", "publication_click", "c", { action: "open_pdf", action_id: "z" }),
    ]);
    expect(favorites).toEqual({
      users: 2, addUsers: 2, removeUsers: 1, viewUsers: 1, engagedUsers: 1,
      repeatSessionUsers: 0, repeatDayUsers: 0,
      adds: 3, removes: 1, viewOpens: 1, engagements: 2,
    });
  });

  it("counts one PDF once when the same attempt is opened twice", () => {
    const pdf = (id: string, visitor: string, action: string, attempt: string, extra = {}) =>
      row(id, "my_table_pdf", visitor, { action, attempt_id: attempt, count: 2, ...extra });
    const { table } = summarizeReaderAdoption([
      pdf("1", "a", "prepare", "t1"), pdf("2", "a", "ready", "t1", { pages: 4 }),
      pdf("3", "a", "open", "t1", { pages: 4 }), pdf("4", "a", "open", "t1", { pages: 4 }),
      pdf("5", "b", "prepare", "t2"), pdf("6", "b", "failed", "t2"),
      pdf("7", "c", "prepare", "t3"),
      row("8", "my_table_add", "d", { issue_id: "p" }),
    ]);
    expect(table).toMatchObject({
      users: 4, addUsers: 1, prepareUsers: 3, successUsers: 1,
      attempts: 3, ready: 1, failed: 1, unfinished: 1, opened: 1, saved: 0,
      repeatPdfEvents: 1, pagesGenerated: 4, successRate: 0.5,
      collectionSizes: [{ size: 2, attempts: 3 }],
    });
  });
});
