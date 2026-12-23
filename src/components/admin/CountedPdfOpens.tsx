import PublicationPdfActivity from "./PublicationPdfActivity";
import type { adminAnalyticsReport } from "@/integrations/supabase/admin-analytics-canonical";
import { csvCell } from "@/lib/open-pdf-clicks";
import { formatCountRate } from "@/lib/admin-analytics-display";

type ReportData = Awaited<ReturnType<typeof adminAnalyticsReport>>;

/** One-line audit: how raw PDF-access actions became the counted headline. */
export function pdfAccessAuditLine(m: ReportData["report"]["metrics"]): string {
  return `${m.pdfAccessRaw} raw actions → ${m.pdfAccessExcludedNonHuman} excluded (uncertain, internal/test or automation) · ${m.pdfAccessExcludedNoVisitorId} without a visitor ID → ${m.countedPdfOpens} counted.`;
}

export function countedPdfOpensCsv(data: ReportData): string {
  const header = ["publication_id", "title", "series", "parsha", "counted_pdf_attempted_opens", "unique_visitors", "top_source", "last_at_utc"];
  const lines = data.report.pdfAccess.byPublication.map((p) =>
    [p.publicationId, p.title, p.series, p.parsha, p.opens, p.uniqueVisitors, p.topSource, p.lastAt].map(csvCell).join(","),
  );
  return [header.join(","), ...lines].join("\n");
}

