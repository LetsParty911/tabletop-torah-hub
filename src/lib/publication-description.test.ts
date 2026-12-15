import { describe, expect, it } from "vitest";
import { leadWithPublicationTitle, homepageCardDescription, homepageDisplayHeading, safePublicationDescription } from "./publication-description";
import { originalDescriptionFallback, TFTT_ORIGINAL_EDITION_SERIES, PARSHA_DETECTIVE_PUBLICATION_ID } from "./tftt-originals";

it("standardizes reader copy without rewriting the publication name", () => {
  expect(leadWithPublicationTitle("Parsha Potpourri", "Parsha Potpourri on the Parsha for Shabbat Miketz."))
    .toBe("Parsha Potpourri on the parsha for Shabbos Mikeitz.");
});

it("preserves sentence-initial Parsha and case-variant title prefixes", () => {
  expect(safePublicationDescription(null, "Parsha insights for Shabbat. Parsha questions for the table."))
    .toBe("Parsha insights for Shabbos. Parsha questions for the table.");
  expect(safePublicationDescription("Shabbat Reflections", "shabbat reflections offers ideas for Shabbat."))
    .toBe("shabbat reflections offers ideas for Shabbos.");
  expect(leadWithPublicationTitle("Shabbat Reflections", "shabbat reflections offers ideas for Shabbat."))
    .toBe("Shabbat Reflections offers ideas for Shabbos.");
});

describe("title-first publication descriptions", () => {
  it("replaces generic subjects while preserving the verb and meaning", () => {
    expect(leadWithPublicationTitle("Parsha Potpourri", "This publication offers insights from Chazal."))
      .toBe("Parsha Potpourri offers insights from Chazal.");
    expect(leadWithPublicationTitle("Parsha Questions & Answers", "This publication provides questions from Rashi."))
      .toBe("Parsha Questions & Answers provides questions from Rashi.");
    expect(leadWithPublicationTitle("In the Margins", "This Dvar Torah explores a comment of Rashi."))
      .toBe("In the Margins explores a comment of Rashi.");
  });

  it("does not duplicate a title that already leads the description", () => {
    expect(leadWithPublicationTitle("Toras Avigdor", "Toras Avigdor explores emunah."))
      .toBe("Toras Avigdor explores emunah.");
    expect(leadWithPublicationTitle("Toras Avigdor", "toras avigdor — weekly lessons."))
      .toBe("Toras Avigdor — weekly lessons.");
  });

  it("handles article-led and fragment descriptions without inventing content", () => {
    expect(leadWithPublicationTitle("Toras Avigdor Junior", "A children's publication explaining Jewish concepts."))
      .toBe("Toras Avigdor Junior is a children's publication explaining Jewish concepts.");
    expect(leadWithPublicationTitle("Zichron Avinoam", "Weekly essays on connecting with Hashem."))
      .toBe("Zichron Avinoam features weekly essays on connecting with Hashem.");
    expect(leadWithPublicationTitle("In the Margins", "Source-based stories from Chazal."))
      .toBe("In the Margins features source-based stories from Chazal.");
    expect(leadWithPublicationTitle("X", "An engaging story for children."))
      .toBe("X is an engaging story for children.");
  });

  it("leaves empty copy empty and never invents a summary", () => {
    expect(leadWithPublicationTitle("Toras Avigdor", null)).toBeNull();
    expect(leadWithPublicationTitle("Toras Avigdor", "   ")).toBeNull();
  });
});

describe("file-name leftovers in descriptions", () => {
  it("drops a stray 'Corrected' after the title but keeps the author's wording", () => {
    const title = "From Leitzanei HaDor to Modern Cynics Trolls Bloggers R Yehuda Zev Klein";
    expect(leadWithPublicationTitle(title, `${title} Corrected explores the destructive nature of cynicism.`))
      .toBe(`${title} explores the destructive nature of cynicism.`);
    expect(leadWithPublicationTitle("Surround Yourself", "Corrected explores the impact of friends."))
      .toBe("Surround Yourself explores the impact of friends.");
  });

  it("leaves real uses of the word alone", () => {
    expect(leadWithPublicationTitle("Torah Tavlin", "Corrected Vision: a parsha essay."))
      .toBe("Torah Tavlin — Corrected Vision: a parsha essay.");
    expect(leadWithPublicationTitle("Torah Tavlin", "Torah Tavlin on how Yaakov corrected the record."))
      .toBe("Torah Tavlin on how Yaakov corrected the record.");
  });
});

