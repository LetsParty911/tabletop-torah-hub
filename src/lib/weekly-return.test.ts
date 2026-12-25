import { beforeEach, describe, expect, it, vi } from "vitest";
import { scrollToWeeklyCollection } from "./weekly-navigation";

describe("returning to the weekly list", () => {
  const scrolled: string[] = [];
  beforeEach(() => {
    scrolled.length = 0;
    document.body.innerHTML = `<section id="this-weeks-collection" tabindex="-1">
      <article data-resource-id="a"></article><article data-resource-id="b"></article></section>
      <article data-resource-id="outside"></article>`;
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this.getAttribute("data-resource-id") ?? this.id);
    });
  });

  it("lands on the publication the reader opened", () => {
    scrollToWeeklyCollection("b");
    expect(scrolled).toEqual(["b"]);
  });

  it.each([undefined, null, "gone", "outside", '"]broken'])("falls back to the top of the list for %s", (id) => {
    scrollToWeeklyCollection(id);
    expect(scrolled).toEqual(["this-weeks-collection"]);
  });
});
