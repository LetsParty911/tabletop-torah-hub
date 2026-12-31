/** P27 part 1: "Your Shabbos Table, Ready in Minutes": three picks for one table.
 * Editor's picks are kept here as static content (owner-approved per week; no DB).
 * Without editor's picks for the week, a fallback picks one per role from formats. */
export type SelectionRole = "discuss" | "inspire" | "learn";
export type SelectionCandidate = {
  id: string;
  title: string;
  page_count: number | null;
  format_type: string | null;
  content_type?: string | null;
  parsha_key?: string | null;
  jewish_year?: number | null;
};
export type SelectionPick<T extends SelectionCandidate = SelectionCandidate> = { role: SelectionRole; resource: T };

export const SELECTION_ROLES: SelectionRole[] = ["discuss", "inspire", "learn"];
export const ROLE_LABEL: Record<SelectionRole, string> = { discuss: "Discuss", inspire: "Inspire", learn: "Learn" };
export const ROLE_LINE: Record<SelectionRole, string> = {
  discuss: "Questions the whole table can answer.",
  inspire: "A story to tell at the table.",
  learn: "One deeper idea on the parsha.",
};

/** Editor's picks, approved by the owner (Shemos 5787: approved 31 Dec 2026 with the P27 plan). */
export const EDITOR_PICKS: { reading: string; year: number; picks: Record<SelectionRole, string> }[] = [
  {
    reading: "shemos",
    year: 5787,
    picks: {
      discuss: "a7a14e40-3509-4e68-8764-c395a5e53e59", // Parsha Questions & Answers
      inspire: "15aa0fd6-da87-4346-8057-df9a95516c88", // Stories for the Shabbos Table
      learn: "197161b8-d59c-4313-aadf-aa4cb840687b", // Parsha Pearls from the Ramban
    },
  },
];

const ROLE_FORMATS: Record<SelectionRole, string[]> = {
  discuss: ["Questions & Answers", "Puzzles & Activities"],
  inspire: ["Stories"],
  learn: ["Meforshim & Medrash", "Short Vorts"],
};
export const MAX_PAGES_EACH = 4;
export const MAX_PAGES_TOTAL = 8;

function fits(role: SelectionRole, r: SelectionCandidate): boolean {
  const formats = ROLE_FORMATS[role];
  const pages = r.page_count ?? 0;
  return pages >= 1 && pages <= MAX_PAGES_EACH &&
    (formats.includes(r.format_type ?? "") || formats.includes(r.content_type ?? ""));
}

/** Three picks (or two), in role order; null when fewer than two can be found. */
export function pickWeeklySelection<T extends SelectionCandidate>(
  resources: readonly T[], reading: string | null | undefined, year: number | null | undefined,
): SelectionPick<T>[] | null {
  if (!reading || !resources.length) return null;
  const key = reading.trim().toLowerCase();
  const editor = EDITOR_PICKS.find(e => e.reading === key && e.year === year);
  const used = new Set<string>();
  const chosen = new Map<SelectionRole, T>();
  if (editor) {
    for (const role of SELECTION_ROLES) {
      const r = resources.find(x => x.id === editor.picks[role]);
      if (r) { chosen.set(role, r); used.add(r.id); }
    }
  }
  for (const role of SELECTION_ROLES) {
    if (chosen.has(role)) continue;
    const best = resources
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => !used.has(r.id) && fits(role, r))
      .sort((a, b) => (a.r.page_count ?? 0) - (b.r.page_count ?? 0) || a.i - b.i)[0];
    if (best) { chosen.set(role, best.r); used.add(best.r.id); }
  }
  let picks = SELECTION_ROLES.filter(role => chosen.has(role)).map(role => ({ role, resource: chosen.get(role)! }));
  // Keep the packet short: drop the longest fallback pick while over the total.
  while (picks.length > 2 && totalPages(picks) > MAX_PAGES_TOTAL) {
    const editorIds = new Set(editor ? Object.values(editor.picks) : []);
    const drop = picks.filter(p => !editorIds.has(p.resource.id)).sort((a, b) => (b.resource.page_count ?? 0) - (a.resource.page_count ?? 0))[0];
    if (!drop) break;
    picks = picks.filter(p => p !== drop);
  }
  return picks.length >= 2 ? picks : null;
}

export function totalPages(picks: readonly SelectionPick[]): number {
  return picks.reduce((n, p) => n + (p.resource.page_count ?? 0), 0);
}
