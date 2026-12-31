// Search-only spelling help for parsha and Yom Tov names. Keys are the site's
// own display spelling; values are spellings readers type (Ashkenazi, Sefardi
// or modern Israeli, and common misspellings). Matching folds every variant to
// the display spelling on BOTH sides, so stored titles and descriptions are
// never changed and no database work is needed.

export const PARSHA_SEARCH_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "Bereishis": ["bereshit", "bereishit", "bereshis", "breishis", "breishit", "bereishes", "bereisheet", "beresheet", "bereishith"],
  "Noach": ["noah", "noakh", "noiach"],
  "Lech Lecha": ["lekh lekha", "lech lcha", "lech lechah", "lech lecho", "lekh lecha"],
  "Vayeira": ["vayera", "vayeirah", "vayero", "vayeiro", "vaiyera", "vayerah"],
  "Chayei Sarah": ["chayei sara", "chaye sarah", "chaye sara", "chaya sarah", "chayeh sarah", "hayei sarah", "hayei sara", "chayei soroh", "chayei sorah", "chayeh sara"],
  "Toldos": ["toldot", "toldoth", "toldois", "toledot", "toldos"],
  "Vayetzei": ["vayeitzei", "vayetze", "vayeitze", "vayetsei", "vayeytzei", "vayetzai", "vayeitzai", "vayetse"],
  "Vayishlach": ["vayishlah", "vayishloch", "vayishlakh", "vayishlach"],
  "Vayeishev": ["vayeshev", "vayeishiv", "vayeshiv", "vayeishev", "vayeshev", "vayesheiv"],
  "Mikeitz": ["miketz", "mikketz", "mikaitz", "mikez", "mikets", "mikkeitz", "mikeits", "mi ketz"],
  "Vayigash": ["vayiggash", "vayigosh", "vayigash"],
  "Vayechi": ["vayehi", "vayechy", "vayichi", "vaychi", "vayechee", "vayhi", "vayechi", "vayeichi", "vayekhi", "vaichi", "vayichee"],
  "Shemos": ["shemot", "shmot", "shmos", "shemoth", "shemois", "shemoss", "shmois", "shemus"],
  "Va'eira": ["vaera", "vaeira", "vaeiro", "vaero", "vaeirah"],
  "Bo": [],
  "Beshalach": ["beshalah", "beshallach", "beshalakh", "beshalach", "bshalach", "beshalaich"],
  "Yisro": ["yitro", "yisroh", "yithro", "yisra", "yitroh", "jethro"],
  "Mishpatim": ["mishpotim", "mishpatem"],
  "Terumah": ["teruma", "truma", "trumah", "terumo", "trumo"],
  "Tetzaveh": ["tetzave", "tetsaveh", "tezaveh", "tetzaveh", "tetzavei", "titzaveh", "tetzava"],
  "Ki Sisa": ["ki tisa", "ki tissa", "ki sissa", "ki siso", "ki tiso", "ki sisah", "ki tisah"],
  "Vayakhel": ["vayakheil", "vayakel", "vayakhail", "vayakhal"],
  "Pekudei": ["pekude", "pekudey", "pikudei", "pekudai", "pkudei", "pekuday"],
  "Vayikra": ["vayiqra", "vayikroh", "vayikro", "vaikra"],
  "Tzav": ["tsav"],
  "Shemini": ["shmini", "shemeni", "shmeini", "sheminee"],
  "Tazria": ["tazriah", "sazria", "tazria", "tazriya", "tazrioh"],
  "Metzora": ["metsora", "metzorah", "metzoro", "mezora", "metzorah"],
  "Acharei Mos": ["acharei mot", "achrei mot", "achrei mos", "aharei mot", "acharey mot", "acharei mois", "achare mot"],
  "Kedoshim": ["kdoshim", "kedoshem"],
  "Emor": [],
  "Behar": ["behar sinai"],
  "Bechukosai": ["bechukotai", "bechukosay", "bechukotay", "bchukosai", "bechukoisai", "bechukosei", "bechukotei", "bechukossai"],
  "Bamidbar": ["bemidbar", "bamidbor", "bmidbar", "bamidbar"],
  "Naso": ["nasso", "nasoh", "nosso", "noso"],
  "Beha'aloscha": ["behaalotecha", "behaalotcha", "behaaloscha", "behaloscha", "behaalosecha", "behaalotchah", "behalotcha", "behaalothecha", "behaaloshcha", "behaaloscho"],
  "Shelach": ["shlach", "shelach lecha", "shlach lecha", "shelach lcha", "shlah", "shelah"],
  "Korach": ["korah", "korakh", "koirach", "korach"],
  "Chukas": ["chukat", "hukat", "chukkas", "chukkat", "chukos", "chukath"],
  "Balak": ["balaq", "bolok"],
  "Pinchas": ["pinhas", "pinchos", "pinechas", "pinkhas", "pinchus"],
  "Matos": ["matot", "mattos", "mattot", "matois"],
  "Masei": ["massei", "masey", "masai", "massey", "masei"],
  "Devarim": ["dvarim", "devorim", "dvorim", "devarim"],
  "Va'eschanan": ["vaetchanan", "vaeschanan", "vaeschonon", "vaetchonon", "vaeschanon", "vaethanan", "vaeschonan"],
  "Eikev": ["ekev", "eikev", "aikev", "eqev", "ekeiv"],
  "Re'eh": ["reeh", "ree", "reah", "reei"],
  "Shoftim": ["shofetim", "shoiftim", "shoftem"],
  "Ki Seitzei": ["ki teitzei", "ki tetzei", "ki seitze", "ki teitze", "ki tetse", "ki seytzei", "ki setzei", "ki saitzai", "ki tetze", "ki teze", "ki tseitsei"],
  "Ki Savo": ["ki tavo", "ki sovo", "ki tovo", "ki savoh", "ki tavoh", "ki soivo"],
  "Nitzavim": ["nitsavim", "nitzovim", "nitzavem", "nitzovim"],
  "Vayeilech": ["vayelech", "vayeileich", "vayelekh", "vayeileh", "vayeilach"],
  "Ha'azinu": ["haazinu", "haazeinu", "haazino", "haazinoo", "haazeenu"],
  "Vezos Habrachah": ["vezot haberakhah", "vezot habracha", "vezot haberacha", "vzot habracha", "vezos haberachah", "vezos habracha", "vzos habracha", "vezos haberacha", "vezot habrachah"],
  "Rosh Hashanah": ["rosh hashana", "rosh hashono", "rosh hashonah", "rosh hashanna"],
  "Yom Kippur": ["yom kipur", "yom kipper", "yom hakippurim", "yom kippor"],
  "Sukkos": ["sukkot", "succos", "succot", "sukot", "sukos", "succoth", "sukkoth", "sukkois"],
  "Shemini Atzeres": ["shmini atzeret", "shemini atzeret", "shmini atzeres", "shemini atzeress"],
  "Simchas Torah": ["simchat torah", "simhat torah", "simchas toirah"],
  "Pesach": ["passover", "pessach", "pesah", "peisach"],
  "Shavuos": ["shavuot", "shavuous", "shvuos", "shavuoth", "shavuois", "shevuos"],
};

