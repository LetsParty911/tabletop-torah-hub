// Topic discovery is independent of the reading/year archive taxonomy.
export const CHANUKAH_PATH = "/chanukah";
export const CHANUKAH_TITLE = "Chanukah Divrei Torah & Halachos";
export const CHANUKAH_DESCRIPTION = "Read and print Chanukah Divrei Torah, halachos, stories and short insights for the whole family. Explore source-based Torah and Shabbos-table discussion questions.";

export type ChanukahMetadata = {
  title?: string | null;
  subtitle?: string | null;
  description?: string | null;
  parsha_key?: string | null;
};

function containsChanukah(value: string | null | undefined): boolean {
  const text = (value ?? "").normalize("NFKD").replace(/[\u0591-\u05C7]/g, "");
  return /(?:^|[^a-z])(?:chanukk?ah?|hanukk?ah?)(?:$|[^a-z])/i.test(text) || text.includes("חנוכה");
}

/** An edition explicitly about Chanukah is distinguished from an issue that
 * contains some Chanukah material. Never infer topic from the calendar alone. */
export function chanukahRelevance(item: ChanukahMetadata): "dedicated" | "related" | null {
  if (containsChanukah(item.title) || containsChanukah(item.subtitle)
    || /^(?:chanukk?ah?|hanukk?ah?|חנוכה)$/i.test((item.parsha_key ?? "").trim())) return "dedicated";
  if (containsChanukah(item.description) || containsChanukah(item.parsha_key)) return "related";
  return null;
}

/** The initial query narrows candidates using fixed metadata fields only.
 * The shared relevance check then rejects incidental substring matches. */
export const CHANUKAH_CANDIDATE_FILTER = ["title", "subtitle", "description", "parsha_key"]
  .flatMap(field => ["chanuk", "hanuk", "חנוכה"].map(term => `${field}.ilike.%${term}%`))
  .join(",");

export const CHANUKAH_INSIGHTS = [
  {
    title: "Another Light, Another Step",
    text: "Beis Hillel teaches that we increase the number of Chanukah lights each night. The Gemara offers the principle of ma'alin bakodesh: in matters of kedushah, we should rise rather than descend. A family can use each additional light as a reminder to take another meaningful step in Torah or mitzvos.",
    source: "Shabbos 21b",
    sourceUrl: "https://www.sefaria.org/Shabbat.21b",
    discussion: "What is one small improvement in a mitzvah that we could build on each day?",
  },
  {
    title: "Making Gratitude Last",
    text: "The Gemara relates that a sealed flask of oil sufficient for one day lasted eight days. The following year, Chazal established days of Hallel and thanksgiving. Chanukah gives us an opportunity not only to recognize Hashem's kindness when it happens, but to remember and express that gratitude afterward.",
    source: "Shabbos 21b",
    sourceUrl: "https://www.sefaria.org/Shabbat.21b",
    discussion: "Why is it worthwhile to set aside time to thank Hashem even after a difficulty has passed?",
  },
  {
    title: "A Light That Others Can See",
    text: "The Gemara describes placing the Chanukah light where others can see it, while allowing an indoor placement in a time of danger. The placement teaches us something about remembering the miracle together, not merely in private. For practical lighting questions, follow your family's minhag and ask your rav.",
    source: "Shabbos 21b",
    sourceUrl: "https://www.sefaria.org/Shabbat.21b",
    discussion: "How can our family share appreciation for the miracles of Chanukah with someone else?",
  },
] as const;
