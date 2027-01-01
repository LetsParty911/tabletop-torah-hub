import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { adminInstallCalendarAnalytics } from "@/integrations/supabase/install-calendar-analytics";
import type { InstallCalendarReport, RangeKey } from "@/lib/install-calendar-report";

type Range = InstallCalendarReport["ranges"]["today"];
type Group = Range["byDevice"][number];

const RANGES: Array<{ key: RangeKey; label: string }> = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "week", label: "This week" },
  { key: "previousWeek", label: "Last week" },
  { key: "all", label: "All time" },
];

const easternTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + " ET";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const percent = (value: number | null) => (value === null ? "–" : `${Math.round(value * 100)}%`);

function Funnel({
  title,
  steps,
  note,
}: {
  title: string;
  steps: Array<[string, number | string, string?]>;
  note: string;
}) {
  return (
    <section className="rounded-lg border border-border p-4">
      <h3 className="font-serif text-lg font-semibold text-primary">{title}</h3>
      <dl className="mt-2 divide-y divide-border">
        {steps.map(([label, value, hint]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-sm">
              {label}
              {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
            </dt>
            <dd className="font-serif text-xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
    </section>
  );
}

function Breakdown({ title, rows }: { title: string; rows: Group[] }) {
  if (!rows.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-right text-sm tabular-nums">
        <caption className="pb-1 text-left font-semibold text-primary">{title}</caption>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th />
            <th className="px-2 font-medium">Saw Install</th>
            <th className="px-2 font-medium">Tapped Install</th>
            <th className="px-2 font-medium">Saw Calendar</th>
            <th className="px-2 font-medium">Chose a calendar</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-t border-border">
              <th className="pr-2 text-left font-normal">{row.label}</th>
              <td className="px-2">{row.installSeen}</td>
              <td className="px-2">{row.installTapped}</td>
              <td className="px-2">{row.calendarSeen}</td>
              <td className="px-2">{row.calendarChose}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Presentational part, also used for previews with sample data. */
export function InstallCalendarView({
  report,
  rangeKey,
  onRange,
}: {
  report: InstallCalendarReport;
  rangeKey: RangeKey;
  onRange: (key: RangeKey) => void;
}) {
  const range = report.ranges[rangeKey];
  const i = range.totals.install;
  const c = range.totals.calendar;
  const since = report.trackingSince;
  const startLine = (label: string, iso: string | null) =>
    `${label}: ${iso ? `since ${easternTime(iso)}` : "starts when this update goes live"}`;
  return (
    <>
      <div className="flex flex-wrap gap-1">
        {RANGES.map((item) => (
          <Button
            key={item.key}
            size="sm"
            variant={rangeKey === item.key ? "default" : "ghost"}
            aria-pressed={rangeKey === item.key}
            onClick={() => onRange(item.key)}
          >
            {item.label}
          </Button>
        ))}
      </div>
      <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
        <p className="font-semibold text-primary">
          Tracking start dates (nothing earlier is filled in)
        </p>
        <ul className="mt-1 list-disc pl-5">
          <li>{startLine("Google Calendar taps", since.googleTaps)}</li>
          <li>{startLine("Install App taps and steps", since.installTaps)}</li>
          <li>
            {since.calendarChoices || !since.calendarButtonSeen
              ? startLine("Apple/Outlook calendar file taps", since.calendarChoices)
              : `Apple/Outlook calendar file taps: none yet (calendar button measured since ${easternTime(since.calendarButtonSeen)})`}
          </li>
          <li>{startLine("Times the buttons were seen", since.impressions)}</li>
          <li>{startLine("Times the calendar button was seen", since.calendarButtonSeen)}</li>
          <li>
            {startLine("Visits from the link inside the calendar event", since.calendarReturns)}
          </li>
        </ul>
        <p className="mt-1">
          Install App taps before this update and calendar file taps before it were never recorded:
          unknown, not zero. Showing {easternTime(range.start)} to {easternTime(range.end)}. Weeks
          run Sunday to Shabbos.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Funnel
          title="Install App"
          steps={[
            [
              "Saw the button",
              i.seenVisitors,
              `header ${i.seenHeader} · homepage ${i.seenHomepage} (visitors)`,
            ],
            [
              "Tapped Install App",
              i.tapVisitors,
              `${plural(i.taps, "tap")} · ${percent(i.tapRate)} of visitors who saw it`,
            ],
            [
              "Saw the how-to steps",
              i.instructionsVisitors,
              "iPhone, and browsers with no install window",
            ],
            ["Install window shown", i.promptShown],
            ["Accepted in the window", i.promptAccepted, "accepted is not proof of installed"],
            ["Closed the window", i.promptDismissed],
            [
              "Browser reported installed",
              i.browserInstalled,
              "Android/desktop Chrome and Edge only; iPhone never reports it",
            ],
            [
              "Opened from the home screen",
              i.launchVisitors,
              `${plural(i.launchVisits, "visit")} started from the installed app`,
            ],
          ]}
          note="Counted visitors (unique browsers) unless a line says taps or visits."
        />
        <Funnel
          title="Thursday calendar reminder"
          steps={[
            [
              "Saw the button",
              c.seenVisitors,
              `homepage ${c.seenHomepage} · after a PDF ${c.seenPdfReturn} (visitors)`,
            ],
            ["Opened the calendar choices", c.openVisitors, "homepage button"],
            ["Chose Google Calendar", c.googleVisitors, plural(c.googleTaps, "tap")],
            [
              "Chose Apple, Outlook and others",
              c.icsVisitors,
              `${plural(c.icsTaps, "file tap")} · homepage ${c.icsHomepage} · after a PDF ${c.icsPdfReturn}`,
            ],
            [
              "Chose any calendar",
              c.choiceVisitors,
              `${percent(c.choiceRate)} of visitors who saw it`,
            ],
            [
              "Came back from the calendar link",
              c.returnVisitors,
              `${plural(c.returnVisits, "visit")}; events saved before this update have no tag`,
            ],
          ]}
          note="A choice opens Google Calendar or a calendar file. The site cannot see whether the event was saved."
        />
      </div>

      <p className="text-xs text-muted-foreground">
        Set aside in this period: {range.setAside.internal} internal or test,{" "}
        {range.setAside.automated} automated, {range.setAside.unverified} unverified visitors. Raw
        records kept: {range.rawRecords}.
      </p>

      <Breakdown title="New or returning" rows={range.byVisitorType} />
      <Breakdown title="By device" rows={range.byDevice} />
      <Breakdown title="By system" rows={range.byOs} />
      <Breakdown title="By browser" rows={range.byBrowser} />
      <Breakdown title="By button placement" rows={range.byPlacement} />
    </>
  );
}

export default function InstallCalendarPanel({ accessToken }: { accessToken: string }) {
  const [report, setReport] = useState<InstallCalendarReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [rangeKey, setRangeKey] = useState<RangeKey>("week");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setReport(await adminInstallCalendarAnalytics({ data: { accessToken } }));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load the install and calendar report.",
      );
    } finally {
      setLoading(false);
    }
  }, [accessToken]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-2xl font-bold text-primary">
            Install App and calendar reminder
          </h2>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? "animate-spin" : ""} />
            {loading ? "Loading…" : "Refresh"}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          Eastern Time, with its own time buttons. Only likely-human visits count; your own devices,
          test copies, audit checks and automated visits are left out.
        </p>
      </header>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!report && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {report && <InstallCalendarView report={report} rangeKey={rangeKey} onRange={setRangeKey} />}
    </div>
  );
}
