import { expect, it } from "vitest";
import { readerToolsReport } from "./reader-tools-report";

it("separates toggles, unique visitors, preparation and print-copy link clicks", () => {
  const fav = (action: string) => ({ event_name: "filter_change", visitor_id: "a", metadata: { filter: "favorites", action } });
  const rows = ["start", "failed", "start", "ready", "open", "save", "save", "other"].map(action =>
    ({ event_name: "my_table_copy", metadata: { action }, visitor_id: "b" }));
  expect(readerToolsReport([
    ...rows, fav("save_series"), fav("save_series"), fav("remove_series"),
    { event_name: "filter_change", metadata: { filter: "favorites", value: true } },
    { event_name: "filter_change", metadata: { filter: "favorites", value: false } },
    { event_name: "pdf_open", metadata: { action: "open" } },
  ])).toEqual({ saves: 2, removes: 1, views: 1, savers: 1, creators: 1, start: 2, failed: 1, ready: 1, open: 1, save: 2 });
});
