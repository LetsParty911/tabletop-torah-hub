import { useCallback, useEffect, useRef, useState } from "react";
import CountedPdfOpens from "@/components/admin/CountedPdfOpens";
import SevenWeekAudience from "@/components/admin/SevenWeekAudience";
import OpenPdfClicksPanel, { scrollToOpenPdfPublications } from "@/components/admin/OpenPdfClicksPanel";
import {
  adminRetentionCohorts,
  type adminAnalyticsReport,
} from "@/integrations/supabase/admin-analytics-canonical";
import { PDF_REPORTING } from "@/lib/pdf-reporting";
import { formatCountRate } from "@/lib/admin-analytics-display";
import CampaignLinkBuilder from "@/components/admin/CampaignLinkBuilder";
import InternalDeviceControl from "@/components/admin/InternalDeviceControl";
import TrafficQualityPanel from "@/components/admin/TrafficQualityPanel";

type ReportData = Awaited<ReturnType<typeof adminAnalyticsReport>>;
type CohortData = Awaited<ReturnType<typeof adminRetentionCohorts>>;
type DetailKey = keyof ReportData["report"]["details"];

function Stat({
  label,
  value,
  note,
  onClick,
}: {
  label: string;
  value: number | string;
  note?: string;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className="block text-xs font-semibold uppercase text-muted-foreground">{label}</span>
      <span className="mt-1 block font-serif text-2xl font-bold text-primary">{value}</span>
      {note && <span className="mt-1 block text-xs text-muted-foreground">{note}</span>}
    </>
  );
  if (!onClick) return <div className="rounded-md border border-border p-3">{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-md border border-border p-3 text-left transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {body}
    </button>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="font-serif text-lg font-semibold text-primary">{title}</h3>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export default function OwnerSummary({
  data,
  accessToken,
  openDetail,
}: {
  data: ReportData;
  accessToken: string;
  openDetail: (key: DetailKey, title: string, description: string) => void;
}) {
  const { report } = data;
  const m = report.metrics;
  const confidence = report.confidence;
  // Older saved reports and test fixtures may not carry this section.
  const adoption = (report as { featureAdoption?: typeof report.featureAdoption }).featureAdoption;
  const linkTags = adoption ? [
    ...adoption.linkTags.refs.map((t) => ({ ...t, label: `ref: ${t.label}` })),
    ...adoption.linkTags.clickIds.map((t) => ({ ...t, label: `Ad click (${t.label})` })),
    ...adoption.linkTags.terms.map((t) => ({ ...t, label: `utm_term: ${t.label}` })),
    ...adoption.linkTags.ids.map((t) => ({ ...t, label: `utm_id: ${t.label}` })),
  ] : [];
  // The retention endpoint reads up to 120 days of canonical history. Fetch
  // only after an explicit action, and share the result between both panels.
  const [retention, setRetention] = useState<{
    token: string; data: CohortData | null; error: string | null; busy: boolean;
  } | null>(null);
  const pendingRetention = useRef<{ token: string } | null>(null);
  const currentRetention = retention?.token === accessToken ? retention : null;
  const cohorts = currentRetention?.data ?? null;
  const cohortError = currentRetention?.error ?? null;
  const cohortBusy = currentRetention?.busy ?? false;
  const [showSevenWeekAudience, setShowSevenWeekAudience] = useState(false);

  useEffect(() => () => { pendingRetention.current = null; }, [accessToken]);

  const loadCohorts = useCallback(async () => {
    if (pendingRetention.current?.token === accessToken) return;
    const request = { token: accessToken };
    pendingRetention.current = request;
    setRetention(previous => ({
      token: accessToken,
      data: previous?.token === accessToken ? previous.data : null,
      error: null, busy: true,
    }));
    try {
      const result = await adminRetentionCohorts({ data: { accessToken } });
      if (pendingRetention.current === request) {
        setRetention({ token: accessToken, data: result, error: null, busy: false });
      }
    } catch (e) {
      if (pendingRetention.current === request) {
        setRetention(previous => ({
          token: accessToken,
          data: previous?.token === accessToken ? previous.data : null,
          error: e instanceof Error ? e.message : "Could not load returning-reader cohorts.",
          busy: false,
        }));
      }
    } finally {
      if (pendingRetention.current === request) pendingRetention.current = null;
    }
  }, [accessToken]);

  const retentionControls = (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void loadCohorts()} disabled={cohortBusy}
        className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-primary hover:border-accent disabled:opacity-50">
        {cohortBusy ? "Loading history…" : cohorts ? "Refresh retention report" : "Load retention report"}
      </button>
      <span className="text-xs text-muted-foreground">120-day history · on demand</span>
      {cohorts && cohortBusy && <span role="status" className="text-xs text-muted-foreground">Showing previous results while refreshing.</span>}
    </div>
  );

  return (
    <div className="space-y-10">
      <section>
        <h2 className="font-serif text-2xl font-bold text-primary">Owner summary</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {data.rangeLabel} · raw traffic, confidence-qualified browser IDs, and publication interactions are shown separately.
          Raw data remains available for audit.
        </p>
      </section>

      <TrafficQualityPanel report={report} />

      <Block title="Visitor and session breakdown">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label="Qualified visitor IDs"
            value={m.people}
            note="Distinct browser IDs with likely-human evidence"
            onClick={() => openDetail("people", "People", "The distinct browser visitors included in this report.")}
          />
          <Stat label="New IDs" value={m.newVisitors} note="No prior or returning-session evidence" />
          <Stat
            label="Returning IDs"
            value={m.returningReaders}
            note="Prior visit or returning session in this period"
            onClick={() => openDetail("returning", "Returning Readers", "Distinct browser visitors with prior canonical history or a returning-session signal, including a return within this period. New and returning visitor counts are mutually exclusive; session flags remain unchanged.")}
          />
          <Stat
            label="Qualified sessions"
            value={confidence.counts.high_confidence_human + confidence.counts.likely_human}
            note="High-confidence plus likely"
          />
          <Stat label="Uncertain sessions" value={confidence.counts.uncertain} note="Insufficient evidence to qualify" />
          <Stat
            label="Suspected automated sessions"
            value={confidence.counts.suspected_automation}
            note="Set aside, not deleted"
          />
          <Stat
            label="Internal / test sessions"
            value={confidence.counts.internal_test}
            note={`${confidence.markedInternalSessions} from devices you marked`}
          />
          <Stat label="Counted sessions" value={m.sessions} note="Qualified sessions in this period" />
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            What these labels mean
          </summary>
          <dl className="mt-2 space-y-2 text-xs text-muted-foreground">
            {Object.entries(confidence.labels).map(([key, label]) => (
              <div key={key}>
                <dt className="font-semibold text-foreground">{label}</dt>
                <dd>{confidence.explanations[key as keyof typeof confidence.explanations]}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">Internal / test sessions by origin: </span>
            {Object.entries(confidence.internalOriginLabels)
              .map(([key, label]) => `${label} ${confidence.internalOrigins[key as keyof typeof confidence.internalOrigins]}`)
              .join(" · ")}
            . All of their records are kept; they are only left out of reader counts.
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            These are reporting labels, not identity claims. Visitor IDs are never merged on network
            or device evidence; where two IDs share a network we can only say “possible relationship
            — insufficient evidence”.
          </p>
        </details>
      </Block>

      <CountedPdfOpens data={data} />

      <OpenPdfClicksPanel data={data} />

      <Block title="What they did">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label="Engaged"
            value={m.engagedSessions}
            note="Real intent or 2+ pages"
            onClick={() => openDetail("engaged", "Engaged Sessions", "Sessions with meaningful intent or at least two pageviews.")}
          />
          <Stat
            label="Counted PDF attempted opens"
            value={m.countedPdfOpens}
            note="Attempted opens, not confirmed transfers; uncapped"
            onClick={() => openDetail("countedPdfOpens", "Counted PDF attempted opens", PDF_REPORTING.attemptedDefinition)}
          />
          <Stat
            label="Used Torah"
            value={m.usedTorah}
            note="Open PDF click, viewer load, download request, share or signup"
            onClick={() => openDetail("usedTorah", "Used Torah", PDF_REPORTING.usedTorahDefinition)}
          />
          <Stat
            label="Open PDF clicks"
            value={m.openPdfClicks}
            note="Button taps, not previews or downloads"
            onClick={() => openDetail("openPdfClicks", "Open PDF button clicks", "Every deliberate Open PDF button click from likely-human visits, newest first.")}
          />
          <Stat
            label="Distinct PDFs clicked"
            value={m.uniquePdfsOpened}
            note={PDF_REPORTING.clickedDefinition}
            onClick={scrollToOpenPdfPublications}
          />
          <Stat
            label="Automatic desktop viewer loads"
            value={m.pdfOpens}
            note="Embedded preview loaded (automatic)"
            onClick={() => openDetail("pdfOpens", "Automatic desktop viewer loads", "Every embedded PDF-preview load in this period. Not a button click.")}
          />
          <Stat
            label="Download actions (historical)"
            value={m.downloads}
            note="Audit only — already inside counted attempted opens"
            onClick={() => openDetail("downloads", "Download Actions", "Every user-initiated download request.")}
          />
          <Stat
            label="Historical PDF redirects issued"
            value={m.downloadsServed}
            note="File redirect issued — not proof the file finished"
            onClick={() =>
              openDetail(
                "downloadsServed",
                "Historical PDF redirects issued (not confirmed downloads)",
                "The application validated the publication and issued the redirect to the file. It does not prove every byte transferred.",
              )
            }
          />
          <Stat
            label="Unmatched actions"
            value={m.downloadActionsUnmatched}
            note="Requested, but no matching redirect recorded"
          />
          <Stat label={PDF_REPORTING.redirects} value={m.pdfRedirectsIssued} note="File request validated; not proof of transfer or reading" />
          <Stat label="PDF route failures" value={m.pdfRouteFailures} note="Tagged Open PDF requests returning 404 or 500" />
          <Stat label="PDF requests diagnosed" value={m.pdfRouteTracked} note="New tracking only; older opens have no route result" />
          <Stat label="Chooser used" value={m.chooserSelections} note="Guided choices made" />
          <Stat label="My Table" value={m.myTableAdds} note={`${m.myTableOpens} opened the list`} />
          {adoption && (
            <>
              {adoption.tableUse && <>
                <Stat label="My Table visibility (sessions)" value={adoption.tableUse.exposedSessions} note="New visibility tracking only; historical exposure unknown" />
                <Stat label="My Table additions (sessions)" value={adoption.tableUse.addSessions} note={`${adoption.tableUse.openSessions} sessions opened · ${adoption.tableUse.nonemptyOpenSessions} opened with selections`} />
              </>}
              <Stat
                label="Print copy preparation attempts"
                value={adoption.tablePdf.attempts}
                note={`${adoption.tablePdf.ready} ready · ${adoption.tablePdf.failed} failed`}
              />
              <Stat
                label="Print copies opened"
                value={adoption.tablePdf.opened}
                note={`${adoption.tablePdf.saved} save requests · not proof of saving or printing`}
              />
              <Stat label="App install observed" value={adoption.installCalendar?.install?.browserInstalled ?? "Not observed"} note="Qualified sessions; browser appinstalled event only, not manual installs" />
              <Stat label="Install prompt accepted" value={adoption.installCalendar?.install?.promptAccepted ?? "Not observed"} note="Acceptance is not proof of installation" />
              <Stat label="Calendar requests" value={adoption.installCalendar?.calendar ? adoption.installCalendar.calendar.googleRequests + adoption.installCalendar.calendar.icsRequests : "Not observed"} note="Qualified sessions; request only, not proof of a saved event" />
              <Stat label="Unqualified install observations" value={report.unqualifiedInstallCalendar?.install ? report.unqualifiedInstallCalendar.install.browserInstalled : "Not observed"} note="Diagnostic only; not counted as readers" />
              <Stat label="Unqualified calendar requests" value={report.unqualifiedInstallCalendar?.calendar ? report.unqualifiedInstallCalendar.calendar.googleRequests + report.unqualifiedInstallCalendar.calendar.icsRequests : "Not observed"} note="Diagnostic only; not counted as readers" />
              <Stat
                label="Favorites saved"
                value={adoption.favorites.saves}
                note={`${adoption.favorites.removes} removed · My Favorites opened ${adoption.favorites.viewOpens} times`}
              />
            </>
          )}
          <Stat label="Signups" value={m.signups} note="Weekly email" />
        </div>
      </Block>

      <Block title="Acquisition">
        <div className="grid gap-6 md:grid-cols-3">
          <div>
            <h4 className="text-xs font-semibold uppercase text-muted-foreground">Where they came from</h4>
            <ul className="mt-2 space-y-1 text-sm">
              {report.sources.slice(0, 6).map((source) => (
                <li key={source.label} className="flex justify-between">
                  <span>{source.label}</span>
                  <span>{source.sessions}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="text-xs font-semibold uppercase text-muted-foreground">Exact link source</h4>
            {report.utmSources.length ? (
              <ul className="mt-2 space-y-1 text-sm">
                {report.utmSources.slice(0, 6).map((item) => (
                  <li key={item.label} className="flex justify-between gap-3">
                    <span className="break-all">{item.label}</span>
                    <span>{item.sessions}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No tagged links in this period.</p>
            )}
          </div>
          <div>
            <h4 className="text-xs font-semibold uppercase text-muted-foreground">Campaigns</h4>
            {report.campaigns.length ? (
              <ul className="mt-2 space-y-2 text-sm">
                {report.campaigns.slice(0, 6).map((item) => (
                  <li key={item.label}>
                    <div className="flex justify-between gap-3">
                      <span className="break-all">{item.label}</span>
                      <span>{item.sessions}</span>
                    </div>
                    {item.variants.length > 0 && (
                      <ul className="mt-1 space-y-0.5 pl-3 text-xs text-muted-foreground">
                        {item.variants.map((variant) => (
                          <li key={variant.content} className="flex justify-between gap-3">
                            <span className="break-all">variant: {variant.content}</span>
                            <span>{variant.sessions}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No named campaigns in this period.</p>
            )}
          </div>
        </div>
        {linkTags.length > 0 && (
          <div className="mt-6">
            <h4 className="text-xs font-semibold uppercase text-muted-foreground">Extra link tags (visits)</h4>
            <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm md:grid-cols-3">
              {linkTags.slice(0, 12).map((item) => (
                <li key={item.label} className="flex justify-between gap-3">
                  <span className="break-all">{item.label}</span>
                  <span>{item.sessions}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Block>

      <Block title="What worked">
        {report.publications.length === 0 ? (
          <p className="text-sm text-muted-foreground">No publication activity in this period.</p>
        ) : (
          <ul className="space-y-4 text-sm">
            {report.publications.slice(0, 5).map((publication) => (
              <li key={publication.title} className="border-b border-border pb-3">
                <p className="font-medium text-foreground">{publication.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {publication.impressions} shown → {publication.clicks} selected →{" "}
                  {publication.pdfOpens} Automatic desktop viewer loads · historical: {publication.downloadActions} download actions,{" "}
                  {publication.downloadsServed} redirects issued (not confirmed downloads)
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Selection rate: {formatCountRate(publication.clickNumerator, publication.clickDenominator)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {publication.newVisitorSessions} new · {publication.returningSessions} returning ·{" "}
                  {publication.devices.slice(0, 3).map((device) => `${device.label} (${device.sessions})`).join(" · ") || "device unknown"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Block>

      <Block title="Location quality (IP estimates only)">
        <p className="text-xs text-muted-foreground">No GPS, location requests or new browser permissions. A city is an approximate network estimate, not the reader's verified whereabouts. All counts use likely-human sessions only.</p>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Sessions with city" value={report.geoInsights.citySessions} note={`of ${report.geoInsights.sessions} sessions`} />
          <Stat label="Medium confidence" value={report.geoInsights.quality.medium} note="Network location, never exact" />
          <Stat label="Low confidence" value={report.geoInsights.quality.low} note="Flagged network exit or mobility" />
          <Stat label="Unknown confidence" value={report.geoInsights.quality.unknown} note="Insufficient network evidence" />
          <Stat label="Postal estimates" value={report.geoInsights.postalSessions} note="Approximate, not an address" />
          <Stat label="Conflicting city estimates" value={report.geoInsights.multiCityEstimateSessions} note="Different city estimates within one session" />
          <Stat label="Country-only" value={report.geoInsights.countryOnlySessions} />
          <Stat label="Sessions with Open PDF clicks" value={report.geoInsights.pdfOpenSessions} note="Deliberate Open PDF clicks" />
        </div>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div><h4 className="text-sm font-medium">Network type</h4>
            <p className="text-xs text-muted-foreground">Unknown means the provider did not verify a VPN, mobile or hosting classification.</p>
            <ul className="mt-2 space-y-1 text-xs">{report.geoInsights.networkTypes.map((v) => <li key={v.label} className="flex justify-between gap-2"><span>{v.label}</span><span>{v.sessions} sessions</span></li>)}</ul>
          </div>
          <div><h4 className="text-sm font-medium">Location data source</h4>
            <ul className="mt-2 space-y-1 text-xs">{report.geoInsights.providers.map((v) => <li key={v.label} className="flex justify-between gap-2"><span>{v.label}</span><span>{v.sessions} sessions</span></li>)}</ul>
          </div>
        </div>
        <div className="mt-3 overflow-x-auto"><table className="min-w-[620px] w-full text-left text-xs">
          <thead><tr className="border-b border-border text-muted-foreground"><th className="py-2">Approximate city</th><th>Sessions</th><th>Medium</th><th>Low</th><th>Unknown</th><th>PDF clicked</th></tr></thead>
          <tbody>{report.geoInsights.topCities.map((v) => <tr key={v.name} className="border-b border-border/50"><td className="py-1 pr-2">{v.name}</td><td>{v.sessions}</td><td>{v.medium}</td><td>{v.low}</td><td>{v.unknown}</td><td>{v.pdfOpenSessions}</td></tr>)}</tbody>
        </table></div>
      </Block>

      <Block title="Location Review — all estimated cities">
        <p className="text-xs text-muted-foreground">Read-only city-level aggregates from likely-human sessions. No visitor identity, religious-affiliation inference, GPS, permission request, or automatic blocking. Every city is an approximate IP/network estimate.</p>
        <details className="mt-3 rounded-md border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">Inspect {report.geoInsights.reviewCities.length} estimated cities</summary>
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-[720px] w-full text-left text-xs">
              <thead><tr className="border-b border-border text-muted-foreground"><th className="py-2">Estimated city</th><th>Visits</th><th>Visits with Open PDF clicks</th><th>Medium</th><th>Low</th><th>Unknown</th><th>Conflicting estimates</th></tr></thead>
              <tbody>{report.geoInsights.reviewCities.map((city) => <tr key={city.name} className="border-b border-border/50">
                <td className="py-2 pr-3">{city.name}</td><td>{city.sessions}</td><td>{city.pdfOpenSessions}</td><td>{city.medium}</td><td>{city.low}</td><td>{city.unknown}</td><td>{city.conflictingEstimateSessions}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </details>
      </Block>

      <Block title="Returning audience">
        {retentionControls}
        {cohortError && <p role="alert" className="text-sm text-destructive">{cohortError}</p>}
        {!cohorts && !cohortError && <p className="text-sm text-muted-foreground">{cohortBusy ? "Working out return rates…" : "Load the historical report to see return rates."}</p>}
        {cohorts && (
          <div className="space-y-3 text-sm">
            <p className="text-xs text-muted-foreground">
              Full event window verified: {cohorts.eventRowsLoaded.toLocaleString("en-US")} events loaded before classification.
              Retention uses high-confidence and likely-human sessions only. Browser IDs are not identified people.
              Excluded sessions: {cohorts.trafficQuality.suspected_automation} suspected automation ·{" "}
              {cohorts.trafficQuality.uncertain} uncertain · {cohorts.trafficQuality.internal_test} internal/test.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {cohorts.cohorts.map((cohort) => (
                <div key={cohort.window} className="rounded-md border border-border p-3">
                  <span className="block text-xs font-semibold uppercase text-muted-foreground">
                    {cohort.window === "D1"
                      ? "Came back next day"
                      : cohort.window === "D7"
                        ? "Came back within 7 days"
                        : "Came back within 30 days"}
                  </span>
                  <span className="mt-1 block font-serif text-xl font-bold text-primary">
                    {cohort.eligible === 0
                      ? "Not enough elapsed time yet"
                      : cohort.rate === null
                        ? `${cohort.returned} of ${cohort.eligible}`
                        : `${Math.round(cohort.rate * 100)}%`}
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {cohort.returned} returned of {cohort.eligible} eligible
                    {cohort.immature > 0 ? ` · ${cohort.immature} too recent to judge` : ""}
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">{cohort.definition}</span>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Active in 2+ different weeks: {cohorts.loyalty.twoPlusWeeks} · 4+ weeks:{" "}
              {cohorts.loyalty.fourPlusWeeks} · of {cohorts.loyalty.visitorsConsidered} visitors seen in
              the last {cohorts.lookbackDays} days. Returns are counted from separate visits, so extra
              activity inside one visit never counts. The 7-day and 30-day figures are cumulative — a
              return on any day inside the period counts. Only browser IDs with a qualified first visit
              and no observed history before this period enter a cohort ({cohorts.leftCensoredVisitors} excluded
              for earlier history). Percentages are hidden under 10 eligible browser IDs.
            </p>
          </div>
        )}
      </Block>

      <section className="space-y-3">
        <button
          type="button"
          aria-expanded={showSevenWeekAudience}
          onClick={() => setShowSevenWeekAudience((shown) => !shown)}
          className="rounded-md border border-border px-4 py-2 text-left font-serif text-lg font-semibold text-primary hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {showSevenWeekAudience ? "Hide" : "Load"} seven-week audience report
        </button>
        {showSevenWeekAudience && <SevenWeekAudience accessToken={accessToken} />}
      </section>

      <Block title="Weekly Reader Loyalty">
        {retentionControls}
        {cohortError && <p role="alert" className="text-sm text-destructive">{cohortError}</p>}
        {!cohorts && !cohortError && <p className="text-sm text-muted-foreground">{cohortBusy ? "Loading weekly reader activity…" : "Load the historical report to see weekly reader activity."}</p>}
        {cohorts && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Stat label="2+ publishing weeks" value={cohorts.weeklyReaders.twoPlusWeeks} note="Distinct browser IDs" />
              <Stat label="3+ publishing weeks" value={cohorts.weeklyReaders.threePlusWeeks} note="Distinct browser IDs" />
              <Stat label="Readers observed" value={cohorts.weeklyReaders.observedReaderIds} note="Human-qualified in lookback" />
            </div>
            <p className="text-xs text-muted-foreground">{cohorts.weeklyReaders.note}</p>
            <div className="overflow-x-auto">
              <table className="min-w-[620px] w-full text-left text-xs">
                <thead><tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 pr-3">Thursday starting</th><th>Readers</th>
                  <th>Clicked Open PDF</th><th>Seen earlier</th><th>Also last week</th><th>Top source</th>
                </tr></thead>
                <tbody>
                  {cohorts.weeklyReaders.weeks.map((w) => (
                    <tr key={w.week} className="border-b border-border/50">
                      <td className="py-2 pr-3 whitespace-nowrap">{w.week}{w.isPartial ? " (in progress)" : ""}</td>
                      <td>{w.readers}</td><td>{w.openers}</td><td>{w.returningObserved}</td>
                      <td>{w.priorWeekRepeat}</td><td>{w.sources[0]?.source ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {cohorts.weeklyReaders.weeks.length === 0 && <p className="py-3 text-sm text-muted-foreground">No qualified weekly visits available yet.</p>}
            </div>
          </div>
        )}
      </Block>

      <Block title="Recent story">
        {report.recentStories.length === 0 ? (
          <p className="text-sm text-muted-foreground">No meaningful visits to describe yet.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {report.recentStories.map((story, index) => (
              <li key={`${story.at}-${index}`} className="text-muted-foreground">
                {story.text}
              </li>
            ))}
          </ul>
        )}
        {report.locations.length > 0 && (
          <p className="mt-3 text-xs text-muted-foreground">
            Most common approximate locations: {report.locations.slice(0, 3).map((item) => item.label).join(" · ")}.
            Locations are derived from the network and may reflect a carrier, VPN or hosting exit rather
            than where the reader is.
          </p>
        )}
      </Block>

      <Block title="Tools">
        <div className="space-y-6">
          <InternalDeviceControl accessToken={accessToken} />
          <CampaignLinkBuilder defaultCampaign={data.rangeLabel} />
        </div>
      </Block>
    </div>
  );
}
