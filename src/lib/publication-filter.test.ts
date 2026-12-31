import { describe, expect, it } from "vitest";
import { KLEIN_PUBLICATION_FILTER, publicationFilterName, weeklyPublicationFilterName } from "./publication-filter";

describe("publication/source filter grouping", () => {
  it("groups both canonical Klein weekly upload slots under one reader-facing label", () => {
    expect(publicationFilterName({
      publication_id: "4d5f000c-6e90-4d58-aa9f-fd73fc005115",
      publication: "R' Yehuda Zev Klein — Dvar Torah 1",
      title: "From Leitzanei HaDor to Modern Cynics",
    })).toBe(KLEIN_PUBLICATION_FILTER);

    expect(publicationFilterName({
      publication_id: "c3fa24ef-b7a8-42d1-a237-480bc24cba57",
      publication: "R' Yehuda Zev Klein — Dvar Torah 2",
      title: "Surround Yourself with Good Friends",
    })).toBe(KLEIN_PUBLICATION_FILTER);
  });

  it("recognizes historical unlinked PDFs only with explicit Klein bylines", () => {
    for (const title of [
      "The Bonei Oilem Story R' Yehuda Zev Klein",
      "Perfect Lulav, Imperfect Sukkah - Rabbi Yehuda Zev Klein",
      "R Aryeh Levine's Chavrusa - R' Y Z Klein",
    ]) {
      expect(publicationFilterName({ title, publication_id: null, publication: null }))
        .toBe(KLEIN_PUBLICATION_FILTER);
    }
  });

  it("does not infer a Klein author credit from a surname or unrelated canonical publication", () => {
    expect(publicationFilterName({ title: "A story about Klein", publication: null })).toBeNull();
    expect(publicationFilterName({
      title: "R' Yehuda Zev Klein",
      publication: "Toras Avigdor",
      publication_id: "54517350-6c16-4d33-b551-dab40d27c5c2",
    })).toBe("Toras Avigdor");
  });

  it("preserves normal publication facets without manufacturing labels from article titles", () => {
    expect(publicationFilterName({ publication: "In the Margins", title: "A lesson" }))
      .toBe("In the Margins");
    expect(publicationFilterName({ publication: null, title: "A Beautiful Story" }))
      .toBeNull();
  });
});

describe("canonical weekly publication facets", () => {
  it("prefers the canonical publication name over a raw legacy slug", () => {
    expect(publicationFilterName({ publication_id: "bd544c49-a810-478d-bf5c-38b94a81bc31", publication_name: "Mi Ka'amcha Yisroel", publication: "mikaamcha" })).toBe("Mi Ka'amcha Yisroel");
    expect(publicationFilterName({ publication_name: "Toras Avigdor", publication: null })).toBe("Toras Avigdor");
  });
  it("recognizes registered Originals even if legacy metadata is absent", () => {
    expect(publicationFilterName({ publication_id: "81b9fadd-3f96-43a2-b21d-6619567e8b1b", publication: null })).toBe("Parsha Pearls from the Ramban");
  });
  it("keeps the two Klein uploads in one facet despite canonical slot names", () => {
    expect(publicationFilterName({ publication_id: "4d5f000c-6e90-4d58-aa9f-fd73fc005115", publication_name: "R' Yehuda Zev Klein — Dvar Torah 1" })).toBe(KLEIN_PUBLICATION_FILTER);
    expect(publicationFilterName({ publication_id: "c3fa24ef-b7a8-42d1-a237-480bc24cba57", publication_name: "R' Yehuda Zev Klein — Dvar Torah 2" })).toBe(KLEIN_PUBLICATION_FILTER);
  });
});


