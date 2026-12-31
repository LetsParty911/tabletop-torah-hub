import { readingSlug } from "@/lib/reading-page";

/** Owner-approved parsha summaries (P26 item 8, approved 31 Dec 2026). Static content: no DB.
 * Readings checked against Hebcal's leyning data; haftarah Ashkenazi first, Sephardi where it differs.
 * A special haftarah (e.g. Shabbos Rosh Chodesh) applies only to the listed Jewish year. */
export type ParshaSummary = {
  reading: string;
  torah: string;
  haftarah: string;
  sephardi?: string;
  special?: { year: number; occasion: string; maftir?: string; haftarah: string };
  summary: string;
};

const SUMMARIES: ParshaSummary[] = [
  {
    reading: "Shemos",
    torah: "Exodus 1:1–6:1",
    haftarah: "Isaiah 27:6–28:13, 29:22–23",
    sephardi: "Jeremiah 1:1–2:3",
    summary:
      "The children of Yaakov grow into a nation in Egypt, and a new Pharaoh enslaves them and orders their baby boys thrown into the Nile. Moshe is saved, raised in Pharaoh's palace, and flees to Midian after defending a Jewish slave. At the burning bush Hashem sends him back to lead the people out, but his first meeting with Pharaoh only makes the work harder.",
  },
  {
    reading: "Va'eira",
    torah: "Exodus 6:2–9:35",
    haftarah: "Ezekiel 28:25–29:21",
    special: { year: 5787, occasion: "Shabbos Rosh Chodesh Shevat", maftir: "Numbers 28:9–15", haftarah: "Isaiah 66:1–24" },
    summary:
      "Hashem promises redemption in four expressions, but the exhausted people cannot listen. Moshe and Aharon return to Pharaoh, and the first seven plagues strike Egypt: blood, frogs, lice, wild animals, pestilence, boils and hail. Each time Pharaoh relents and then hardens his heart again.",
  },
  {
    reading: "Bo",
    torah: "Exodus 10:1–13:16",
    haftarah: "Jeremiah 46:13–28",
    summary:
      "The last three plagues, locusts, darkness and the death of the firstborn, break Pharaoh. The Jewish people receive their first mitzvos as a nation: the new month, the Korban Pesach and matzah. They leave Egypt at last, and the Torah commands remembering it through tefillin and the redemption of the firstborn.",
  },
];

const BY_SLUG = new Map(SUMMARIES.map((s) => [readingSlug(s.reading), s]));

export function parshaSummaryFor(slug: string | null | undefined): ParshaSummary | null {
  return slug ? BY_SLUG.get(slug) ?? null : null;
}

/** One line: "Torah reading: … · Haftarah: …" (Sephardi in brackets where it differs). */
export function readingLine(s: ParshaSummary): string {
  const haftarah = s.sephardi ? `${s.haftarah} (Sephardi: ${s.sephardi})` : s.haftarah;
  return `Torah reading: ${s.torah} · Haftarah: ${haftarah}`;
}

/** The special-Shabbos line for a given Jewish year, or null. */
export function specialLine(s: ParshaSummary, jewishYear: number | null | undefined): string | null {
  if (!s.special || s.special.year !== jewishYear) return null;
  const maftir = s.special.maftir ? `maftir ${s.special.maftir} · ` : "";
  return `In ${s.special.year} (${s.special.occasion}): ${maftir}Haftarah ${s.special.haftarah}`;
}
