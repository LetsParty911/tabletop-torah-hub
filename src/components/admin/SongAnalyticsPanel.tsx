import { useEffect, useState } from "react";
import { adminSongAnalytics } from "@/integrations/supabase/song-analytics";
import type { SongTotals } from "@/lib/song-report";

type Report = Awaited<ReturnType<typeof adminSongAnalytics>>;
const COLUMNS: Array<[keyof SongTotals, string]> = [
  ["playClicks", "Play clicks"], ["playStarts", "Plays started"], ["repeatPlays", "Repeat plays"],
  ["qualifiedListeners", "Listeners (10s+)"], ["listeningSeconds", "Seconds listened"],
  ["reached25", "25%"], ["reached50", "50%"], ["reached75", "75%"], ["reached100", "100%"],
  ["downloadClicks", "Download clicks"], ["downloaders", "Downloaders"], ["errors", "Errors"],
];

function Table({ title, rows }: { title: string; rows: Array<{ label: string; totals: SongTotals | null }> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-right text-sm tabular-nums">
        <caption className="pb-1 text-left font-semibold text-primary">{title}</caption>
        <thead><tr><th />{COLUMNS.map(([key, label]) => <th key={key} className="px-2 font-medium">{label}</th>)}</tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={row.label} className="border-t border-border">
            <th className="whitespace-nowrap pr-2 text-left font-normal">{row.label}</th>
            {COLUMNS.map(([key]) => <td key={key} className="px-2">{row.totals ? row.totals[key] : "Not tracked"}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export default function SongAnalyticsPanel({ accessToken }: { accessToken: string }) {
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    adminSongAnalytics({ data: { accessToken } }).then(setData)
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load song analytics."));
  }, [accessToken]);
  const groups = (list: Report["daily"]) => list.map((row) => ({ label: row.label, totals: row }));
  return (
    <section className="space-y-4 rounded-lg border border-border p-4">
      <header>
        <h3 className="font-serif text-xl font-semibold text-primary">Parsha in Song</h3>
        <p className="text-sm text-muted-foreground">
          All song tracking to date (not the range above). Owner, test and cloud-network traffic is excluded.
          Download clicks are not proof that a file was saved; completed delivery is not measured.
        </p>
      </header>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!data && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {data && !data.trackingStarted && <p className="text-sm">No song activity recorded yet. Plays before tracking began are unknown, not zero.</p>}
      {data?.trackingStarted && (
        <>
          <p className="text-sm">Tracking since {new Date(data.trackingStarted).toLocaleString("en-US", { timeZone: "America/New_York" })} ET. Earlier plays are unknown.</p>
          <Table title="Total and Thursday comparison (same elapsed time, New York)" rows={[
            { label: "All tracked", totals: data.totals },
            { label: "Since this Thursday", totals: data.thisThursday },
            { label: "Since last Thursday", totals: data.lastThursday },
          ]} />
          <Table title="By day (New York)" rows={groups(data.daily)} />
          <Table title="By source / campaign" rows={groups(data.source)} />
          <Table title="By device" rows={groups(data.device)} />
          <Table title="By location" rows={groups(data.geography)} />
          <Table title="New or returning" rows={groups(data.visitorType)} />
        </>
      )}
    </section>
  );
}
