/** P27 part 2: the weekly parsha intro. Owner-approved text only (static, no DB).
 * Workflow: drafted Wednesday, approved by the owner, shown with the Thursday 8 PM drop.
 * Verses checked on Sefaria; reading and haftarah on Hebcal. */
export type ParshaIntro = {
  reading: string; // canonical slug, e.g. "shemos"
  year: number;
  refs: string;
  whatHappens: string;
  theme: string;
  forFamilies: string;
  question: string;
};

export const PARSHA_INTROS: ParshaIntro[] = [
  {
    reading: "shemos",
    year: 5787,
    refs: "Exodus 1:1–6:1 · Haftarah Isaiah 27:6–28:13, 29:22–23",
    whatHappens:
      "Yaakov's family grows into a nation in Egypt, and a new king “who did not know Yosef” (1:8) enslaves them. The midwives Shifrah and Puah refuse Pharaoh's order (1:15–17), so Pharaoh commands that every baby boy be thrown into the Nile (1:22). Moshe is drawn from the water and raised by Pharaoh's daughter (2:10). He goes out to his brothers and sees their suffering (2:11), flees to Midian, and meets Hashem at a bush that burns but is not consumed (3:2). He returns to Pharaoh, who answers “Who is Hashem?” (5:2), and the work only gets harder, until Hashem promises: “Now you will see” (6:1).",
    theme:
      "Redemption begins with noticing. Moshe “went out to his brothers” and saw their burden. At the bush he “turned aside to look” (3:3), and Hashem says, “I have surely seen the suffering of My people” (3:7).",
    forFamilies:
      "Children learn from the midwives that courage can be quiet, and from Moshe that stopping to look at someone else's trouble is where helping starts.",
    question:
      "Moshe turned aside to look at something everyone else might have walked past. What did you notice this week that others didn't?",
  },
];

export function parshaIntroFor(reading: string | null | undefined, year: number | null | undefined): ParshaIntro | null {
  if (!reading || !year) return null;
  const key = reading.trim().toLowerCase().replace(/^(parshas|parashat)\s+/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return PARSHA_INTROS.find(i => i.reading === key && i.year === year) ?? null;
}
