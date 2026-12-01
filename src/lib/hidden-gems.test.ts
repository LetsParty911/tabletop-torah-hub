import { describe, expect, it } from "vitest";
import fixtures from "./hidden-gems.fixtures.json";
import { datedHiddenGem, gematria, hiddenGemEditionSchema, homepageHiddenGem, type HomepageGemContext } from "./hidden-gems";
import { readingDateAfterHavdalah, resolveReadingFromHebcal, upcomingShabbosDate } from "./hebcal";
const editions = fixtures.map(row => hiddenGemEditionSchema.parse(row));
const gems = editions.map(datedHiddenGem);
const context: HomepageGemContext = { normalizedCollectionKey:"Vayeishev", activeParshaKey:"Vayeishev", isFallback:false, isYomTov:false, readingDate:"2026-12-05" };
describe("Editorial Hidden Gems", () => {
  it("preserves both legacy direct slugs", () => { expect(gems[0]?.slug).toBe("the-400-shekel-secret"); expect(gems[1]?.slug).toBe("fire-and-straw-hidden-in-one-word"); });
  it.each([["סלם","סיני",130],["לי שור","שנולד יוסף",546],["זקנים","רז",207]] as const)("verifies %s and %s are %i", (a,b,value) => { expect(gematria(a)).toBe(value); expect(gematria(b)).toBe(value); });
  it("keeps the Torah spelling סלם without a vav", () => { expect(gems[2]?.equations[0]?.hebrew).toBe("סלם"); expect(gematria("סולם")).toBe(136); });
  it("binds each new edition to its approved reading date", () => { expect(gems.slice(2).map(g=>[g.parshaKey,g.readingDate])).toEqual([["vayetzei","2026-11-21"],["vayishlach","2026-11-28"],["vayeishev","2026-12-05"]]); });
  it("shows current Vayeishev, not prior Vayishlach", () => { expect(homepageHiddenGem(context,new Date("2026-12-01T02:00:00Z"),gems)?.title).toBe("The Secret Hidden in One Word"); });
  it("requires a known valid date, reconciling contradictory old null-date tests", () => { for(const readingDate of [null,"invalid","2026-02-31"]) expect(homepageHiddenGem({...context,readingDate},new Date("2026-12-01"),gems)).toBeUndefined(); });
  it("rejects mismatched active parsha and fallback readings", () => { expect(homepageHiddenGem({...context,activeParshaKey:"Toldos"},new Date("2026-12-01"),gems)).toBeUndefined(); expect(homepageHiddenGem({...context,isFallback:true},new Date("2026-12-01"),gems)).toBeUndefined(); });
  it("does not reuse last year's edition", () => { expect(homepageHiddenGem({...context,readingDate:"2027-12-25"},new Date("2027-12-21"),gems)).toBeUndefined(); });
  it("rolls over in Eastern time, not UTC midnight", () => { expect(upcomingShabbosDate(new Date("2026-12-06T04:59:00Z"))).toBe("2026-12-05"); expect(upcomingShabbosDate(new Date("2026-12-06T05:00:00Z"))).toBe("2026-12-12"); });
  it("uses shared Havdalah rollover", () => { expect(readingDateAfterHavdalah(new Date("2026-12-05T23:00:00Z"),{items:[{category:"havdalah",title:"Havdalah",date:"2026-12-05T17:20:00-05:00"}],range:null})).toBe("2026-12-12"); });
  it("normal Shabbos Chanukah retains Vayeishev despite special maftir", () => { const reading=resolveReadingFromHebcal({items:[{category:"holiday",subcat:"major",yomtov:false,title:"Chanukah",date:"2026-12-05"},{category:"parashat",title:"Parashat Vayeshev",date:"2026-12-05"}],range:null},new Date("2026-12-01")); expect(reading.parshaKey).toBe("Vayeishev"); expect(homepageHiddenGem({...context,activeParshaKey:reading.parshaKey},new Date("2026-12-01"),gems)?.readingDate).toBe("2026-12-05"); });
  it("does not replace actual Yom Tov with a regular parsha", () => { expect(homepageHiddenGem({...context,isYomTov:true},new Date("2026-12-01"),gems)).toBeUndefined(); });
  it("rejects missing editorial fields, unchecked sources, invalid dates and incorrect equations", () => {
    const base=editions[4]; if(!base) throw new Error("Missing fixture");
    expect(hiddenGemEditionSchema.safeParse({...base,question:""}).success).toBe(false);
    expect(hiddenGemEditionSchema.safeParse({...base,sourceVerified:false}).success).toBe(false);
    expect(hiddenGemEditionSchema.safeParse({...base,readingDate:"2026-12-06"}).success).toBe(false);
    expect(hiddenGemEditionSchema.safeParse({...base,content:{...base.content,equations:[{hebrew:"סולם",value:130,label:"Invalid spelling"},{hebrew:"סיני",value:130,label:"Sinai"}]}}).success).toBe(false);
  });
});
