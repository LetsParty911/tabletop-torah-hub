export type Vort = { id: string; title: string; text: string; source: string; sourceUrl?: string; discussion?: string; hebrew?: string };
export const VORTS: { parshaKey: string; vorts: Vort[] }[] = [];
export const getVortsForParsha = () => [];