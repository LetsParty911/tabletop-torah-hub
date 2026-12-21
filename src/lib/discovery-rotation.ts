import { toParshaComparableKey } from "./parsha-normalize";
import { hiddenGemWeekIndex } from "./table-chooser";

// Weekly editorial cohort reviewed 2026-12-20 (ET). These six independent
// Vayigash 5787 series had 0–2 distinct qualified PDF-opening visitors in
// the preceding release week. Alphabetical order, not popularity ranking.
// See docs/verification/reader-experience-round2-2026-12-20.md for method.
export const DISCOVERY_SERIES = [
  "e71708c6-d731-40f8-829f-7924e66d8a8f", // Gibor HaChayil
  "3213db01-2e86-49bc-9ef1-16f977c02336", // Parsha Inspiration in Poetry
  "f231057a-5ac8-4e56-ae6d-a22cee62030a", // Peninei Mechkerei Eretz
  "6a7d9744-96ef-4728-b329-eb7a4b2dba32", // The Parsha in Rhyme
  "f615aec3-bc63-45ae-a4ea-8e10f4f5ce00", // Timely Torah Insights
  "ae0f869b-13bd-4483-8e1d-fcc4e077cee3", // Zichron Avinoam
] as const;

type Issue = { id: string; publication_id?: string | null; parsha_key: string | null; jewish_year?: number | null };

/** Rotate a reviewed cohort once per actual published reading. No analytics
 * queries at request time; title lookalikes, other readings and other years
 * cannot supply the promoted item. Never reorder or duplicate catalogue cards. */
export function pickDiscoveryIssue<T extends Issue>(resources: readonly T[], parsha: string | null | undefined, year: number | null): T | null {
  const week = hiddenGemWeekIndex(parsha, year);
  if (week === null || !parsha) return null;
  const key = toParshaComparableKey(parsha);
  const available = resources.filter(r => r.parsha_key && toParshaComparableKey(r.parsha_key) === key && r.jewish_year === year);
  for (let offset = 0; offset < DISCOVERY_SERIES.length; offset++) {
    const series = DISCOVERY_SERIES[(week + offset) % DISCOVERY_SERIES.length];
    const issue = available.filter(r => r.publication_id === series).sort((a, b) => a.id.localeCompare(b.id))[0];
    if (issue) return issue;
  }
  return null;
}
