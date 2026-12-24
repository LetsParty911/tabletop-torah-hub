import { describe, expect, it } from "vitest";
import { buildSharedTableUrl, moveTableItem, packetPageRanges, parseSharedTableParam, resolveSharedTable, sharedTableWhatsAppHref, TABLE_SHARE_PARAM } from "./shabbos-table";

const A = "0f80d083-0969-4f2d-8cc2-0900ba92c0fd";
const B = "1c883acf-6c34-43ad-a523-ea5f19ac1d0e";
const C = "f0d80133-77d6-4ff4-9c50-6947b7d819cf";
const issues = [
  { id: A, title: "In the Margins", page_count: 3 },
  { id: B, title: "Chizkuni", page_count: 1 },
  { id: C, title: "Ramban", page_count: null },
];

describe("My Shabbos Table order", () => {
  it("moves a selection up or down by one place", () => {
    expect(moveTableItem([A, B, C], 2, -1)).toEqual([A, C, B]);
    expect(moveTableItem([A, B, C], 0, 1)).toEqual([B, A, C]);
  });
  it("leaves the order alone at either end", () => {
    expect(moveTableItem([A, B, C], 0, -1)).toEqual([A, B, C]);
    expect(moveTableItem([A, B, C], 2, 1)).toEqual([A, B, C]);
  });
  it("shows where each selection falls in the packet until a page count is unknown", () => {
    expect(packetPageRanges([issues[1]!, issues[0]!, issues[2]!, issues[1]!])).toEqual(["page 1", "pages 2–4", null, null]);
  });
});

describe("shared My Shabbos Table links", () => {
  it("keeps the sender's order through the link", () => {
    const url = buildSharedTableUrl("https://torahforthetable.com", [C, A, B], "whatsapp");
    const parsed = parseSharedTableParam(new URL(url).searchParams.get(TABLE_SHARE_PARAM));
    expect(parsed).toEqual({ ids: [C, A, B], invalid: false });
    expect(resolveSharedTable(parsed, issues).items.map((item) => item.id)).toEqual([C, A, B]);
    expect(new URL(url).hash).toBe("#this-weeks-collection");
    expect(new URL(url).searchParams.get("utm_source")).toBe("whatsapp");
  });
  it("drops malformed and repeated entries without accepting anything else", () => {
    expect(parseSharedTableParam(`${A}.<script>.${A}.../etc/passwd.${B}`)).toEqual({ ids: [A, B], invalid: true });
    expect(parseSharedTableParam("")).toEqual({ ids: [], invalid: true });
    expect(parseSharedTableParam("x".repeat(2001))).toEqual({ ids: [], invalid: true });
    expect(parseSharedTableParam(null)).toEqual({ ids: [], invalid: false });
  });
  it("leaves out publications that are no longer in the collection", () => {
    const gone = "99999999-9999-4999-8999-999999999999";
    const resolved = resolveSharedTable(parseSharedTableParam(`${B}.${gone}.${A}`), issues);
    expect(resolved.items.map((item) => item.id)).toEqual([B, A]);
    expect(resolved.unavailable).toBe(1);
  });
  it("writes a WhatsApp message that carries the link", () => {
    const url = buildSharedTableUrl("https://torahforthetable.com", [A], "whatsapp");
    expect(decodeURIComponent(sharedTableWhatsAppHref("Vayechi", [issues[0]!], url))).toContain(`1 publication from Torah For The Table, ready to print: ${url}`);
  });
});
