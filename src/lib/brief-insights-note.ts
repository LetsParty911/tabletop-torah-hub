/** P40: the week line on /brief-insights; never says "nothing available". */
export function briefInsightsWeekNote(
  label: string,
  printableCount: number,
  hasEarlierInsights: boolean,
): string {
  const earlier = hasEarlierInsights ? " Insights from earlier weeks follow." : "";
  return printableCount > 0
    ? `This week's Brief Insights for ${label} are in the printable ${printableCount === 1 ? "edition" : "editions"} below.${earlier}`
    : `${hasEarlierInsights ? "Insights from earlier weeks are below, and every" : "Every"} printable Brief Insights edition is in the archive.`;
}
