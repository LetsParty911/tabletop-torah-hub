import { useEffect, useState } from "react";
import type { WindowSummary } from "@/lib/engagement-report";
import {
  useEngagementReportLoader,
  type EngagementReportData,
} from "@/lib/engagement-report-loader";
import { percentChange } from "@/lib/analytics-display-extras";

const MEASURES: Array<[string, (s: WindowSummary) => number]> = [
  ["Readers", (s) => s.visitors],
  ["New readers", (s) => s.newVisitors],
  ["Visits", (s) => s.sessions.qualified],
  ["PDFs opened", (s) => s.openClicks + s.downloadRequests],
];

/** Week-over-week, loaded automatically, shown first on Overview. */
export default function WeekOverWeek({ accessToken }: { accessToken: string }) {
  const [data, setData] = useState<EngagementReportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useEngagementReportLoader(accessToken);
  useEffect(() => {
    let live = true;
    load()
      .then((d) => {
        if (live) setData(d);
      })
      .catch((e) => {
        if (live)
          setError(e instanceof Error ? e.message : "Could not load the weekly comparison.");
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  return (
    <section
      aria-labelledby="wow-heading"
      className="rounded-md border border-border bg-background/50 p-3"
    >
      <h3 id="wow-heading" className="font-serif text-lg font-semibold text-primary">
        This week vs last week
      </h3>
      {error && <p className="mt-1 text-sm text-destructive">{error}</p>}
      {!data && !error && (
        <p className="mt-1 text-sm text-muted-foreground">Loading the weekly comparison…</p>
      )}
      {data && (
        <div className="mt-2 grid gap-3 md:grid-cols-3">
          {[...data.comparisons]
            .sort((a, b) => (a.id === "week" ? -1 : b.id === "week" ? 1 : 0))
            .map((c) => (
              <div key={c.id}>
                <p className="text-xs font-semibold text-muted-foreground">{c.label}</p>
                <dl className="mt-1 space-y-1 text-sm">
                  {MEASURES.map(([label, pick]) => {
                    const now = pick(c.currentSummary);
                    const before = pick(c.previousSummary);
                    const pct = percentChange(now, before);
                    return (
                      <div key={label} className="flex items-baseline justify-between gap-2">
                        <dt>{label}</dt>
                        <dd className="tabular-nums">
                          <b>{now}</b>{" "}
                          <span className="text-xs text-muted-foreground">vs {before}</span>
                          {pct && (
                            <span
                              className={`ml-1 text-xs font-semibold ${pct.startsWith("-") ? "text-destructive" : "text-primary"}`}
                            >
                              {pct}
                            </span>
                          )}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}
