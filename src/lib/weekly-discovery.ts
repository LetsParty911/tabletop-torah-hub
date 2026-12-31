// Pure helpers for the homepage's live search of the weekly collection, the
// card/list layout choice and the reader preferences kept in this browser.

import { PARSHA_SPELLING_WORDS } from "@/lib/parsha-search-aliases";

export type WeeklyViewMode = "card" | "list";
export type WeeklyAudiencePref = "All" | "Children" | "Families" | "Adults";
export type WeeklyPreferences = { view: WeeklyViewMode; audience: WeeklyAudiencePref };

export const WEEKLY_PREFERENCES_STORAGE_KEY = "tftt.weekly-preferences.v1";
export const DEFAULT_WEEKLY_PREFERENCES: WeeklyPreferences = { view: "card", audience: "All" };
export const WEEKLY_SEARCH_MAX_LENGTH = 100;

const AUDIENCES: readonly string[] = ["All", "Children", "Families", "Adults"];

// Each spelling maps to one shared form, so either spelling finds the other.
const OWN_SPELLINGS: Readonly<Record<string, string>> = {
  shabbat: "shabbos", shabbes: "shabbos", shabbath: "shabbos", sabbath: "shabbos",
  midrash: "medrash", midrashim: "medrash", medrashim: "medrash",
  parasha: "parsha", parashah: "parsha", parashat: "parsha", parshah: "parsha", parshas: "parsha", parshat: "parsha",
  halakha: "halacha", halakhah: "halacha", halachah: "halacha",
  mishnah: "mishna", gemarah: "gemara",
  mitzvot: "mitzvah", mitzvos: "mitzvah", mitzvahs: "mitzvah", mitzva: "mitzvah",
  hanukkah: "chanukah", hanukah: "chanukah", chanukkah: "chanukah", chanuka: "chanukah",
  sukkot: "sukkos", succot: "sukkos", succos: "sukkos",
  passover: "pesach", shavuot: "shavuos",
  bereshit: "bereishis", bereshis: "bereishis", genesis: "bereishis",
  shemot: "shemos", exodus: "shemos",
  miketz: "mikeitz", mikketz: "mikeitz", mikaitz: "mikeitz",
  vayeitzei: "vayetzei", vayeitze: "vayetzei", vayehi: "vayechi",
  joseph: "yosef", jacob: "yaakov", moses: "moshe", pharaoh: "paroh", paro: "paroh",
  nachmanides: "ramban", maimonides: "rambam",
  tefillah: "tefilla", tefilah: "tefilla", tefila: "tefilla",
  berachah: "bracha", beracha: "bracha", brachah: "bracha",
  stories: "story", puzzles: "puzzle", questions: "question", answers: "answer",
  kids: "children", child: "children", family: "families", adult: "adults",
};
// Reading names typed in other spellings (Vayehi, Shemot, Ki Tisa...) join the
// site's own spelling; the words above win where both name a word.
const SPELLINGS: Readonly<Record<string, string>> = { ...PARSHA_SPELLING_WORDS, ...OWN_SPELLINGS };

const plain = (text: string) =>
  text.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/['’`]/g, "").replace(/\byom\s+tov\b/g, "yomtov");

const canonical = (word: string) => (Object.hasOwn(SPELLINGS, word) ? SPELLINGS[word] ?? word : word);

/** Lower-case words with alternative spellings folded to one form. */
export function tokenizeSearchText(input: string): string[] {
  return (plain(input).match(/[a-z0-9]+/g) ?? []).map(canonical);
}

// While someone is still typing "midr…", accept the spellings it could become.
function candidates(rawWord: string): string[] {
  const found = new Set([canonical(rawWord)]);
  if (rawWord.length >= 3) {
    for (const [spelling, shared] of Object.entries(SPELLINGS)) {
      if (spelling.startsWith(rawWord)) found.add(shared);
    }
  }
  return [...found];
}

export type SearchableWeeklyFields = Array<string | null | undefined>;

/** Every typed word must begin (or equal) a word in the publication's text. */
export function matchesWeeklySearch(fields: SearchableWeeklyFields, query: string): boolean {
  const typed = plain(query.slice(0, WEEKLY_SEARCH_MAX_LENGTH)).match(/[a-z0-9]+/g) ?? [];
  if (!typed.length) return true;
  const words = tokenizeSearchText(fields.filter((value): value is string => typeof value === "string").join(" "));
  if (!words.length) return false;
  return typed.every((rawWord) => {
    const options = candidates(rawWord);
    return words.some((word) => word.startsWith(rawWord) || options.some((option) => word === option || word.startsWith(option)));
  });
}

export function parseWeeklyPreferences(raw: string | null): WeeklyPreferences {
  if (!raw) return { ...DEFAULT_WEEKLY_PREFERENCES };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_WEEKLY_PREFERENCES };
    const record = parsed as Record<string, unknown>;
    const audience = record["audience"];
    return {
      view: record["view"] === "list" ? "list" : "card",
      audience: typeof audience === "string" && AUDIENCES.includes(audience) ? (audience as WeeklyAudiencePref) : "All",
    };
  } catch {
    return { ...DEFAULT_WEEKLY_PREFERENCES };
  }
}

export const isDefaultWeeklyPreferences = (prefs: WeeklyPreferences) => prefs.view === "card" && prefs.audience === "All";
