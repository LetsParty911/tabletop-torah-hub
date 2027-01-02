import { describe, expect, it } from "vitest";
import { FRANKENHUIS_PUBLICATION_ID, FRANKENHUIS_AUTHOR, frankenhuisUploadTitleError, linkedIndividualChecklistPublicationId, pdfDisplayTitle, suggestedPdfUploadTitle, tidyFilenameLikeTitle, cleanUploadedDisplayTitle } from "./pdf-display-title";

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
  it("keeps original title when canonical metadata is missing", () => {
    expect(pdfDisplayTitle("Special Edition", null, null)).toBe("Special Edition");
    expect(pdfDisplayTitle("  Uploaded article  ", "Recurring slot", "c3fa24ef-b7a8-42d1-a237-480bc24cba57"))
      .toBe("Uploaded article");
  });
});

describe("documented upload-title corrections", () => {
  it.each([
    ["Keep Smiling - by Nissi Merenstein ", "Keep Smiling — Nissi Merenstein", "6a7d9744-96ef-4728-b329-eb7a4b2dba32"],
    ["Reb Nosson Tzvis Legendary Phrase R Yehuda Zev Klein", "Reb Nosson Tzvi’s Legendary Phrase — R' Yehuda Zev Klein", "c3fa24ef-b7a8-42d1-a237-480bc24cba57"],
    ["Take-Responsibility- Nissi-Merenstein", "Take Responsibility — Nissi Merenstein", "6a7d9744-96ef-4728-b329-eb7a4b2dba32"],
    ["Parsha-in-Poetry- Nissi-Merenstein", "Parsha in Poetry — Nissi Merenstein", "3213db01-2e86-49bc-9ef1-16f977c02336"],
    ["The Dignity of Another Jew R Yehuda Zev Klein", "The Dignity of Another Jew — R' Yehuda Zev Klein", "c3fa24ef-b7a8-42d1-a237-480bc24cba57"],
    ["Shmoozing During the Rabbis Speech - R' Yehuda Zev Klein", "Shmoozing During the Rabbi’s Speech — R' Yehuda Zev Klein", "4d5f000c-6e90-4d58-aa9f-fd73fc005115"],
  ])("cleans %s without losing credit", (raw, clean, id) => {
    expect(pdfDisplayTitle(raw, "Recurring slot", id)).toBe(clean);
  });
  it("does not rewrite an unrelated hyphenated title", () => {
    expect(pdfDisplayTitle("A Well-Deserved Rest", null, null)).toBe("A Well-Deserved Rest");
  });
});

describe("Nissi's checklist upload titles", () => {
  const rhyme = "6a7d9744-96ef-4728-b329-eb7a4b2dba32";
  const poetry = "3213db01-2e86-49bc-9ef1-16f977c02336";
  const sources = [
    { title: "The Parsha in Rhyme — Nissi Merenstein", publication_id: rhyme, active: true },
    { title: "Parsha Inspiration in Poetry — Nissi Merenstein", publication_id: poetry, active: true },
  ];
  const pubs = [{ id: rhyme, active: true }, { id: poetry, active: true }];
  it("resolves both checklist aliases to their distinct existing IDs", () => {
    for (const source of sources) {
      expect(linkedIndividualChecklistPublicationId(source.title, sources, pubs)).toBe(source.publication_id);
    }
    expect(linkedIndividualChecklistPublicationId(sources[0]!.title, sources, [{ id: rhyme, active: false }])).toBeUndefined();
    expect(linkedIndividualChecklistPublicationId("Unknown", sources, pubs)).toBeUndefined();
  });
  it("derives the title and byline from each actual filename, omitting only the selected parsha", () => {
    expect(suggestedPdfUploadTitle("Parsha in Rhyme - Vayigash - Nissi Merenstein.pdf", rhyme, "Vayigash")).toBe("Parsha in Rhyme — Nissi Merenstein");
    expect(suggestedPdfUploadTitle("Keep Smiling! - Vayigash - Nissi Merenstein.pdf", poetry, "Vayigash")).toBe("Keep Smiling! — Nissi Merenstein");
    expect(suggestedPdfUploadTitle("A Two-Part Story - Vayigash - Nissi Merenstein.PDF", poetry, "Vayigash")).toBe("A Two-Part Story — Nissi Merenstein");
    expect(suggestedPdfUploadTitle("Keep Smiling! - Vayigash - Nissi Merenstein.pdf", poetry, "Mikeitz")).toBe("Keep Smiling! - Vayigash — Nissi Merenstein");
    expect(suggestedPdfUploadTitle("Another Title.pdf", poetry, "Vayigash")).toBe("Another Title");
  });
  it("preserves the existing Klein and generic filename behavior", () => {
    const klein = "4d5f000c-6e90-4d58-aa9f-fd73fc005115";
    expect(suggestedPdfUploadTitle("An_Article - R' Yehuda Zev Klein.pdf", klein, "Vayigash")).toBe("An Article - R' Yehuda Zev Klein");
    expect(suggestedPdfUploadTitle("Other_File.pdf", null, "Vayigash")).toBe("Other File");
  });
});

