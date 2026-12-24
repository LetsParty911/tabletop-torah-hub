import { describe, expect, it } from "vitest";
import { availableSharedIds, hasTableShareHash, moveTableIssue, parseTableShareLink, tableShareLink } from "./shabbos-table-selection";

const origin = "https://torahforthetable.com";
describe("ordered table selection links", () => {
  it("moves without mutating the original and respects list boundaries", () => {
    const ids = ["a", "b", "c"];
    expect(moveTableIssue(ids, "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveTableIssue(ids, "b", 1)).toEqual(["a", "c", "b"]);
    expect(moveTableIssue(ids, "a", -1)).toBe(ids);
    expect(moveTableIssue(ids, "c", 1)).toBe(ids);
    expect(moveTableIssue(ids, "missing", 1)).toBe(ids);
    expect(ids).toEqual(["a", "b", "c"]);
  });
  it("round-trips unique ordered IDs in a fragment and never a query", () => {
    const link = tableShareLink(origin, "vayechi-5787", ["b", "a", "b"])!;
    expect(new URL(link).search).toBe("");
    expect(hasTableShareHash(new URL(link).hash)).toBe(true);
    expect(parseTableShareLink(link, origin)).toEqual({ week: "vayechi-5787", ids: ["b", "a"] });
  });
  it("rejects malformed, off-origin, wrong path, unsafe or oversized input", () => {
    const good = tableShareLink(origin, "week", ["a"])!;
    expect(parseTableShareLink(good.replace(origin, "https://other.test"), origin)).toBeNull();
    expect(parseTableShareLink(good.replace("/#", "/archive#"), origin)).toBeNull();
    expect(parseTableShareLink(origin + "/#my-shabbos-table=%", origin)).toBeNull();
    expect(tableShareLink(origin, "week", ["../admin"])).toBeNull();
    expect(tableShareLink(origin, "week", Array.from({ length: 51 }, (_, i) => String(i)))).toBeNull();
    expect(parseTableShareLink("x".repeat(5001), origin)).toBeNull();
  });
  it("never imports inaccessible IDs or an edition mismatch", () => {
    const shared = { week: "week", ids: ["b", "gone", "a"] };
    expect(availableSharedIds(shared, "week", ["a", "b", "c"])).toEqual(["b", "a"]);
    expect(availableSharedIds(shared, "next-week", ["a", "b"])).toEqual([]);
  });
});
