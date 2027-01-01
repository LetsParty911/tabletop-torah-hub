import type { AggregateEngagementReport } from "@/lib/aggregate-engagement";

function rate(n: number, total: number) {
  return total < 10 ? "Small sample" : (100*n/total).toFixed(1) + "%";
}
function Metric({ label, value, note }: { label: string; value: number | string; note?: string }) {
  return <div className="rounded-md border border-border p-3">
    <p className="text-xs text-muted-foreground">{label}</p>
    <p className="mt-1 font-serif text-xl font-bold text-primary tabular-nums">{value}</p>
    {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
  </div>;
}
const heading = "font-serif text-lg font-semibold text-primary";
const tableWrap = "overflow-x-auto rounded-md border border-border";
const th = "px-3 py-2 text-left font-semibold";
const num = "px-3 py-2 text-right tabular-nums";

export default function AggregateEngagementPanel({ report, rangeLabel }: { report: AggregateEngagementReport; rangeLabel: string }) {
  const f = report.funnel, s = report.scroll, a = report.openActions, d = report.downloadActions;
  const funnel = [
    ["Qualified sessions",report.qualifiedSessions],
    ["Homepage viewed",f.homepage],
    ["Then clicked a publication",f.clicked],
    ["Then the on-page viewer loaded or the server sent the file (a redirect, not a read)",f.accessed],
    ["Then requested download of that publication",f.requestedDownload],
  ] as const;
  return <section aria-label="Aggregate engagement" className="space-y-6 border-t border-border pt-6">
    <div>
      <h2 className="font-serif text-2xl font-bold text-primary">Engagement and PDF access</h2>
      <p className="mt-1 text-sm text-muted-foreground">{rangeLabel} · Existing canonical events, restricted to the dashboard's qualified sessions in the selected event window.</p>
      <p className="mt-1 text-xs text-muted-foreground">Counts are observed activity, not unique people, confirmed reading or completed transfers. Historical events outside the selected window are not reconstructed.</p>
    </div>
    {report.qualifiedSessions === 0 ? <p className="rounded-md border border-border p-4 text-sm text-muted-foreground">No qualified sessions in this period.</p> : <>
      <div>
        <h3 className={heading}>Ordered homepage funnel</h3>
        <div className="mt-3 space-y-3">
          {funnel.map(([label,value]) => <div key={label}>
            <div className="flex items-baseline justify-between gap-2 text-sm"><span>{label}</span><span className="shrink-0 tabular-nums font-semibold">{value} · {rate(value,report.qualifiedSessions)}</span></div>
            <div aria-hidden="true" className="mt-1 h-2 overflow-hidden rounded bg-muted"><div className="h-full rounded bg-primary" style={{width: (report.qualifiedSessions ? 100*value/report.qualifiedSessions : 0)+"%"}} /></div>
          </div>)}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">The steps after the homepage must occur in order and match the same publication. Viewer opens before or without homepage activity: {f.viewerBeforeOrWithoutHome} sessions. Missing observations do not prove abandonment.</p>
      </div>
      <div>
        <h3 className={heading}>Homepage activity</h3>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Metric label="Scroll measured" value={s.measured}/>
          <Metric label="Reached 50%" value={s.reached50} note={rate(s.reached50,s.measured)+" of measured sessions"}/>
          <Metric label="Reached 75%" value={s.reached75} note={rate(s.reached75,s.measured)+" of measured sessions"}/>
          <Metric label="Reached 100%" value={s.reached100} note={rate(s.reached100,s.measured)+" of measured sessions"}/>
          <Metric label="Weekly collection reached" value={report.weeklyReached}/>
          <Metric label="Originals reached" value={report.originalsReached}/>
          <Metric label="Audience filter used" value={report.audienceFilter}/>
          <Metric label="Share-click sessions" value={report.shared}/>
          <Metric label="Search sessions" value={report.searched}/>
          <Metric label="Zero-result search sessions" value={report.zeroSearch}/>
          <Metric label="Signup sessions (not already subscribed)" value={report.signup}/>
          <Metric label="Recorded error sessions" value={report.errors}/>
        </div>
      </div>
      <div>
        <h3 className={heading}>Search and guided discovery</h3>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Metric label="Recorded search events" value={report.discovery.searchEvents}/>
          <Metric label="Zero-result searches" value={report.discovery.zeroResultEvents}/>
          <Metric label="Searches with results" value={report.discovery.positiveResultEvents}/>
          <Metric label="Unknown result count" value={report.discovery.unknownResultEvents}/>
          <Metric label="Chooser selection sessions" value={report.discovery.chooserSessions}/>
          <Metric label="Recommendation result sessions" value={report.discovery.recommendationSessions}/>
          <Metric label="Explicit recommendation click sessions" value={report.discovery.recommendationClickSessions}/>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Search counts describe recorded queries, including refinements, not unique readers. Recommendation events are separate session counts, not an ordered conversion funnel; ordinary PDF clicks may not carry explicit recommendation attribution.</p>
      </div>
      <div>
        <h3 className={heading}>Publication interest</h3>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Metric label="Impressed session/publication pairs" value={report.publicationImpressions}/>
          <Metric label="Matched clicked pairs" value={report.matchedPublicationClicks}/>
          <Metric label="Matched click-through rate" value={rate(report.matchedPublicationClicks,report.publicationImpressions)}/>
          <Metric label="Clicked pairs without impression" value={report.clickPairsWithoutImpression}/>
        </div>
        <p className="my-3 text-xs text-muted-foreground">Each publication is counted once per session for each signal. The matched click-through rate is not an ordered conversion metric. Rankings show up to 20 publications with at least 10 impressed pairs, ordered by matched clicks.</p>
        {report.publications.length === 0 ? <p className="text-sm text-muted-foreground">No publication meets the minimum impression sample.</p> :
          <div className={tableWrap}><table className="w-full text-sm">
            <caption className="sr-only">Publication interest ranking</caption>
            <thead className="bg-muted/40"><tr><th scope="col" className={th}>Publication</th><th scope="col" className={num}>Impressed</th><th scope="col" className={num}>Matched clicks</th><th scope="col" className={num}>CTR</th><th scope="col" className={num}>Unmatched clicks</th></tr></thead>
            <tbody className="divide-y divide-border">{report.publications.map(p=><tr key={p.publicationId}><th scope="row" className={th}>{p.title}</th><td className={num}>{p.impressions}</td><td className={num}>{p.matchedClicks}</td><td className={num}>{rate(p.matchedClicks,p.impressions)}</td><td className={num}>{p.unmatchedClicks}</td></tr>)}</tbody>
          </table></div>}
      </div>
      <div>
        <h3 className={heading}>PDF access by device</h3>
        <p className="my-2 text-xs text-muted-foreground">Viewer and redirect signals may overlap. Combined access counts each session once; it includes automatic viewer opens. Device rows require at least 10 sessions.</p>
        {report.devices.length === 0 ? <p className="text-sm text-muted-foreground">Insufficient device-level samples.</p> :
          <div className={tableWrap}><table className="w-full text-sm">
            <caption className="sr-only">PDF access by device</caption>
            <thead className="bg-muted/40"><tr>{["Device","Sessions","Open clicks","Viewer","Redirect","Either signal","Rate","Download requests","Download redirects","Print intents","Detail samples","Median detail time"].map((label,i)=><th key={label} scope="col" className={i===0?th:num}>{label}</th>)}</tr></thead>
            <tbody className="divide-y divide-border">{report.devices.map(row=><tr key={row.device}>
              <th scope="row" className={th}>{row.device}</th><td className={num}>{row.sessions}</td><td className={num}>{row.openClicks}</td><td className={num}>{row.viewers}</td><td className={num}>{row.redirects}</td><td className={num}>{row.eitherSignal}</td><td className={num}>{rate(row.eitherSignal,row.sessions)}</td><td className={num}>{row.downloadRequests}</td><td className={num}>{row.downloadRedirects}</td><td className={num}>{row.printIntents}</td><td className={num}>{row.detailSamples}</td><td className={num}>{row.medianDetailSeconds===null?"Small sample":row.medianDetailSeconds+" sec"}</td>
            </tr>)}</tbody>
          </table></div>}
        <p className="mt-2 text-xs text-muted-foreground">Detail-page time is sampled activity on publication pages, not PDF reading time; concurrent tabs may inflate it. The median requires 10 measured sessions. A print intent is not a completed print, and zero observations do not prove zero printing.</p>
      </div>
      <div>
        <h3 className={heading}>PDF action evidence</h3>
        <p className="my-2 text-xs text-muted-foreground">Exact UUID actions matched within the same session and publication in this window. Excludes legacy/unidentified actions. A server redirect does not verify PDF delivery, loading or reading.</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Metric label="Open clicks (matched-ID eligible)" value={a.clicks}/>
          <Metric label="Open clicks with redirect" value={a.paired} note={rate(a.paired,a.clicks)}/>
          <Metric label="Open clicks with recorded error" value={a.withError}/>
          <Metric label="Open clicks without outcome" value={a.noOutcome}/>
          <Metric label="Redirects without matched click" value={a.redirectWithoutClick}/>
          <Metric label="Download requests (matched-ID eligible)" value={d.requested}/>
          <Metric label="Download redirects" value={d.served}/>
          <Metric label="Paired download requests and redirects" value={d.paired}/>
        </div>
      </div>
      <div>
        <h3 className={heading}>Community readership</h3>
        <p className="my-2 text-xs text-muted-foreground">Approximate network location. Each session uses its earliest complete geographic observation. Only communities with at least 10 distinct browser IDs are shown; browser IDs are not necessarily people.</p>
        {report.communities.length === 0 ? <p className="text-sm text-muted-foreground">No community meets the reporting threshold in this period.</p> :
          <div className={tableWrap}><table className="w-full text-sm">
            <caption className="sr-only">Community readership</caption>
            <thead className="bg-muted/40"><tr><th scope="col" className={th}>Community</th><th scope="col" className={num}>Browser IDs</th><th scope="col" className={num}>Sessions</th></tr></thead>
            <tbody className="divide-y divide-border">{report.communities.map(c=><tr key={c.place}><th scope="row" className={th}>{c.place}</th><td className={num}>{c.browserIds}</td><td className={num}>{c.sessions}</td></tr>)}</tbody>
          </table></div>}
      </div>
    </>}
  </section>;
}
