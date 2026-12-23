import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { adminVideoEngagement } from "@/lib/video-engagement.functions";
import { videoDateRange, type VideoEngagementSummary } from "@/lib/video-engagement";

const dayString = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return dayString(d); };
const num = (n: number) => n.toLocaleString();
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const duration = (s: number | null) => (s === null ? "—" : s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${Math.round(s)}s`);

type Result = { summary: VideoEngagementSummary; truncated: boolean; earlierRecords: number; earlierError: string | null };

export default function VideoEngagementSection({ accessToken }: { accessToken: string | null }) {
  const load = useServerFn(adminVideoEngagement);
  const [from, setFrom] = useState(() => daysAgo(29));
  const [to, setTo] = useState(() => daysAgo(0));
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!accessToken) return;
    const range = videoDateRange(from, to);
    if (!range) { setError("Choose a start date on or before the end date, at most one year apart."); setResult(null); return; }
    let ignore = false;
    setLoading(true); setError(null);
    load({ data: { accessToken, ...range } })
      .then((r) => { if (!ignore) setResult(r as Result); })
      .catch((e) => { if (!ignore) { setResult(null); setError(e instanceof Error ? e.message : "Unable to load"); } })
      .finally(() => { if (!ignore) setLoading(false); });
    return () => { ignore = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, from, to, revision]);

  const s = result?.summary;
  const steps: Array<[string, keyof VideoEngagementSummary["sessions"]]> = [
    ["Saw the Watch button", "impression"], ["Opened the player", "click"], ["Started playing", "start"],
    ["Watched 25%", "progress_25"], ["Watched 50%", "progress_50"], ["Watched 75%", "progress_75"], ["Finished", "complete"],
  ];

  return (
    <section className="rounded-lg border bg-card p-6 space-y-5" data-testid="video-engagement">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-serif text-2xl font-bold text-primary">Video Engagement</h2>
          <p className="text-sm text-muted-foreground">
            The 90-second introduction, kept separate from visitor, referral and campaign reports. No referral source or campaign is stored with it.
          </p>
        </div>
        <button type="button" className="rounded border px-3 py-2 text-sm" onClick={() => setRevision((x) => x + 1)} disabled={loading}>
          {loading ? "Loading…" : "Refresh"}
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">From <input type="date" className="ml-2 rounded border bg-background p-2" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-sm">To <input type="date" className="ml-2 rounded border bg-background p-2" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
        {([["7 days", 6], ["30 days", 29], ["90 days", 89]] as const).map(([label, back]) => (
          <button key={label} type="button" className="rounded border px-3 py-2 text-sm" onClick={() => { setFrom(daysAgo(back)); setTo(daysAgo(0)); }}>Last {label}</button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Dates use this device's time zone and include both days.</p>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {s && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([
              ["Browsers that started the video", num(s.browsers.start)],
              ["Sessions that started the video", num(s.sessions.start)],
              ["Completion rate", pct(s.completionRate)],
              ["Average time watched", duration(s.watch.averageSeconds)],
            ] as const).map(([label, value]) => (
              <div key={label} className="rounded-md border p-3"><div className="text-xs text-muted-foreground">{label}</div><div className="text-xl font-semibold tabular-nums">{value}</div></div>
            ))}
          </div>

          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="border-b text-left text-muted-foreground"><th className="py-1 px-2">Step</th><th className="px-2">Sessions</th><th className="px-2">Browsers</th><th className="px-2">Of sessions that started</th></tr></thead>
            <tbody>{steps.map(([label, key]) => (
              <tr key={key} className="border-b">
                <td className="py-1 px-2">{label}</td><td className="px-2 tabular-nums">{num(s.sessions[key])}</td><td className="px-2 tabular-nums">{num(s.browsers[key])}</td>
                <td className="px-2 tabular-nums">{key === "impression" || key === "click" || key === "start" || !s.sessions.start ? "—" : pct(Math.min(1, s.sessions[key] / s.sessions.start))}</td>
              </tr>
            ))}</tbody>
          </table></div>

          <div className="grid gap-3 sm:grid-cols-2 text-sm">
            <div className="rounded-md border p-3"><strong>Opened after seeing the button</strong><div>{pct(s.clickRate)}{s.clickRate === null && " (button views were not recorded for part of this range)"}</div></div>
            <div className="rounded-md border p-3"><strong>Time actually watched</strong><div>{duration(s.watch.totalSeconds)} in total across {num(s.watch.sessionsMeasured)} {s.watch.sessionsMeasured === 1 ? "session" : "sessions"}</div></div>
          </div>

          {s.byPlacement.length > 0 && <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="border-b text-left text-muted-foreground"><th className="py-1 px-2">Where</th><th className="px-2">Saw button</th><th className="px-2">Opened</th><th className="px-2">Started</th><th className="px-2">Finished</th></tr></thead>
            <tbody>{s.byPlacement.map((p) => (
              <tr key={p.placement} className="border-b"><td className="py-1 px-2 capitalize">{p.placement}</td><td className="px-2 tabular-nums">{num(p.impressions)}</td><td className="px-2 tabular-nums">{num(p.clicks)}</td><td className="px-2 tabular-nums">{num(p.starts)}</td><td className="px-2 tabular-nums">{num(p.completes)}</td></tr>
            ))}</tbody>
          </table></div>}

          {s.byDevice.some((d) => d.starts > 0) && <p className="text-sm">By device (sessions started / finished): {s.byDevice.filter((d) => d.starts > 0).map((d) => `${d.device} ${num(d.starts)} / ${num(d.completes)}`).join(" · ")}</p>}

          {s.recordsRead === 0 && <p className="text-sm text-muted-foreground">No video activity recorded in this range.</p>}

          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            <li>"Browsers" and "sessions" are not people: one person using two devices, a private window or cleared browser data counts more than once, and a shared device counts once.</li>
            <li>Each step is counted once per session. Time watched counts only seconds that actually played; paused time and skipped parts are left out.</li>
            <li>Button views and time watched are recorded only from the release that added this report onward.</li>
            <li>{num(s.recordsRead)} records read, {num(s.duplicateRecordsIgnored)} repeats ignored{result.earlierRecords > 0 ? `, including ${num(result.earlierRecords)} earlier records made before video activity was separated` : ""}.</li>
            {result.truncated && <li className="text-destructive">This range holds more records than one report reads; choose a shorter range for exact figures.</li>}
            {result.earlierError && <li className="text-destructive">Earlier video records could not be read ({result.earlierError}); figures cover the separated records only.</li>}
          </ul>
        </>
      )}
    </section>
  );
}