/** Hebrew names readers type (with or without nikud; nikud and geresh are
 * folded away). Search and /parsha routes both use them. */
export const PARSHA_HEBREW_NAMES: Readonly<Record<string, readonly string[]>> = {
  "Bereishis": ["בראשית"], "Noach": ["נח"], "Lech Lecha": ["לך לך"], "Vayeira": ["וירא"],
  "Chayei Sarah": ["חיי שרה"], "Toldos": ["תולדות"], "Vayetzei": ["ויצא"], "Vayishlach": ["וישלח"],
  "Vayeishev": ["וישב"], "Mikeitz": ["מקץ"], "Vayigash": ["ויגש"], "Vayechi": ["ויחי"],
  "Shemos": ["שמות"], "Va'eira": ["וארא"], "Bo": ["בא"], "Beshalach": ["בשלח"], "Yisro": ["יתרו"],
  "Mishpatim": ["משפטים"], "Terumah": ["תרומה"], "Tetzaveh": ["תצוה", "תצווה"], "Ki Sisa": ["כי תשא"],
  "Vayakhel": ["ויקהל"], "Pekudei": ["פקודי"], "Vayikra": ["ויקרא"], "Tzav": ["צו"], "Shemini": ["שמיני"],
  "Tazria": ["תזריע"], "Metzora": ["מצורע"], "Acharei Mos": ["אחרי מות"], "Kedoshim": ["קדושים"],
  "Emor": ["אמור"], "Behar": ["בהר"], "Bechukosai": ["בחוקותי", "בחקתי", "בחקותי"], "Bamidbar": ["במדבר"],
  "Naso": ["נשא"], "Beha'aloscha": ["בהעלותך"], "Shelach": ["שלח", "שלח לך"], "Korach": ["קרח", "קורח"],
  "Chukas": ["חקת", "חוקת"], "Balak": ["בלק"], "Pinchas": ["פנחס", "פינחס"], "Matos": ["מטות"],
  "Masei": ["מסעי"], "Devarim": ["דברים"], "Va'eschanan": ["ואתחנן"], "Eikev": ["עקב"], "Re'eh": ["ראה"],
  "Shoftim": ["שופטים", "שפטים"], "Ki Seitzei": ["כי תצא"], "Ki Savo": ["כי תבוא", "כי תבא"],
  "Nitzavim": ["נצבים", "ניצבים"], "Vayeilech": ["וילך"], "Ha'azinu": ["האזינו"],
  "Vezos Habrachah": ["וזאת הברכה"], "Rosh Hashanah": ["ראש השנה"],
  "Yom Kippur": ["יום כפור", "יום כיפור", "יום הכפורים", "יום הכיפורים"], "Sukkos": ["סוכות", "סכות"],
  "Shemini Atzeres": ["שמיני עצרת"], "Simchas Torah": ["שמחת תורה"], "Pesach": ["פסח"], "Shavuos": ["שבועות"],
};