describe("P26 item 6: filename-like titles, display only", () => {
  it.each([
    ["The Dead Man Started Talking R Yehuda Zev Klein Shemos 5787", "The Dead Man Started Talking — R' Yehuda Zev Klein"],
    ["The Dead Man Started Talking R Yehuda Zev Klein", "The Dead Man Started Talking — R' Yehuda Zev Klein"],
    ["A Green Suit in Williamsburg - R’ Yehuda Zev Klein", "A Green Suit in Williamsburg — R’ Yehuda Zev Klein"],
    ["Some Story - R Yehuda Zev Klein", "Some Story — R' Yehuda Zev Klein"],
    ["Kindness at Home - Vayechi 5787", "Kindness at Home"],
    ["Kindness at Home Lech Lecha 5787", "Kindness at Home"],
    ["Grain and Famine Shemot 5787", "Grain and Famine"],
    ["Gratitude- Nissi Merenstein", "Gratitude — Nissi Merenstein"],
  ])("%s", (input, expected) => {
    expect(tidyFilenameLikeTitle(input)).toBe(expected);
    expect(cleanUploadedDisplayTitle(input)).toBe(expected);
  });
  it.each([
    "Parsha Questions & Answers – Haazinu",
    "Vayakhel-Pekudei: Building Together",
    "Torah For The Table Originals: Stories",
    "The Year 5787 in Review",
    "Shemos 5787",
    "R Yehuda's Corner",
    "Bereishis",
  ])("leaves %s readable as it was", (input) => {
    const out = tidyFilenameLikeTitle(input);
    expect(out.length).toBeGreaterThan(0);
    if (input === "Shemos 5787" || input === "Bereishis" || input === "Vayakhel-Pekudei: Building Together" || input === "The Year 5787 in Review" || input === "R Yehuda's Corner") expect(out).toBe(input);
  });
});

describe("Frankenhuis individual weekly uploads", () => {
  const id = FRANKENHUIS_PUBLICATION_ID;
  it.each([
    ["Shemos 5787 - Inspired by Time.pdf", "Shemos", "Inspired by Time"],
    ["Vayechi_5787_Inspired_by_Time.pdf", "Vayechi", "Inspired by Time"],
    ["A Well-Deserved Rest - Vaera 5787.PDF", "Vaera", "A Well-Deserved Rest"],
    ["2027 - Vaera - A Lesson in Hope.pdf", "Vaera", "A Lesson in Hope"],
    ["Inspired by Time - R' Yehoshua Frankenhuis - Shemos 5787.pdf", "Shemos", "Inspired by Time"],
    ["Lessons from Vaera in Our Lives.pdf", "Vaera", "Lessons from Vaera in Our Lives"],
    ["A Story in 2027 and Beyond.pdf", "Vaera", "A Story in 2027 and Beyond"],
  ])("formats %s", (file, parsha, heading) => {
    expect(suggestedPdfUploadTitle(file, id, parsha)).toBe(heading + " – " + FRANKENHUIS_AUTHOR);
  });
  it("keeps a mismatched parsha visible for review and requires a real heading", () => {
    expect(suggestedPdfUploadTitle("Shemos 5787 - A Story.pdf", id, "Vaera")).toBe("Shemos 5787 - A Story – " + FRANKENHUIS_AUTHOR);
    expect(suggestedPdfUploadTitle("Vaera 5787.pdf", id, "Vaera")).toBe("");
  });
  it("uses the actual article title and resolves the linked checklist slot", () => {
    const title = "Inspired by Time – " + FRANKENHUIS_AUTHOR;
    expect(pdfDisplayTitle(title, FRANKENHUIS_AUTHOR, id)).toBe(title);
    expect(linkedIndividualChecklistPublicationId(FRANKENHUIS_AUTHOR,
      [{title: FRANKENHUIS_AUTHOR, publication_id: id, active: true}], [{id, active: true}])).toBe(id);
  });
});

describe("Frankenhuis filename-authoritative validation", () => {
  const id = FRANKENHUIS_PUBLICATION_ID;
  const file = "Shemos 5787 - Climbing Everest Again.pdf";
  it("accepts the exact requested en-dash format and rejects manual overrides", () => {
    expect(frankenhuisUploadTitleError(file, id, "Shemos", "Climbing Everest Again – R' Yehoshua Frankenhuis")).toBeNull();
    expect(frankenhuisUploadTitleError(file, id, "Shemos", "Climbing Everest Again - R' Yehoshua Frankenhuis")).not.toBeNull();
    expect(frankenhuisUploadTitleError(file, id, "Shemos", "Wrong title – R' Yehoshua Frankenhuis")).not.toBeNull();
  });
  it("rejects a missing heading but does not change Klein or other uploads", () => {
    expect(frankenhuisUploadTitleError("Shemos 5787.pdf", id, "Shemos", "Anything")).not.toBeNull();
    expect(frankenhuisUploadTitleError(file, "4d5f000c-6e90-4d58-aa9f-fd73fc005115", "Shemos", "Whatever Klein title")).toBeNull();
    expect(frankenhuisUploadTitleError(file, null, "Shemos", "Other title")).toBeNull();
  });
});

describe("Frankenhuis edition and series safeguards", () => {
  const id = FRANKENHUIS_PUBLICATION_ID;
  it.each([
    ["Shemos", "Climbing Everest Again"],
    ["Vayechi", "Have we become used to MITZRAYIM?"],
  ])("keeps the distinct %s cover heading and byline", (parsha, heading) => {
    const title = heading + " – R' Yehoshua Frankenhuis";
    const file = parsha + " 5787 - " + heading + ".pdf";
    expect(suggestedPdfUploadTitle(file, id, parsha)).toBe(title);
    expect(frankenhuisUploadTitleError(file, id, parsha, title)).toBeNull();
    expect(pdfDisplayTitle(title, FRANKENHUIS_AUTHOR, id)).toBe(title);
    expect(cleanUploadedDisplayTitle(title)).toBe(title);
  });
  it.each([
    ["Shemos 5787 - Inspired by Time.pdf", "Shemos"],
    ["Vayechi_5787_Inspired_by_Time.pdf", "Vayechi"],
  ])("requires an article heading on new uploads of %s", (file, parsha) => {
    expect(frankenhuisUploadTitleError(file, id, parsha, "Inspired by Time – " + FRANKENHUIS_AUTHOR)).not.toBeNull();
  });
});