describe("approved Originals description fallback", () => {
  const ramban = "81b9fadd-3f96-43a2-b21d-6619567e8b1b";
  it("uses the approved series copy only when a description is missing", () => {
    expect(originalDescriptionFallback(ramban, null)).toBe("One Ramban fully unpacked, with one meaningful question for the Shabbos table.");
    expect(originalDescriptionFallback(ramban, "  ")).toBe(originalDescriptionFallback(ramban, null));
    expect(originalDescriptionFallback(ramban, "Specific edition description.")).toBe("Specific edition description.");
    expect(originalDescriptionFallback(null, null)).toBeNull();
    expect(originalDescriptionFallback("unknown", null)).toBeNull();
  });
});

describe("homepage publication card copy", () => {
  it("uses the nine concise series benefits by verified ID, in editorial order", () => {
    expect(TFTT_ORIGINAL_EDITION_SERIES.map(series => homepageCardDescription({
      publication_id: series.id, summary_quick: null,
    }))).toEqual([
      "An illustrated journey through the Parsha and Rashi.",
      "Test your parsha knowledge with questions and answers sourced from Rashi.",
      "Solve interactive Parsha puzzles together, without writing.",
      "Share inspiring Torah stories and spark meaningful family discussions.",
      "Challenging questions. Classical Torah sources. Surprising answers.",
      "One Ramban, fully unpacked.",
      "Explore the remarkable teachings of Chazal behind the parsha.",
      "Discover distinctive explanations of familiar pesukim.",
      "Discover overlooked insights from classical meforshim.",
    ]);
  });
  it("retains third-party and historical issue copy without title-based matching", () => {
    for (const id of [null, "unrelated-id", "Parsha Pearls from the Ramban", PARSHA_DETECTIVE_PUBLICATION_ID]) {
      expect(homepageCardDescription({ publication_id: id, summary_quick: "Publisher's original summary.", subtitle: "Subtitle", description: "Description" }))
        .toBe("Publisher's original summary.");
    }
  });
  it("falls through blank values without inventing a description", () => {
    expect(homepageCardDescription({ summary_quick: "  ", subtitle: "Publisher subtitle." })).toBe("Publisher subtitle.");
    expect(homepageCardDescription({ summary_quick: null, subtitle: " ", description: "Publisher description." })).toBe("Publisher description.");
    expect(homepageCardDescription({})).toBeNull();
  });
});


describe("edition-first homepage copy and explicit filename bylines", () => {
  it("prefers issue-specific metadata over original series boilerplate", () => {
    expect(homepageCardDescription({ publication_id: TFTT_ORIGINAL_EDITION_SERIES[0]!.id, summary_quick: "This week's illustrated topic." })).toBe("This week's illustrated topic.");
  });
  it("splits the observed Nissi Merenstein filename title without mutating unrelated hyphenated titles", () => {
    expect(homepageDisplayHeading("Take-Responsibility- Nissi-Merenstein", null)).toEqual({title:"Take Responsibility", publisher:"Nissi Merenstein"});
    expect(homepageDisplayHeading("Parsha-in-Poetry-Vayeishev-5787-Nissi-Merenstein", null)).toEqual({title:"Parsha in Poetry Vayeishev 5787", publisher:"Nissi Merenstein"});
    expect(homepageDisplayHeading("A Two-Part Story", "Author")).toEqual({title:"A Two-Part Story", publisher:"Author"});
  });
});

describe("Folk review: public metadata corrections", () => {
  it("does not repeat a filename-derived title after it has been cleaned", () => {
    expect(leadWithPublicationTitle("Take Responsibility — Nissi Merenstein", "Take-Responsibility- Nissi-Merenstein is a poem."))
      .toBe("Take Responsibility — Nissi Merenstein is a poem.");
  });
  it("withholds the reported unrelated synopsis without inventing a replacement", () => {
    const title = "Shmoozing During the Rabbis Speech - R' Yehuda Zev Klein";
    const description = "Yaakov’s unwavering belief in Yosef teaches how a parent’s trust and example can empower children to overcome challenges.";
    expect(leadWithPublicationTitle(title, description)).toBeNull();
    expect(homepageCardDescription({ title, summary_quick: description, description })).toBeNull();
    expect(leadWithPublicationTitle("Trust in Yosef", description)).not.toBeNull();
    expect(homepageCardDescription({ title, summary_quick: description, description: "Editorially checked summary." })).toBe("Editorially checked summary.");
  });
});


describe("reconciled homepage author credits", () => {
  it("splits a normalized title without leaving the em dash in the heading", () => {
    expect(homepageDisplayHeading("Take Responsibility — Nissi Merenstein", null)).toEqual({title:"Take Responsibility", publisher:"Nissi Merenstein"});
  });
});
