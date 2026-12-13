/**
 * Homepage-only seasonal eligibility. Archive/public PDF routes are intentionally
 * unaffected. Use the Diaspora Hebrew calendar in the site's Eastern timezone.
 * On Saturday the existing Hebcal reading rollover proves Havdalah has passed;
 * on other days the civil-day boundary is conservative (never hide early).
 */
export type SeasonalTopic = "Chanukah" | "Purim" | "Pesach" | "Shavuos" | "Rosh Hashanah" | "Yom Kippur" | "Sukkos";
type SeasonalResource = {
  parsha_key?: string | null;
  title?: string | null;
  subtitle?: string | null;
  tags?: readonly string[] | null;
  description?: string | null;
  publication_id?: string | null;
};
const patterns: [RegExp, SeasonalTopic][] = [
  [/\b(?:chanukah?|hanukkah?|hanukah?|chanukkah?)\b/i, "Chanukah"],
  [/\bpurim\b/i, "Purim"],
  [/\b(?:pesach|passover)\b/i, "Pesach"],
  [/\b(?:shavuos|shavuot)\b/i, "Shavuos"],
  [/\brosh hashanah?\b/i, "Rosh Hashanah"],
  [/\byom kippur\b/i, "Yom Kippur"],
  [/\b(?:sukkos|sukkot|simchas torah|simchat torah|sh(?:e)?mini atzeres|shemini atzeret)\b/i, "Sukkos"],
];
export function seasonalTopic(resource: SeasonalResource): SeasonalTopic | null {
  const explicit = [resource.title, resource.subtitle, ...(resource.tags ?? [])].filter(Boolean).join(" ");
  for (const [pattern, topic] of patterns) if (pattern.test(explicit)) return topic;
  // This generic recurring title has an issue-specific holiday description.
  if (resource.publication_id === "0a9786e9-79ef-49a6-93e9-63fb2c52f781" &&
      /^(?:inspiring\s+)?chanukah stories\b/i.test(resource.description?.trim() ?? "")) return "Chanukah";
  return null;
}
function holidayCollection(key: string | null | undefined): SeasonalTopic | null {
  const normalized = (key ?? "").trim().replace(/^parshas\s+/i, "");
  for (const [pattern, topic] of patterns) {
    const match = normalized.match(pattern);
    if (match?.[0] === normalized) return topic;
  }
  if (/^zos chanukah$/i.test(normalized)) return "Chanukah";
  return null;
}
const east = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const hebrew = new Intl.DateTimeFormat("en-US-u-ca-hebrew", { timeZone: "UTC", month: "long", day: "numeric" });
function localDate(now: Date): Date {
  const parts = east.formatToParts(now);
  const part = (type: string) => parts.find(p => p.type === type)?.value;
  return new Date(`${part("year")}-${part("month")}-${part("day")}T12:00:00Z`);
}
function shift(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}
function hebrewDay(date: Date): { month: string; day: number } {
  const parts = hebrew.formatToParts(date);
  return { month: parts.find(p => p.type === "month")?.value ?? "", day: Number(parts.find(p => p.type === "day")?.value) };
}
function begins(topic: SeasonalTopic, date: Date): boolean {
  const {month, day} = hebrewDay(date);
  switch (topic) {
    case "Chanukah": return month === "Kislev" && day === 25;
    case "Purim": return (month === "Adar" || month === "Adar II") && day === 14;
    case "Pesach": return month === "Nisan" && day === 15;
    case "Shavuos": return month === "Sivan" && day === 6;
    case "Rosh Hashanah": return month === "Tishri" && day === 1;
    case "Yom Kippur": return month === "Tishri" && day === 10;
    case "Sukkos": return month === "Tishri" && day === 15;
  }
}
const duration: Record<SeasonalTopic, number> = {
  Chanukah: 8, Purim: 2, Pesach: 8, Shavuos: 2, "Rosh Hashanah": 2, "Yom Kippur": 1, Sukkos: 9,
};
/** Permit preparation up to two weeks before each holiday and its full duration. */
export function activeSeasonalTopics(now: Date, readingDate: string | null): Set<SeasonalTopic> | null {
  // Missing calendar evidence: preserve availability rather than guess.
  if (!readingDate || !Number.isFinite(now.getTime())) return null;
  let today = localDate(now);
  if (today.getUTCDay() === 6 && readingDate > today.toISOString().slice(0, 10)) today = shift(today, 1);
  const active = new Set<SeasonalTopic>();
  for (const topic of Object.keys(duration) as SeasonalTopic[]) {
    for (let offset = -(duration[topic] - 1); offset <= 14; offset++) {
      if (begins(topic, shift(today, offset))) {
        active.add(topic);
        break;
      }
    }
  }
  return active;
}
export function keepSeasonalHomepageResource(
  resource: SeasonalResource,
  active: ReadonlySet<SeasonalTopic> | null,
  isRegularOriginal: boolean,
): boolean {
  if (!active) return true;
  const collectionTopic = holidayCollection(resource.parsha_key);
  if (collectionTopic) return active.has(collectionTopic);
  // A normal weekly original may contain a holiday question or sidebar.
  // Never suppress the regular Parsha edition for that reason.
  if (isRegularOriginal || /\bparsh(?:as|at|a)\s+/i.test(resource.title ?? "")) return true;
  const topic = seasonalTopic(resource);
  return topic === null || active.has(topic);
}