describe("weekly publication choices", () => {
  it("offers each Klein article independently on the homepage while preserving the archive author facet", () => {
    const first = { publication_id: "4d5f000c-6e90-4d58-aa9f-fd73fc005115", title: "Against All Odds - R' Yehuda Zev Klein" };
    const second = { publication_id: "c3fa24ef-b7a8-42d1-a237-480bc24cba57", title: "The True Meaning of Chesed - R' Yehuda Zev Klein" };
    expect(weeklyPublicationFilterName(first)).toBe(first.title);
    expect(weeklyPublicationFilterName(second)).toBe(second.title);
    expect(publicationFilterName(first)).toBe(publicationFilterName(second));
  });
  it("exposes the named poetry issues even when canonical slot names differ", () => {
    const first = { publication_name: "Nissi Merenstein — Parsha in Poetry 1", title: "The Parsha in Rhyme" };
    const second = { publication_name: "Nissi Merenstein — Parsha in Poetry 2", title: "Parsha Inspiration in Poetry" };
    expect(weeklyPublicationFilterName(first)).toBe(first.title);
    expect(weeklyPublicationFilterName(second)).toBe(second.title);
    expect(publicationFilterName(first)).toBe(first.publication_name);
    expect(publicationFilterName(second)).toBe(second.publication_name);
  });
  it("uses the visible article title for numbered poetry slots and leaves other series alone", () => {
    expect(weeklyPublicationFilterName({ publication_name: "Parsha in Poetry 1", title: "Parsha Poetry - Nissi Merenstein" })).toBe("Parsha Poetry - Nissi Merenstein");
    expect(weeklyPublicationFilterName({ publication_name: "Parsha in Poetry 2", title: "Torah is the Satan's true enemy - Nissi Merenstein" })).toBe("Torah is the Satan's true enemy - Nissi Merenstein");
    const first = { publication_name: "Nissi Merenstein — Parsha in Poetry 1", title: "Parsha Poetry - Nissi Merenstein" };
    const second = { publication_name: "Nissi Merenstein — Parsha in Poetry 2", title: "Torah is the Satan's true enemy - Nissi Merenstein" };
    expect(weeklyPublicationFilterName(first)).toBe(first.title);
    expect(weeklyPublicationFilterName(second)).toBe(second.title);
    expect(publicationFilterName(first)).toBe(first.publication_name);
    expect(publicationFilterName(second)).toBe(second.publication_name);
    expect(weeklyPublicationFilterName({ publication_name: "Toras Avigdor", title: "A weekly essay" })).toBe("Toras Avigdor");
  });
});

describe("current Nissi catalogue IDs", () => {
  it("shows both individual weekly articles while retaining distinct stable archive facets", () => {
    const rhyme = { publication_id: "6a7d9744-96ef-4728-b329-eb7a4b2dba32", publication_name: "The Parsha in Rhyme", title: "Parsha in Rhyme — Nissi Merenstein" };
    const poetry = { publication_id: "3213db01-2e86-49bc-9ef1-16f977c02336", publication_name: "Parsha Inspiration in Poetry", title: "Keep Smiling! — Nissi Merenstein" };
    expect(weeklyPublicationFilterName(rhyme)).toBe(rhyme.title);
    expect(weeklyPublicationFilterName(poetry)).toBe(poetry.title);
    expect(publicationFilterName(rhyme)).toBe(rhyme.publication_name);
    expect(publicationFilterName(poetry)).toBe(poetry.publication_name);
    expect(weeklyPublicationFilterName({ ...poetry, title: "" })).toBe(poetry.publication_name);
  });
});

describe("Frankenhuis publication facets", () => {
  const author = "R' Yehoshua Frankenhuis";
  const id = "7de3b276-6bb4-4279-92ec-4c0b715310f7";
  it("groups registered and historic articles while showing the individual weekly title", () => {
    const title = "Inspired by Time — " + author;
    const r = {publication_id: id, title};
    expect(publicationFilterName(r)).toBe(author);
    expect(weeklyPublicationFilterName(r)).toBe(title);
    expect(publicationFilterName({title, publication_id: null})).toBe(author);
    expect(publicationFilterName({title: "A story about Frankenhuis"})).toBeNull();
    expect(publicationFilterName({title, publication: "Toras Avigdor"})).toBe("Toras Avigdor");
  });
});
