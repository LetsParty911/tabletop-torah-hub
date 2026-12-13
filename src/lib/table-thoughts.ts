import { toParshaComparableKey } from "@/lib/parsha-normalize";

export type TableThought = { quote: string; sourceHebrew: string };

// Weekly editorial checklist: approve a short reflection and verify its Torah source.
// Never display a thought for an unrelated reading.
const TABLE_THOUGHTS = new Map<string, TableThought>([
  [toParshaComparableKey("Chayei Sarah"), {
    quote: "Eliezer asked for a drink. Rivkah offered to water his camels, too. Sometimes, what we do beyond what’s asked changes everything.",
    sourceHebrew: "על פי בראשית כ״ד, י״ז–כ׳",
  }],
  ["toldos", {
    quote: "When one well closes, keep digging. Your Rechovos may be just one more well away.",
    sourceHebrew: "על פי בראשית כ״ו, י״ח–כ״ב",
  }],
  [toParshaComparableKey("Vayigash"), {
    quote: "When Yosef revealed himself to his brothers, he acknowledged what they had done, yet reminded them that Hashem had sent him ahead to preserve life. Seeing Hashem’s hand in our own story can help us choose reconciliation over resentment.",
    sourceHebrew: "על פי בראשית מ״ה, ד׳–ה׳",
  }],
  ["mikeitz", {
    quote: "When Yosef stood before Paroh, he had every reason to promote himself. Instead, he gave the credit to Hashem. True greatness begins with knowing where our abilities come from.",
    sourceHebrew: "על פי בראשית מ״א, ט״ז",
  }],
]);

export function getTableThought(reading: string): TableThought | undefined {
  return TABLE_THOUGHTS.get(toParshaComparableKey(reading));
}
