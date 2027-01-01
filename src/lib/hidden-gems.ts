import { z } from "zod";
import { hebcalToParshaKey, PARSHIYOS } from "./parshiyos";
import { isYomTovReading } from "./reading-page";
export const HIDDEN_GEMS_NAME = "Hidden Gems of the Parsha";
export const HIDDEN_GEMS_TAGLINE =
  "Little discoveries. Meaningful lessons. Great Shabbos conversations.";
export type HiddenGem = {
  slug: string;
  parshaKey: string;
  parshaLabel: string;
  subseries: string;
  title: string;
  subheading: string;
  opening: string;
  detailParagraphs: readonly string[];
  explanation: string;
  reflection: string;
  equations: readonly { hebrew: string; value: number; label: string }[];
  finalValue: string;
  finalLabel: string;
  bridgeLine: string;
  sourceLine: string;
  sourceText: string;
  sourceUrl: string;
  sourceLinkLabel: string;
};
export function normalizeGemParsha(key: string): string {
  return hebcalToParshaKey(key.replace(/^Parshas\s+/i, "").trim())
    .replace(/-/g, " ")
    .toLowerCase();
}
export function gematria(text: string): number {
  const values: Record<string, number> = {
    א: 1,
    ב: 2,
    ג: 3,
    ד: 4,
    ה: 5,
    ו: 6,
    ז: 7,
    ח: 8,
    ט: 9,
    י: 10,
    כ: 20,
    ך: 20,
    ל: 30,
    מ: 40,
    ם: 40,
    נ: 50,
    ן: 50,
    ס: 60,
    ע: 70,
    פ: 80,
    ף: 80,
    צ: 90,
    ץ: 90,
    ק: 100,
    ר: 200,
    ש: 300,
    ת: 400,
  };
  return [...text].reduce((sum, letter) => sum + (values[letter] ?? 0), 0);
}
const text = z.string().trim().min(1).max(8000);
export const hiddenGemContentSchema = z.object({
  slug: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(120),
  parshaKey: text
    .transform(normalizeGemParsha)
    .refine(
      (key) => PARSHIYOS.some((p) => !isYomTovReading(p) && normalizeGemParsha(p) === key),
      "Choose a regular parsha",
    ),
  parshaLabel: text,
  subseries: text,
  title: text.max(180),
  subheading: text,
  opening: text,
  detailParagraphs: z.array(text).max(12),
  explanation: text,
  reflection: text,
  equations: z
    .array(
      z.object({ hebrew: text.regex(/[א-ת]/), value: z.number().int().positive(), label: text }),
    )
    .min(2)
    .max(2)
    .refine(
      (eqs) => eqs.every((eq) => gematria(eq.hebrew) === eq.value),
      "Gematria does not match the Hebrew letters",
    ),
  finalValue: text,
  finalLabel: text,
  bridgeLine: text,
  sourceLine: text,
  sourceText: text.regex(/[א-ת]/),
  sourceUrl: z.url().refine((url) => url.startsWith("https://"), "Use an HTTPS primary-source URL"),
  sourceLinkLabel: text,
});
export const hiddenGemEditionSchema = z
  .object({
    readingDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((date) => {
        const d = new Date(`${date}T12:00:00Z`);
        return (
          Number.isFinite(d.getTime()) &&
          d.toISOString().slice(0, 10) === date &&
          d.getUTCDay() === 6
        );
      }, "Choose a valid Shabbos reading date"),
    status: z.enum(["draft", "published"]),
    sourceVerified: z.boolean(),
    question: text,
    content: hiddenGemContentSchema,
  })
  .refine(
    (row) => row.status !== "published" || row.sourceVerified,
    "Verify the primary source before publishing",
  )
  .refine(
    (row) => normalizeGemParsha(row.content.parshaLabel) === row.content.parshaKey,
    "Parsha label and key must match",
  );
export type HiddenGemEdition = z.infer<typeof hiddenGemEditionSchema>;
export type DatedHiddenGem = HiddenGemEdition["content"] & {
  readingDate: string;
  question: string;
};
export type HomepageGemContext = {
  normalizedCollectionKey: string;
  activeParshaKey: string | null;
  isFallback: boolean;
  isYomTov: boolean;
  readingDate: string | null;
};
// Exact reading-date identity, never a static or previous-year substitute.
export function homepageHiddenGem(
  context: HomepageGemContext,
  now: Date,
  editions: readonly DatedHiddenGem[],
): DatedHiddenGem | undefined {
  if (
    context.isFallback ||
    context.isYomTov ||
    !context.readingDate ||
    !Number.isFinite(now.getTime())
  )
    return;
  const reading = new Date(`${context.readingDate}T12:00:00Z`);
  if (
    !Number.isFinite(reading.getTime()) ||
    reading.toISOString().slice(0, 10) !== context.readingDate
  )
    return;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const days = (reading.getTime() - Date.parse(`${today}T12:00:00Z`)) / 86400000;
  if (days < 0 || days > 7) return;
  const key = normalizeGemParsha(context.normalizedCollectionKey);
  if (!context.activeParshaKey || normalizeGemParsha(context.activeParshaKey) !== key) return;
  return editions.find((gem) => gem.readingDate === context.readingDate && gem.parshaKey === key);
}
export function datedHiddenGem(edition: HiddenGemEdition): DatedHiddenGem {
  return { ...edition.content, readingDate: edition.readingDate, question: edition.question };
}

/**
 * P40: readers see "Shabbos, Dec 5, 2026", never the raw "2026-12-05".
 * Reading dates are validated Saturdays (yyyy-mm-dd); anything else is shown as given.
 */
export function formatGemReadingDate(date: string | null | undefined): string {
  if (!date) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const d = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== date) return date;
  const text = d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  return d.getUTCDay() === 6 ? `Shabbos, ${text}` : text;
}
