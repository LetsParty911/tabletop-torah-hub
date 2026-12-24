import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { adminVideoEngagement } from "@/lib/video-engagement.functions";
import { videoDateRange, type VideoBreakdownRow, type VideoEngagementReport, type VideoEngagementSummary, type VideoTrafficFilter } from "@/lib/video-engagement";
import { INTRO_VIDEO_TRAFFIC_CLASSES, INTRO_VIDEO_TRAFFIC_LABELS } from "@/lib/intro-video";

const dayString = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return dayString(d); };
const num = (n: number) => n.toLocaleString();
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const duration = (s: number | null) => { if (s === null) return "—"; const seconds = Math.round(s); return seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`; };

type Result = {
  report: VideoEngagementReport; truncated: boolean; earlierRecords: number;
  earlierError: string | null; evidenceError: string | null; classificationStored: boolean;
};

const FILTERS: Array<[VideoTrafficFilter, string]> = [
  ...INTRO_VIDEO_TRAFFIC_CLASSES.map((c): [VideoTrafficFilter, string] => [c, INTRO_VIDEO_TRAFFIC_LABELS[c]]),
  ["all", "All records"],
];
const ERROR_LABELS: Record<string, string> = {
  aborted: "Loading was cancelled", network: "Connection problem", decode: "Video could not be decoded",
  src_not_supported: "Video format not supported or file unavailable", unknown: "Unspecified",
};

function BreakdownTable({ heading, rows }: { heading: string; rows: Array<{ label: string } & VideoBreakdownRow> }) {
  if (!rows.length) return null;
  return (
    <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead><tr className="border-b text-left text-muted-foreground">
        <th className="py-1 px-2">{heading}</th><th className="px-2">Saw button</th><th className="px-2">Opened</th><th className="px-2">Started</th>
        <th className="px-2">Watched 100%</th><th className="px-2">Completion rate</th><th className="px-2">Average time watched</th><th className="px-2">Errors</th>
      </tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.label} className="border-b">
          <td className="py-1 px-2 capitalize">{r.label}</td><td className="px-2 tabular-nums">{num(r.impressions)}</td><td className="px-2 tabular-nums">{num(r.clicks)}</td>
          <td className="px-2 tabular-nums">{num(r.starts)}</td><td className="px-2 tabular-nums">{num(r.completes)}</td><td className="px-2 tabular-nums">{pct(r.completionRate)}</td>
          <td className="px-2 tabular-nums">{duration(r.averageSeconds)}</td><td className="px-2 tabular-nums">{num(r.errors)}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

export default function VideoEngagementSection({ accessToken }: { accessToken: string | null }) {
  const load = useServerFn(adminVideoEngagement);
  const [from, setFrom] = useState(() => daysAgo(29));
  const [to, setTo] = useState(() => daysAgo(0));
  const [traffic, setTraffic] = useState<VideoTrafficFilter>("public");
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

  const report = result?.report;
  const s: VideoEngagementSummary | undefined = report?.summaries[traffic];
  const steps: Array<[string, keyof VideoEngagementSummary["sessions"]]> = [
    ["Saw the Watch button", "impression"], ["Opened the player", "click"], ["Video actually started playing", "start"],
    ["Watched 25%", "progress_25"], ["Watched 50%", "progress_50"], ["Watched 75%", "progress_75"], ["Watched 100%", "complete"],
    ["Reached the end by skipping ahead", "ended_skipped"], ["Playback error", "error"],
  ];
  const noRate = new Set(["impression", "click", "start", "error"]);

  return (
    <section className="rounded-lg border bg-card p-6 space-y-5" data-testid="video-engagement">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-serif text-2xl font-bold text-primary">Introductory Video Analytics</h2>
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

      {report && s && (
        <>
          <div className="space-y-2">
            <div className="text-sm font-semibold">Traffic shown</div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Traffic shown">
              {FILTERS.map(([value, label]) => (
                <button key={value} type="button" aria-pressed={traffic === value} onClick={() => setTraffic(value)}
                  className={`rounded border px-3 py-2 text-sm ${traffic === value ? "border-primary bg-primary text-primary-foreground" : ""}`}>{label}</button>
              ))}
            </div>
            <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="video-traffic-classes">
              <thead><tr className="border-b text-left text-muted-foreground"><th className="py-1 px-2">Traffic type</th><th className="px-2">Sessions</th><th className="px-2">Sessions that played</th><th className="px-2">Records</th></tr></thead>
              <tbody>{report.classes.map((c) => (
                <tr key={c.trafficClass} className="border-b"><td className="py-1 px-2">{INTRO_VIDEO_TRAFFIC_LABELS[c.trafficClass]}</td><td className="px-2 tabular-nums">{num(c.sessions)}</td><td className="px-2 tabular-nums">{num(c.sessionsStarted)}</td><td className="px-2 tabular-nums">{num(c.records)}</td></tr>
              ))}</tbody>
            </table></div>
            {!result.classificationStored && <p className="text-sm text-muted-foreground">The traffic type is not stored yet (the database update awaits approval), so stored records appear as Unknown / Legacy unless their visit record shows an owner device or a builder test network.</p>}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([
              ["Unique browsers that played", num(s.browsers.start)],
              ["Sessions that played", num(s.sessions.start)],
              ["Playback attempts", num(s.attempts)],
              ["Repeat plays", num(s.repeatPlays)],
              ["Completion rate (watched 100%)", pct(s.completionRate)],
              ["Average time watched", duration(s.watch.averageSeconds)],
              ["Opened but never played", num(Math.max(0, s.sessions.click - s.sessions.start))],
              ["Sessions with a playback error", num(s.sessions.error)],
            ] as const).map(([label, value]) => (
              <div key={label} className="rounded-md border p-3"><div className="text-xs text-muted-foreground">{label}</div><div className="text-xl font-semibold tabular-nums">{value}</div></div>
            ))}
          </div>

          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="border-b text-left text-muted-foreground"><th className="py-1 px-2">Step</th><th className="px-2">Sessions</th><th className="px-2">Browsers</th><th className="px-2">Of sessions that played</th></tr></thead>
            <tbody>{steps.map(([label, key]) => (
              <tr key={key} className="border-b">
                <td className="py-1 px-2">{label}</td><td className="px-2 tabular-nums">{num(s.sessions[key])}</td><td className="px-2 tabular-nums">{num(s.browsers[key])}</td>
                <td className="px-2 tabular-nums">{noRate.has(key) || !s.sessions.start ? "—" : pct(Math.min(1, s.sessions[key] / s.sessions.start))}</td>
              </tr>
            ))}</tbody>
          </table></div>

          <div className="grid gap-3 sm:grid-cols-3 text-sm">
            <div className="rounded-md border p-3"><strong>Opened after seeing the button</strong><div>{pct(s.clickRate)}{s.clickRate === null && " (button views were not recorded for part of this range)"}</div></div>
            <div className="rounded-md border p-3"><strong>Played after opening</strong><div>{pct(s.startRate)}</div></div>
            <div className="rounded-md border p-3"><strong>Time actually watched</strong><div>{duration(s.watch.totalSeconds)} in total across {num(s.watch.sessionsMeasured)} {s.watch.sessionsMeasured === 1 ? "session" : "sessions"}</div></div>
          </div>

          <div className="space-y-1"><h3 className="text-sm font-semibold">By placement</h3>
            <BreakdownTable heading="Where" rows={s.byPlacement.map(({ placement, ...r }) => ({ label: placement === "about" ? "About page" : placement, ...r }))} /></div>
          <div className="space-y-1"><h3 className="text-sm font-semibold">By device</h3>
            <BreakdownTable heading="Device" rows={s.byDevice.map(({ device, ...r }) => ({ label: device, ...r }))} /></div>

          {s.errorsByCode.length > 0 && <p className="text-sm">Playback errors (sessions): {s.errorsByCode.map((e) => `${ERROR_LABELS[e.code] ?? e.code} ${num(e.sessions)}`).join(" · ")}</p>}

          {s.recordsRead === 0 && <p className="text-sm text-muted-foreground">No video activity recorded for this traffic type in this range.</p>}

          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            <li>"Browsers" and "sessions" are not people: one person using two devices, a private window or cleared browser data counts more than once, and a shared device counts once.</li>
            <li>Opening the player is not playback: "started playing" is counted only when the browser reports the video really playing. A playback attempt is one opened player or one replay; repeat plays are attempts beyond a browser's first.</li>
            <li>Time watched counts only seconds that actually played; paused, buffering and skipped time are left out. "Watched 100%" needs nearly every second of the video to have played; reaching the end by skipping ahead is listed separately.</li>
            <li>Public readers are counted only on positive evidence: the published site, no owner-device marker and a known ordinary network. Anything uncertain, and every record made before traffic types were stored, is Unknown / Legacy and is never added to the public figures.</li>
            <li>The records live in the dedicated video table in Lovable Cloud. The few made earlier in general analytics are read alongside it, and each record is counted once.</li>
            <li>{num(report.recordsRead)} records read, {num(report.duplicateRecordsIgnored)} repeats ignored{result.earlierRecords > 0 ? `, including ${num(result.earlierRecords)} earlier records made before video activity was separated` : ""}.</li>
            {result.truncated && <li className="text-destructive">This range holds more records than one report reads; choose a shorter range for exact figures.</li>}
            {result.earlierError && <li className="text-destructive">Earlier video records could not be read ({result.earlierError}); figures cover the separated records only.</li>}
            {result.evidenceError && <li className="text-destructive">Visit records could not be checked for owner or test evidence ({result.evidenceError}); unlabelled records stay Unknown / Legacy.</li>}
          </ul>
        </>
      )}
    </section>
  );
}