function downloadCsv(data: ReportData) {
  const blob = new Blob([countedPdfOpensCsv(data)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `counted-pdf-opens-${data.windowStart.slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Ranked publications by counted PDF attempted opens, plus filter audit and historical downloads. */
export default function CountedPdfOpens({ data, showRanking = true }: { data: ReportData; showRanking?: boolean }) {
  const m = data.report.metrics;
  const access = data.report.pdfAccess;
  const tools = m.readerTools;
  return (
    <section className="space-y-4">
      {tools && <div className="rounded-md border border-border p-3 space-y-3">
        <h3 className="font-serif text-lg font-semibold">My Favorites and My Shabbos Table</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Fig label="Favorite saves" value={tools.saves} note={`${tools.savers} visitor IDs · ${tools.removes} removals`} />
          <Fig label="Favorites filter opened" value={tools.views} />
          <Fig label="Table opens" value={m.myTableOpens} />
          <Fig label="Table additions" value={m.myTableAdds} />
          <Fig label="Preparation starts" value={tools.start} note={`${tools.failed} failed`} />
          <Fig label="Combined PDFs created" value={tools.ready} note={`${tools.creators} visitor IDs`} />
          <Fig label="Open print copy clicks" value={tools.open} />
          <Fig label="Save PDF clicks" value={tools.save} />
        </div>
        <p className="text-xs text-muted-foreground">Combined PDF tracking begins with this release. Earlier periods lack these events. Clicks cannot confirm a file save or a printed copy.</p>
      </div>}
      {showRanking && <PublicationPdfActivity {...data.report.publicationActivity} windowStart={data.windowStart} windowEnd={data.windowEnd} />}
      <div>
        <h3 className="font-serif text-lg font-semibold text-primary">Counted PDF attempted opens</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Deliberate Open PDF clicks plus historical download actions, from likely-human visitors only, with no per-visitor action limit across visits and PDFs. Attempted opens — not proof the file loaded or was read. PDF viewer loads (automatic) ({access.automaticPreviews}) are never counted.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Fig label="Counted PDF attempted opens" value={m.countedPdfOpens} />
        <Fig label="Visitors with attempted opens" value={m.countedPdfOpenVisitors} />
        <Fig label="Distinct PDFs requested" value={m.countedUniquePdfs} />
        <Fig label="PDF attempted-open rate" value={formatCountRate(m.countedPdfOpenSessions, m.sessions).split(" · ")[0]} note={`${m.countedPdfOpenSessions} of ${m.sessions} visits`} />
      </div>
      <div className="rounded-md border border-border bg-muted/20 p-3 space-y-3">
        <h4 className="text-sm font-semibold">PDF activity — separate measures</h4>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Fig label="Open PDF clicks" value={access.byKind.open_pdf_click} note="Deliberate clicks" />
          {access.routeAudit && <Fig label="Clicks matched to redirects" value={access.routeAudit.matched} note="Same tracked request" />}
          <Fig label="Explicit download requests" value={access.byKind.download} note="Download button actions" />
          <Fig label="Standalone download redirects" value={access.byKind.download_served} note="No matching recorded click; included once" />
          <Fig label="Open PDF redirects issued" value={m.pdfRedirectsIssued} note="Server validation, not a saved file" />
          <Fig label="Automatic viewer loads" value={access.automaticPreviews} note="Not deliberate clicks" />
          <Fig label="Open PDF route failures" value={m.pdfRouteFailures} note="Recorded 404/500 outcomes" />
        </div>
        <p className="text-xs text-muted-foreground">
          {access.routeAudit && <span className="mb-2 block">
            <strong>Open PDF reconciliation for this period</strong><br />
            {access.routeAudit.matched} clicks with a redirect · {access.routeAudit.clickOnly} clicks without a matching redirect · {access.routeAudit.redirectOnly} redirects without a matching click.
            {" "}Missing action or PDF ID: {access.routeAudit.unkeyedClicks} clicks and {access.routeAudit.unkeyedRedirects} redirects.
            {" "}Matches use distinct action and PDF ID pairs. Retries count once. Events can fall on opposite sides of a reporting period.
            {" "}Viewer loads and explicit downloads are separate. Unmatched redirects do not increase the headline count.
          </span>}
          Completed file saves, native PDF-viewer downloads and printing cannot be verified by website events.
          {" "}Shared action IDs pair client and server records; do not add redirects to requests.
        </p>
        {(access.possibleLegacyOverlapRedirects > 0 || access.legacyDownloadRequestsWithoutActionId > 0) && (
          <p className="text-xs text-muted-foreground">
            Historical measurement warning: {access.legacyDownloadRequestsWithoutActionId} explicit download requests lack an action ID; {access.possibleLegacyOverlapRedirects} nearby server redirects with possible overlap are excluded from the headline, not treated as proven matches.
          </p>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{pdfAccessAuditLine(m)}{m.pdfAccessMissingPublicationId > 0 ? ` ${m.pdfAccessMissingPublicationId} counted actions have no publication ID and are excluded from the ranking.` : ""}</p>
      {showRanking && (access.byPublication.length === 0 ? (
        <p className="text-sm text-muted-foreground">No counted PDF attempted opens in this period.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="text-muted-foreground"><tr><th className="py-1 pr-2">Publication</th><th className="pr-2">Series</th><th className="pr-2">Parsha</th><th className="pr-2">Attempted opens</th><th className="pr-2">Visitors</th><th className="pr-2">Share of attempts</th><th>Top source</th></tr></thead>
            <tbody className="divide-y divide-border">
              {access.byPublication.map((p) => (
                <tr key={p.publicationId}><td className="py-1 pr-2">{p.title}</td><td className="pr-2">{p.series ?? "—"}</td><td className="pr-2">{p.parsha ?? "—"}</td><td className="pr-2 font-semibold">{p.opens}</td><td className="pr-2">{p.uniqueVisitors}</td><td className="pr-2">{m.countedPdfOpens > 0 ? `${(100 * p.opens / m.countedPdfOpens).toFixed(1)}%` : "—"}</td><td>{p.topSource ?? "—"}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {access.bySource.length > 0 && (
        <p className="text-xs text-muted-foreground">By source: {access.bySource.slice(0, 6).map((s) => `${s.label} ${s.opens}`).join(" · ")}{access.byCampaign.length ? ` · Campaigns: ${access.byCampaign.slice(0, 4).map((c) => `${c.label} ${c.opens}`).join(" · ")}` : ""}</p>
      )}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {showRanking && access.byPublication.length > 0 && (
          <button type="button" className="underline" onClick={() => downloadCsv(data)}>Export CSV</button>
        )}
        <span className="text-muted-foreground">Historical audit (not a headline): {m.downloads} download actions, {m.downloadsServed} historical PDF redirects issued (not confirmed downloads).</span>
      </div>
    </section>
  );
}

function Fig({ label, value, note }: { label: string; value: number | string; note?: string }) {
  return (
    <div className="rounded-md border border-border bg-background/50 p-3">
      <span className="block text-[11px] font-semibold uppercase text-muted-foreground">{label}</span>
      <span className="mt-1 block font-serif text-2xl font-bold text-primary">{value}</span>
      {note && <span className="mt-1 block text-[11px] text-muted-foreground">{note}</span>}
    </div>
  );
}
