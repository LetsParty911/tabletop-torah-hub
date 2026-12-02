import { describe, expect, it } from "vitest";
import { pdfDisplayTitle } from "./pdf-display-title";

describe("individual weekly article titles", () => {
  it("shows each week's uploaded title, not the recurring slot name", () => {
    expect(pdfDisplayTitle(
      "R' Yehuda Zev Klein — Candies For Trying",
      "R' Yehuda Zev Klein — Dvar Torah 1",
      "4d5f000c-6e90-4d58-aa9f-fd73fc005115",
    )).toBe("R' Yehuda Zev Klein — Candies For Trying");
    expect(pdfDisplayTitle(
      "R' Yehuda Zev Klein — Inspirational Mute Button",
      "R' Yehuda Zev Klein — Dvar Torah 2",
      "c3fa24ef-b7a8-42d1-a237-480bc24cba57",
    )).toBe("R' Yehuda Zev Klein — Inspirational Mute Button");
  });
  it("shows filename-derived titles for both Nissi Merenstein poetry slots", () => {
    for (const id of ["6a7d9744-96ef-4728-b329-eb7a4b2dba32", "3213db01-2e86-49bc-9ef1-16f977c02336"]) {
      expect(pdfDisplayTitle("A New View — Toldos", "Nissi Merenstein — Parsha in Poetry", id))
        .toBe("A New View — Toldos");
      expect(pdfDisplayTitle(" ", "Nissi Merenstein — Parsha in Poetry", id))
        .toBe("Nissi Merenstein — Parsha in Poetry");
    }
  });
  it("cleans the observed Nissi Merenstein filename-style titles without losing attribution or edition details", () => {
    const id = "6a7d9744-96ef-4728-b329-eb7a4b2dba32";
    const canonical = "Nissi Merenstein — Parsha in Poetry";
    expect(pdfDisplayTitle("Parsha-in-Poetry- Nissi-Merenstein", canonical, id)).toBe("Parsha in Poetry — Nissi Merenstein");
    expect(pdfDisplayTitle("Take-Responsibility- Nissi-Merenstein", canonical, id)).toBe("Take Responsibility — Nissi Merenstein");
    expect(pdfDisplayTitle("Parsha-in-Poetry-Vayeishev-5787-Nissi-Merenstein.pdf", canonical, id)).toBe("Parsha in Poetry Vayeishev 5787 — Nissi Merenstein");
    expect(pdfDisplayTitle("Take Responsibility — Nissi Merenstein", canonical, id)).toBe("Take Responsibility — Nissi Merenstein");
    expect(pdfDisplayTitle("A New View — Toldos", canonical, id)).toBe("A New View — Toldos");
    expect(pdfDisplayTitle("A Well-Known Lesson — Other Author", null, null)).toBe("A Well-Known Lesson — Other Author");
  });
  it("normalizes the specific Chanukah title without changing other Chukai Chaim issues", () => {
    expect(pdfDisplayTitle("Chukai Chaim - Halachos Of Chanukah", null, null)).toBe("Chukai Chaim — Halachos of Chanukah");
    expect(pdfDisplayTitle("Unrelated upload", "Chukai Chaim - Halachos Of Chanukah", null)).toBe("Chukai Chaim — Halachos of Chanukah");
    expect(pdfDisplayTitle("Chukai Chaim — Other Halachos", null, null)).toBe("Chukai Chaim — Other Halachos");
  });
  it("preserves canonical publication titles for standard recurring sheets", () => {
    expect(pdfDisplayTitle("Toras Avigdor - Chayei Sarah 5787", "Toras Avigdor", "99999999-9999-4999-8999-999999999999"))
      .toBe("Toras Avigdor");
  });
  it("renames legacy recurring-series metadata without changing publication IDs", () => {
    expect(pdfDisplayTitle("Parsha Challenge", "Parsha Challenge", "0fa3db5f-c153-4311-a007-415c3c022143"))
      .toBe("Parsha Questions & Answers");
    expect(pdfDisplayTitle("Parsha Challenge — Toldos", null, null))
      .toBe("Parsha Questions & Answers — Toldos");
  });
  it("normalizes the former illustrated-series display name while preserving suffixes", () => {
    const id = "19ad2855-de08-47b2-a327-c3191a6e67b9";
    expect(pdfDisplayTitle("The Parsha in Pictures", "The Parsha in Pictures", id)).toBe("The Illustrated Parsha");
    expect(pdfDisplayTitle("PARSHA IN PICTURES — Vayeishev", null, null)).toBe("The Illustrated Parsha — Vayeishev");
    expect(pdfDisplayTitle("The Illustrated Parsha", null, null)).toBe("The Illustrated Parsha");
  });
  it("keeps original title when canonical metadata is missing", () => {
    expect(pdfDisplayTitle("Special Edition", null, null)).toBe("Special Edition");
    expect(pdfDisplayTitle("  Uploaded article  ", "Recurring slot", "c3fa24ef-b7a8-42d1-a237-480bc24cba57"))
      .toBe("Uploaded article");
  });
});
