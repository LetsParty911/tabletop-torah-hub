import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useEngagementReportLoader, type EngagementReportData } from "@/lib/engagement-report-loader";
import { percentChange } from "@/lib/analytics-display-extras";
import type { WindowSummary } from "@/lib/engagement-report";

type Data = EngagementReportData;

const METRICS: Array<[string, (s: WindowSummary) => number]> = [
  ["Unique human visitors", (s) => s.visitors],
  ["Qualified sessions", (s) => s.sessions.qualified],
  ["…of which high-confidence", (s) => s.sessions.highConfidence],
  ["…of which likely human", (s) => s.sessions.likelyHuman],
  ["New visitors", (s) => s.newVisitors],
  ["Returning visitors", (s) => s.returningVisitors],
  ["Open PDF clicks", (s) => s.openClicks],
  ["Download requests", (s) => s.downloadRequests],
  ["Visitors who opened or requested a PDF", (s) => s.pdfVisitors],
  ["Excluded: uncertain sessions", (s) => s.excluded.uncertain],
  ["Excluded: automated sessions", (s) => s.excluded.automation],
  ["Excluded: internal and test sessions", (s) => s.excluded.internal],
];

function Table({ head, rows }: { head: string[]; rows: Array<Array<string | number>> }) {
  if (!rows.length) return <p className="mt-2 text-sm text-muted-foreground">Nothing recorded.</p>;
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={i ? "px-2 py-1 text-right" : "sticky left-0 z-10 bg-background py-1 pr-2"}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row, r) => (
            <tr key={`${row[0]}-${r}`}>
              {row.map((cell, i) => (
                <td
                  key={i}
                  className={i ? "px-2 py-1 text-right tabular-nums" : "sticky left-0 z-10 max-w-[45vw] break-words bg-background py-1 pr-2 sm:max-w-none"}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Heading({ children, note }: { children: string; note?: string }) {
  return (
    <div>
      <h4 className="font-serif text-base font-semibold text-primary">{children}</h4>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

/** On demand: it reads 29 days of events, so it never loads by itself. */
export default function EngagementReportPanel({ accessToken }: { accessToken: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadShared = useEngagementReportLoader(accessToken);

  async function load(refresh = false) {
    setLoading(true);
    setError(null);
    try {
      setData(await loadShared(refresh));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the report.");
    } finally {
      setLoading(false);
    }
  }

  // Loads by itself; the button only refreshes.
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const week = data?.comparisons.find((c) => c.id === "week")?.currentSummary;

  return (
    <section className="space-y-8 border-t border-border pt-6">
      <div>
        <h3 className="font-serif text-lg font-semibold text-primary">
          Comparisons, channels and tracking health
        </h3>
        <p className="text-xs text-muted-foreground">
          New York time. Internal, test and automated visits are excluded from reader figures.
        </p>
        <Button
          className="mt-2"
          size="sm"
          variant="outline"
          onClick={() => void load(true)}
          disabled={loading}
        >
          {loading ? "Loading…" : "Refresh report"}
        </Button>
        {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
      </div>

      {data && week && (
        <>
          <div>
            <Heading note={`${data.health.dayKey}. Volume is not judged on Shabbos or Yom Tov.`}>
              {data.health.status === "ok"
                ? "Tracking health: no problems found"
                : "Tracking health: needs a look"}
            </Heading>
            <ul className="mt-2 divide-y divide-border text-sm">
              {data.health.checks.map((check) => (
                <li key={check.name} className="py-2">
                  <span className="font-medium">{check.name}: </span>
                  <span
                    className={
                      check.status === "attention"
                        ? "font-semibold text-destructive"
                        : "text-muted-foreground"
                    }
                  >
                    {check.status === "ok"
                      ? "OK"
                      : check.status === "skipped"
                        ? "Skipped"
                        : "Check"}
                  </span>
                  <p className="text-xs text-muted-foreground">{check.detail}</p>
                </li>
              ))}
            </ul>
          </div>

          {data.comparisons.map((comparison) => (
            <div key={comparison.id}>
              <Heading>{comparison.label}</Heading>
              <Table
                head={["Measure", "Now", "Before", "Change"]}
                rows={METRICS.map(([label, pick]) => [
                  label,
                  pick(comparison.currentSummary),
                  pick(comparison.previousSummary),
                  percentChange(pick(comparison.currentSummary), pick(comparison.previousSummary)) ?? "—",
                ])}
              />
            </div>
          ))}

          <div>
            <Heading note="Last 7 completed days. A visit counts under the link it arrived through.">
              Advertising channels
            </Heading>
            {data.channels.length === 0 && (
              <p className="mt-2 text-sm text-muted-foreground">Nothing recorded.</p>
            )}
            <ul className="mt-2 divide-y divide-border">
              {data.channels.map((c) => (
                <li key={c.channel} className="py-2 text-sm">
                  <span className="font-medium">{c.channel}</span>
                  <dl className="mt-1 grid grid-cols-2 gap-x-4 text-xs sm:grid-cols-4">
                    {[
                      ["Visitors", c.visitors],
                      ["New", c.newVisitors],
                      ["Returning", c.returningVisitors],
                      ["Qualified visits", c.sessions],
                      ["…high-confidence", c.highConfidenceSessions],
                      ["PDF readers", c.pdfVisitors],
                      ["Open PDF clicks", c.openClicks],
                      ["Download requests", c.downloadRequests],
                    ].map(([label, value]) => (
                      <div key={label} className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="tabular-nums">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  {c.details.length > 0 && (
                    <p className="mt-1 break-words text-xs text-muted-foreground">
                      Links: {c.details.map((d) => `${d.label} (${d.sessions})`).join(", ")}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <div>
            <Heading note="A redirect means the server pointed the browser to the file. It does not show the file arrived or was saved.">
              PDF requests matched to server responses
            </Heading>
            <Table
              head={[
                "Request",
                "Made",
                "Redirected",
                "Failed",
                "No response on record",
                "No tracking id",
              ]}
              rows={(
                [
                  ["Open PDF", data.pdf.openPdf],
                  ["Download", data.pdf.downloads],
                ] as const
              ).map(([label, t]) => [
                label,
                t.requested,
                t.redirected,
                t.failed,
                t.noResult,
                t.withoutActionId,
              ])}
            />
            <p className="mt-2 text-xs text-muted-foreground">
              Server responses with no matching click: {data.pdf.serverResultsWithoutClick}. Server
              responses without a tracking id: {data.pdf.serverResultsWithoutActionId}. Automatic
              desktop viewer loads: {data.pdf.automaticViewerLoads}.
            </p>
          </div>

          <div>
            <Heading note="Last 7 completed days. “Readers” are distinct browsers; “Actions” are totals.">
              My Favorites and My Shabbos Table
            </Heading>
            <Table
              head={["Activity", "Readers", "Actions"]}
              rows={[
                ["Saved a series", week.adoption.favorites.addUsers, week.adoption.favorites.adds],
                [
                  "Removed a series",
                  week.adoption.favorites.removeUsers,
                  week.adoption.favorites.removes,
                ],
                [
                  "Opened My Favorites",
                  week.adoption.favorites.viewUsers,
                  week.adoption.favorites.viewOpens,
                ],
                [
                  "Opened or downloaded from a favorite",
                  week.adoption.favorites.engagedUsers,
                  week.adoption.favorites.engagements,
                ],
                [
                  "Added to Shabbos Table",
                  week.adoption.table.addUsers,
                  week.adoption.table.additions,
                ],
                [
                  "Opened Shabbos Table",
                  week.adoption.table.openUsers,
                  week.adoption.table.listOpens,
                ],
                [
                  "Prepared a print PDF",
                  week.adoption.table.prepareUsers,
                  week.adoption.table.attempts,
                ],
                ["Print PDF ready", week.adoption.table.successUsers, week.adoption.table.ready],
              ]}
            />
            <p className="mt-2 text-xs text-muted-foreground">
              Print PDFs: {week.adoption.table.failed} failed, {week.adoption.table.unfinished}{" "}
              unfinished, {week.adoption.table.opened} opened, {week.adoption.table.saved} save taps
              (not proof of a saved file), {week.adoption.table.pagesGenerated} pages generated
              {week.adoption.table.successRate === null
                ? ""
                : `, ${Math.round(week.adoption.table.successRate * 100)}% of finished attempts succeeded`}
              . Repeat taps counted once: {week.adoption.table.repeatPdfEvents}.
              {week.adoption.table.medianReadyMs === null
                ? ""
                : ` Typical preparation time: ${(week.adoption.table.medianReadyMs / 1000).toFixed(1)} seconds.`}
              {week.adoption.table.failureReasons.length
                ? ` Failure types: ${week.adoption.table.failureReasons.map((f) => `${f.reason} (${f.attempts})`).join(", ")}.`
                : ""}
              {` Table closed ${week.adoption.table.listCloses} times.`}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Came back within these days: My Favorites {week.adoption.favorites.repeatSessionUsers}{" "}
              readers in 2+ sessions ({week.adoption.favorites.repeatDayUsers} on 2+ dates); Shabbos
              Table {week.adoption.table.repeatSessionUsers} in 2+ sessions (
              {week.adoption.table.repeatDayUsers} on 2+ dates).
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Publications per print PDF:{" "}
              {week.adoption.table.collectionSizes.length
                ? week.adoption.table.collectionSizes
                    .map((s) => `${s.size} (${s.attempts}×)`)
                    .join(", ")
                : "none recorded"}
              .
            </p>
          </div>

          <div>
            <Heading note="Last 7 completed days.">Publication popularity</Heading>
            <Table
              head={["Publication", "Readers", "Open clicks", "Download requests"]}
              rows={week.publications.map((p) => [p.title, p.visitors, p.opens, p.downloads])}
            />
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <Heading>Countries</Heading>
              <Table
                head={["Country", "Visitors"]}
                rows={week.countries.map((c) => [c.label, c.visitors])}
              />
            </div>
            <div>
              <Heading>Devices</Heading>
              <Table
                head={["Device", "Visitors"]}
                rows={week.devices.map((c) => [c.label, c.visitors])}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Weekly retention is in Visitors &amp; Returning → Load retention report.
          </p>
        </>
      )}
    </section>
  );
}