/** Lower-case, strip accents and apostrophes, treat hyphens as spaces. */
export function foldSearchText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    // Hebrew nikud and cantillation marks; maqaf counts as a hyphen.
    .replace(/[\u0591-\u05BD\u05BF-\u05C7]/g, "")
    .toLowerCase()
    .replace(/['’‘`ʼ\u05F3\u05F4"״]/g, "")
    .replace(/[-‐‑–—\u05BE]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type Entry = { display: string; folded: string };

const VARIANTS = new Map<string, Entry>();
const DISPLAY: Entry[] = [];
for (const [display, variants] of Object.entries(PARSHA_SEARCH_ALIASES)) {
  const entry = { display, folded: foldSearchText(display) };
  DISPLAY.push(entry);
  for (const variant of [...variants, ...(PARSHA_HEBREW_NAMES[display] ?? [])]) {
    const v = foldSearchText(variant);
    if (v && v !== entry.folded && !VARIANTS.has(v)) VARIANTS.set(v, entry);
  }
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Longest first, so "acharei mot" wins over "acharei".
// Unicode-aware word edges: \\b does not see Hebrew letters as word characters.
const VARIANT_RE = new RegExp(
  `(?<![\\p{L}\\p{N}_])(?:${[...VARIANTS.keys()].sort((a, b) => b.length - a.length).map(escape).join("|")})(?![\\p{L}\\p{N}_])`,
  "gu",
);

/** The display name a whole string names (any spelling or Hebrew), or null. */
export function readingNameFor(text: string): string | null {
  const folded = foldSearchText(text).replace(/^(?:parshas|parashat|parshat|parsha|פרשת)\s+/, "");
  if (!folded) return null;
  const exact = DISPLAY.find((entry) => entry.folded === folded);
  return exact?.display ?? VARIANTS.get(folded)?.display ?? null;
}

/** Folded text with every known variant replaced by the display spelling. */
export function foldParshaSpellings(text: string): string {
  return foldSearchText(text).replace(VARIANT_RE, (m) => VARIANTS.get(m)?.folded ?? m);
}

/** The reading a query names under another spelling, e.g. "Vayehi" -> Vayechi. */
export function parshaSpellingCorrection(query: string): { typed: string; display: string } | null {
  const folded = foldSearchText(query);
  VARIANT_RE.lastIndex = 0;
  const match = VARIANT_RE.exec(folded);
  VARIANT_RE.lastIndex = 0;
  if (!match) return null;
  const entry = VARIANTS.get(match[0]);
  return entry ? { typed: match[0], display: entry.display } : null;
}

function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 99;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length]!;
}

/**
 * A close reading name for a short query that matched nothing, e.g.
 * "Vayechhi" -> "Vayechi". Only for queries of up to three words.
 */
export function suggestParshaName(query: string): string | null {
  const folded = foldSearchText(query);
  if (folded.length < 3 || folded.split(" ").length > 3) return null;
  const limit = folded.length >= 7 ? 2 : 1;
  let best: { display: string; d: number } | null = null;
  const consider = (candidate: string, display: string) => {
    const d = distance(folded, candidate);
    if (d <= limit && (!best || d < best.d)) best = { display, d };
  };
  for (const entry of DISPLAY) consider(entry.folded, entry.display);
  for (const [variant, entry] of VARIANTS) consider(variant, entry.display);
  const found = best as { display: string; d: number } | null;
  if (!found || foldSearchText(found.display) === folded) return null;
  return found.display;
}

/**
 * Single-word spelling pairs (e.g. "tisa" -> "sisa", "shemot" -> "shemos")
 * for word-by-word search such as the homepage's live search.
 */
export const PARSHA_SPELLING_WORDS: Readonly<Record<string, string>> = (() => {
  const words: Record<string, string> = {};
  for (const [variant, entry] of VARIANTS) {
    const from = variant.split(" ");
    const to = entry.folded.split(" ");
    if (from.length !== to.length) continue;
    from.forEach((word, i) => {
      const target = to[i]!.replace(/\s/g, "");
      if (word !== target && word.length >= 3 && !(word in words)) words[word] = target;
    });
  }
  return words;
})();
