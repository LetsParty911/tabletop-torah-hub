import { describe, expect, it } from "vitest";
import { canonicalParshaRouteSlug } from "@/lib/parsha-route-alias";
import { parshaSpellingCorrection, readingNameFor } from "@/lib/parsha-search-aliases";

describe("canonicalParshaRouteSlug", () => {
  it.each([
    ["shemot", "shemos"],
    ["vayehi", "vayechi"],
    ["shmos", "shemos"],
    ["Shemos", "shemos"],
    ["ki-tisa", "ki-sisa"],
    ["lekh-lekha", "lech-lecha"],
    ["vaera", "vaeira"],
    ["vayakhel-pikudei", "vayakhel-pekudei"],
    ["acharei-mot-kedoshim", "acharei-mos-kedoshim"],
    ["שמות", "shemos"],
    ["שְׁמוֹת", "shemos"],
    [encodeURIComponent("שְׁמוֹת"), "shemos"],
    ["כי-תשא", "ki-sisa"],
    ["פרשת-ויחי", "vayechi"],
    [encodeURIComponent("לֶךְ־לְךָ"), "lech-lecha"],
  ])("%s -> %s", (input, expected) => {
    expect(canonicalParshaRouteSlug(input)).toBe(expected);
  });

  it.each(["shemos", "vayakhel-pekudei", "lech-lecha", "not-a-parsha", "pesach", "", "פסח"])(
    "leaves %s alone",
    (input) => {
      expect(canonicalParshaRouteSlug(input)).toBeNull();
    },
  );
});

describe("Hebrew names in search", () => {
  it("names a reading from Hebrew with or without nikud", () => {
    expect(readingNameFor("וַיְחִי")).toBe("Vayechi");
    expect(readingNameFor("בראשית")).toBe("Bereishis");
  });
  it("still corrects Latin spellings inside a query", () => {
    expect(parshaSpellingCorrection("shemot vort")?.display).toBe("Shemos");
    expect(parshaSpellingCorrection("דבר תורה שְׁמוֹת")?.display).toBe("Shemos");
  });
});
