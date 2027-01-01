import {
  BOT_PATTERN_LABELS,
  BOT_PATTERNS,
  type BotPattern,
  type BotPatternCounts,
  type BotPatternDay,
} from "@/lib/bot-patterns";

export type BotPatternsReport = {
  order?: readonly BotPattern[];
  labels?: Record<BotPattern, string>;
  explanations?: Record<BotPattern, string>;
  totals: BotPatternCounts;
  byDay: BotPatternDay[];
};

function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m || !d) return day;
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** P36: set-aside sessions per day, split by the bot pattern each one matched. */
export default function BotsByPatternCard({ data }: { data?: BotPatternsReport | null }) {
  if (!data) return null;
  const order = data.order ?? BOT_PATTERNS;
  const labels = data.labels ?? BOT_PATTERN_LABELS;
  const total = order.reduce((sum, p) => sum + (data.totals[p] ?? 0), 0);

  return (
    <section
      aria-labelledby="bots-by-pattern-heading"
      className="space-y-4 rounded-lg border border-border bg-background/50 p-4 sm:p-5"
    >
      <div>
        <h3 id="bots-by-pattern-heading" className="font-serif text-lg font-semibold text-primary">
          Bots by pattern
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {total.toLocaleString()} sessions were set aside (not counted as visitors) in this period.
          Each one shows under the first pattern it matched. Days are New York days.
        </p>
      </div>
      {total === 0 ? (
        <p className="text-sm text-muted-foreground">No set-aside sessions in this period.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Day
                </th>
                {order.map((p) => (
                  <th
                    key={p}
                    scope="col"
                    className="py-2 pr-3 text-right font-semibold"
                    title={data.explanations?.[p]}
                  >
                    {labels[p]}
                  </th>
                ))}
                <th scope="col" className="py-2 text-right font-semibold">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {data.byDay.map((row) => (
                <tr key={row.day} className="border-b border-border/60">
                  <th scope="row" className="whitespace-nowrap py-1.5 pr-3 text-left font-normal">
                    {dayLabel(row.day)}
                  </th>
                  {order.map((p) => (
                    <td key={p} className="py-1.5 pr-3 text-right tabular-nums">
                      {(row.counts[p] ?? 0).toLocaleString()}
                    </td>
                  ))}
                  <td className="py-1.5 text-right font-semibold tabular-nums">
                    {row.total.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <th scope="row" className="py-2 pr-3 text-left">
                  All days
                </th>
                {order.map((p) => (
                  <td key={p} className="py-2 pr-3 text-right tabular-nums">
                    {(data.totals[p] ?? 0).toLocaleString()}
                  </td>
                ))}
                <td className="py-2 text-right tabular-nums">{total.toLocaleString()}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {data.explanations && (
        <dl className="grid grid-cols-1 gap-2 border-t border-border pt-3 text-xs text-muted-foreground sm:grid-cols-2">
          {order.map((p) => (
            <div key={p}>
              <dt className="font-semibold text-foreground">{labels[p]}</dt>
              <dd>{data.explanations?.[p]}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
