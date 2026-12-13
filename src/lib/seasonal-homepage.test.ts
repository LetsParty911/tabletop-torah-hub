import { describe, expect, it } from "vitest";
import { activeSeasonalTopics, keepSeasonalHomepageResource } from "./seasonal-homepage";

describe("holiday homepage lifecycle", () => {
  it("keeps Chanukah on its last Shabbos before Havdalah and retires it once the reading rolls", () => {
    const before = activeSeasonalTopics(new Date("2026-12-12T20:00:00Z"), "2026-12-12");
    const after = activeSeasonalTopics(new Date("2026-12-13T02:59:00Z"), "2026-12-19");
    expect(before?.has("Chanukah")).toBe(true);
    expect(after?.has("Chanukah")).toBe(false);
    expect(keepSeasonalHomepageResource({title:"A Chanukah Miracle in Alabama",parsha_key:"Mikeitz"}, after, false)).toBe(false);
    expect(keepSeasonalHomepageResource({title:"Sweeter Than Honey",publication_id:"0a9786e9-79ef-49a6-93e9-63fb2c52f781",description:"Chanukah stories and Torah lessons to read aloud"},after,false)).toBe(false);
    expect(keepSeasonalHomepageResource({title:"The Illustrated Parsha",description:"A Zos Chanukah connection",parsha_key:"Mikeitz"},after,true)).toBe(true);
    expect(keepSeasonalHomepageResource({title:"Ordinary Weekly Sheet",description:"Torah ideas for Chanukah and the whole year"},after,false)).toBe(true);
    expect(keepSeasonalHomepageResource({title:"Holiday original",parsha_key:"Chanukah"},after,true)).toBe(false);
  });
  it("keeps preparation and active dates and retires other holiday collections after their end", () => {
    expect(activeSeasonalTopics(new Date("2026-12-01T15:00:00Z"),"2026-12-05")?.has("Chanukah")).toBe(true);
    expect(activeSeasonalTopics(new Date("2026-10-04T15:00:00Z"),"2026-10-10")?.has("Sukkos")).toBe(true);
    expect(activeSeasonalTopics(new Date("2026-10-05T15:00:00Z"),"2026-10-10")?.has("Sukkos")).toBe(false);
    expect(keepSeasonalHomepageResource({title:"Pesach selection",parsha_key:"Pesach"},new Set(),false)).toBe(false);
    expect(keepSeasonalHomepageResource({title:"Pesach selection",parsha_key:"Pesach"},null,false)).toBe(true);
  });
});
