import { describe, expect, it } from "vitest";
import { parshaSummaryFor, readingLine, specialLine } from "./parsha-summaries";

describe("parsha summaries", () => {
  it("finds approved summaries by canonical slug", () => {
    expect(parshaSummaryFor("shemos")?.torah).toBe("Exodus 1:1–6:1");
    expect(parshaSummaryFor("bo")?.haftarah).toBe("Jeremiah 46:13–28");
    expect(parshaSummaryFor("vayechi")).toBeNull();
    expect(parshaSummaryFor(null)).toBeNull();
  });
  it("finds Va'eira by its slug", () => {
    const vaeira = [..."vaeira va-eira vaeira".split(" ")].map(parshaSummaryFor).find(Boolean);
    expect(vaeira?.torah).toBe("Exodus 6:2–9:35");
  });
  it("builds the reading line with the Sephardi haftarah where it differs", () => {
    expect(readingLine(parshaSummaryFor("shemos")!)).toBe("Torah reading: Exodus 1:1–6:1 · Haftarah: Isaiah 27:6–28:13, 29:22–23 (Sephardi: Jeremiah 1:1–2:3)");
    expect(readingLine(parshaSummaryFor("bo")!)).toBe("Torah reading: Exodus 10:1–13:16 · Haftarah: Jeremiah 46:13–28");
  });
  it("shows a special haftarah only in its year", () => {
    const v = [..."vaeira va-eira".split(" ")].map(parshaSummaryFor).find(Boolean)!;
    expect(specialLine(v, 5787)).toBe("In 5787 (Shabbos Rosh Chodesh Shevat): maftir Numbers 28:9–15 · Haftarah Isaiah 66:1–24");
    expect(specialLine(v, 5788)).toBeNull();
    expect(specialLine(parshaSummaryFor("shemos")!, 5787)).toBeNull();
  });
});
