import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { adminSongAnalytics } from "@/integrations/supabase/song-analytics";
import type { SongRangeKey, SongReport } from "@/lib/song-report";

type Range = SongReport["ranges"]["today"];
type Group = Range["bySong"][number];

const RANGES: Array<{ key: SongRangeKey; label: string }> = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "week", label: "This Parsha week" },
  { key: "previousWeek", label: "Last Parsha week" },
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

const minutes = (seconds: number) => (seconds / 60).toFixed(1);

function Breakdown({ title, rows, tracked }: { title: string; rows: Group[]; tracked: boolean }) {
  if (!rows.length) return null;
  const heard = (value: number | string) => (tracked ? value : "–");
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-right text-sm tabular-nums">
        <caption className="pb-1 text-left font-semibold text-primary">{title}</caption>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th />
            <th className="px-2 font-medium">Page visitors</th>
            <th className="px-2 font-medium">Listeners</th>
            <th className="px-2 font-medium">30s+</th>
            <th className="px-2 font-medium">Whole song</th>
            <th className="px-2 font-medium">Downloaders</th>
            <th className="px-2 font-medium">Minutes heard</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-t border-border">
              <th className="pr-2 text-left font-normal">{row.label}</th>
              <td className="px-2">{row.pageVisitors}</td>
              <td className="px-2">{heard(row.listeners)}</td>
              <td className="px-2">{heard(row.engaged)}</td>
              <td className="px-2">{heard(row.completed)}</td>
              <td className="px-2">{heard(row.downloaders)}</td>
              <td className="px-2">{heard(minutes(row.listenedSeconds))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function SongAnalyticsPanel({ accessToken }: { accessToken: string }) {
  const [report, setReport] = useState<SongReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [rangeKey, setRangeKey] = useState<SongRangeKey>("today");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setReport(await adminSongAnalytics({ data: { accessToken } }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the song report.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);
  useEffect(() => {
    void load();
  }, [load]);

  const range = report?.ranges[rangeKey];
  const tracked = Boolean(range?.listeningTracked);
  const totals = range?.totals;
  const funnel: Array<[string, number | undefined, boolean]> = totals
    ? [
        ["Saw the song", totals.sawSong, tracked],
        ["Visited the song page", totals.pageVisitors, true],
        ["Listened", totals.listeners, tracked],
        ["Listened 30 seconds or more", totals.engaged, tracked],
        ["Heard the whole song", totals.completed, tracked],
        ["Tapped download", totals.downloaders, tracked],
      ]
    : [];
  const actions: Array<[string, string | number]> = totals
    ? [
        ["Play taps", totals.playClicks],
        ["Plays started", totals.playStarts],
        ["Repeat plays", totals.repeatPlays],
        ["Minutes heard", minutes(totals.listenedSeconds)],
        ["Plays reaching 25%", totals.reached25],
        ["Plays reaching 50%", totals.reached50],
        ["Plays reaching 75%", totals.reached75],
        ["Plays reaching 100%", totals.reached100],
        ["Pauses", totals.pauses],
        ["Resumes", totals.resumes],
        ["Lyrics opened (visitors)", totals.lyricsReaders],
        ["Song banner or bar selected", totals.selections],
        ["Times the song was seen", totals.impressions],
        ["Download taps", totals.downloadClicks],
        ["Download requests answered", totals.downloadsServed],
        ["Repeat downloads", totals.repeatDownloads],
        ["Download file errors", totals.downloadErrors],
        ["Playback errors", totals.playErrors],
      ]
    : [];

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-2xl font-bold text-primary">Parsha in Song</h2>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? "animate-spin" : ""} />
            {loading ? "Loading…" : "Refresh"}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          This report has its own time buttons. Your own devices, test copies and likely automated
          visits are left out.
        </p>
      </header>

      <div className="flex flex-wrap gap-1">
        {RANGES.map((item) => (
          <Button
            key={item.key}
            size="sm"
            variant={rangeKey === item.key ? "default" : "ghost"}
            aria-pressed={rangeKey === item.key}
            onClick={() => setRangeKey(item.key)}
          >
            {item.label}
          </Button>
        ))}
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!report && !error && <p className="text-sm text-muted-foreground">Loading…</p>}

      {report && range && (
        <>
          <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
            {report.trackingSince
              ? "Listening and downloads have been recorded since " +
                easternTime(report.trackingSince) +
                ". Anything earlier is unknown, not zero."
              : "No listening or download activity has been recorded yet. Earlier activity is unknown, not zero."}
            {range.start && (
              <span className="block">
                Showing {easternTime(range.start)} to {easternTime(range.end)}.
              </span>
            )}
          </p>

          <section>
            <h3 className="font-serif text-lg font-semibold text-primary">
              Funnel (unique visitors)
            </h3>
            <dl className="mt-2 divide-y divide-border">
              {funnel.map(([label, value, known]) => (
                <div key={label} className="flex items-baseline justify-between gap-3 py-2">
                  <dt className="text-sm">{label}</dt>
                  <dd className="font-serif text-xl font-semibold tabular-nums">
                    {known ? value : "Not tracked"}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-1 text-xs text-muted-foreground">
              Steps can overlap unevenly: someone can play from the bar on another page, or download
              without playing. Set aside in this period: {range.setAside.unverified} unverified or
              automated, {range.setAside.internal} internal or test visitors.
            </p>
          </section>

          {tracked && (
            <section>
              <h3 className="font-serif text-lg font-semibold text-primary">Activity</h3>
              <dl className="mt-2 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                {actions.map(([label, value]) => (
                  <div key={label}>
                    <dd className="font-semibold tabular-nums">{value}</dd>
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                  </div>
                ))}
              </dl>
            </section>
          )}

          <Breakdown title="By song" rows={range.bySong} tracked={tracked} />
          <Breakdown title="By location (approximate)" rows={range.byLocation} tracked={tracked} />
          <Breakdown title="By device" rows={range.byDevice} tracked={tracked} />
          <Breakdown title="New or returning" rows={range.byVisitorType} tracked={tracked} />
          <Breakdown title="By source" rows={range.bySource} tracked={tracked} />

          {report.recent.length > 0 && (
            <section>
              <h3 className="font-serif text-lg font-semibold text-primary">
                Latest activity (all dates)
              </h3>
              <ul className="mt-2 divide-y divide-border text-sm">
                {report.recent.map((item, index) => (
                  <li key={item.at + index} className="py-2">
                    <span className="font-semibold">{item.action}</span> · {item.song}
                    <span className="block text-xs text-muted-foreground">
                      {easternTime(item.at)} · {item.device} · {item.location}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p className="text-xs text-muted-foreground">
            A download tap is a request. The site cannot see whether the file finished saving.
          </p>
        </>
      )}
    </div>
  );
}
