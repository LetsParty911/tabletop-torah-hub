/** Aggregate-only reporting from the existing admin-qualified event stream.
 * No new tracking, storage, network calls or identifying output. */
export type EngagementEvent = {
  event_id?: string | null;
  event_name: string | null;
  session_id: string | null;
  occurred_at: string;
  path?: string | null;
  publication_id?: string | null;
  publication_title?: string | null;
  city?: string | null;
  region?: string | null;
  country?: string | null;
  is_internal?: boolean | null;
  metadata?: Record<string, unknown> | null;
};
export type EngagementSession = { id: string; device: string; visitorId: string | null };
type DeviceStats = {
  device: string; sessions: number; openClicks: number; viewers: number;
  redirects: number; eitherSignal: number; downloadRequests: number;
  downloadRedirects: number; printIntents: number; detailSamples: number;
  medianDetailSeconds: number | null;
};
type Action = { click: boolean; redirect: boolean; failed: boolean };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const detailPath = /^\/view\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/i;
const scalar = (v: unknown) => typeof v === "string" || typeof v === "number" ? String(v) : "";
const isRedirect = (e: EngagementEvent) => e.event_name === "pdf_route_result" && e.metadata?.outcome === "redirect_issued";
const isFailure = (e: EngagementEvent) => e.event_name === "pdf_route_result" && /^[45][0-9]{2}$/.test(scalar(e.metadata?.http_status));
const isOpenClick = (e: EngagementEvent) => e.event_name === "publication_click" && e.metadata?.action === "open_pdf";
function median(values: number[]): number | null {
  if (values.length < 10) return null;
  const sorted = [...values].sort((a,b) => a-b);
  const mid = Math.floor(sorted.length / 2);
  return Math.round((sorted.length % 2 ? sorted[mid]! : (sorted[mid-1]! + sorted[mid]!) / 2) * 10) / 10;
}
export function summarizeAggregateEngagement(rows: readonly EngagementEvent[], sessions: readonly EngagementSession[]) {
  const qualified = new Map(sessions.map(s => [s.id, s]));
  const grouped = new Map<string, EngagementEvent[]>();
  const seenEvents = new Set<string>();
  for (const row of rows) {
    const sid = row.session_id?.trim();
    if (!sid || !qualified.has(sid) || row.is_internal === true || !Number.isFinite(Date.parse(row.occurred_at))) continue;
    const id = row.event_id?.trim();
    if (id && seenEvents.has(id)) continue;
    if (id) seenEvents.add(id);
    const list = grouped.get(sid) ?? [];
    list.push(row); grouped.set(sid,list);
  }
  const funnel = { homepage: 0, clicked: 0, accessed: 0, requestedDownload: 0, viewerBeforeOrWithoutHome: 0 };
  const scroll = { measured: 0, reached25: 0, reached50: 0, reached75: 0, reached100: 0 };
  const actions = new Map<string, Action>();
  const downloadActions = new Map<string, { requested: boolean; served: boolean }>();
  const devices = new Map<string, { stats: DeviceStats; samples: number[] }>();
  const communities = new Map<string, { sessions: number; browserIds: Set<string> }>();
  const publicationTotals = new Map<string, { publicationId: string; title: string; impressions: number; matchedClicks: number; unmatchedClicks: number }>();
  const titles = new Map<string,string>();
  let impressions = 0, matchedClicks = 0, clicksWithoutImpression = 0;
  let chooserSessions = 0, recommendationSessions = 0, recommendationClickSessions = 0;
  let searchEvents = 0, zeroResultEvents = 0, positiveResultEvents = 0, unknownResultEvents = 0;
  let weeklyReached = 0, originalsReached = 0, audienceFilter = 0, searched = 0, zeroSearch = 0, shared = 0, errors = 0, signup = 0;
  for (const session of qualified.values()) {
    const events = (grouped.get(session.id) ?? []).sort((a,b) => Date.parse(a.occurred_at)-Date.parse(b.occurred_at));
    const home = events.find(e => e.event_name === "page_view" && e.path === "/");
    const homeAt = home ? Date.parse(home.occurred_at) : Infinity;
    if (home) funnel.homepage++;
    const clicks = new Map<string,number>(), accesses = new Map<string,number>();
    const pairs = new Map<string,{seen:boolean; clicked:boolean}>();
    let depth = 0, seconds = 0, viewer = false, redirect = false, openClick = false, download = false, served = false, print = false;
    for (const e of events) {
      const at = Date.parse(e.occurred_at), pub = e.publication_id?.trim();
      if (pub && (e.event_name === "publication_impression" || e.event_name === "publication_click")) {
        const title = e.publication_title?.trim();
        if (title && !titles.has(pub)) titles.set(pub,title);
        const pair = pairs.get(pub) ?? { seen:false, clicked:false };
        if (e.event_name === "publication_impression") pair.seen = true;
        else {
          pair.clicked = true;
          if (at >= homeAt && !clicks.has(pub)) clicks.set(pub,at);
        }
        pairs.set(pub,pair);
      }
      if (e.event_name === "pdf_open") viewer = true;
      if (isRedirect(e)) redirect = true;
      if (isOpenClick(e)) openClick = true;
      if (e.event_name === "download") download = true;
      if (e.event_name === "download_served") served = true;
      if (e.event_name === "print_click") print = true;
      const actionId = scalar(e.metadata?.action_id);
      if (pub && uuid.test(actionId)) {
        const key = JSON.stringify([session.id,pub,actionId.toLowerCase()]);
        if (isOpenClick(e) || isRedirect(e) || isFailure(e)) {
          const action = actions.get(key) ?? { click:false, redirect:false, failed:false };
          action.click ||= isOpenClick(e); action.redirect ||= isRedirect(e); action.failed ||= isFailure(e);
          actions.set(key,action);
        }
        if (e.event_name === "download" || e.event_name === "download_served") {
          const action = downloadActions.get(key) ?? { requested:false, served:false };
          action.requested ||= e.event_name === "download"; action.served ||= e.event_name === "download_served";
          downloadActions.set(key,action);
        }
      }
      if (e.path === "/" && e.event_name === "scroll_depth") {
        const percent = scalar(e.metadata?.percent);
        if (["25","50","75","100"].includes(percent)) depth = Math.max(depth, Number(percent));
      }
      if (e.event_name === "heartbeat" && detailPath.test(e.path ?? "")) {
        const sample = scalar(e.metadata?.active_seconds);
        if (/^[0-9]{1,5}(\.[0-9]{1,5})?$/.test(sample)) seconds += Math.min(20,Number(sample));
      }
    }
    // Separate passes allow equal timestamps on batched events while preserving
    // order and requiring a matching publication at every funnel stage.
    for (const e of events) {
      const pub = e.publication_id?.trim(), at = Date.parse(e.occurred_at);
      if (!pub || !clicks.has(pub) || at < clicks.get(pub)!) continue;
      if ((e.event_name === "pdf_open" || isRedirect(e)) && !accesses.has(pub)) accesses.set(pub,at);
    }
    if (clicks.size) funnel.clicked++;
    if (accesses.size) funnel.accessed++;
    if (events.some(e => { const p=e.publication_id?.trim(); return e.event_name === "download" && !!p && accesses.has(p) && Date.parse(e.occurred_at)>=accesses.get(p)!; })) funnel.requestedDownload++;
    if (events.some(e => e.event_name === "pdf_open" && (!home || Date.parse(e.occurred_at)<homeAt))) funnel.viewerBeforeOrWithoutHome++;
    for (const [publicationId,pair] of pairs) {
      const total=publicationTotals.get(publicationId) ?? { publicationId, title:"Untitled publication", impressions:0, matchedClicks:0, unmatchedClicks:0 };
      if (pair.seen) { impressions++; total.impressions++; }
      if (pair.seen && pair.clicked) { matchedClicks++; total.matchedClicks++; }
      if (pair.clicked && !pair.seen) { clicksWithoutImpression++; total.unmatchedClicks++; }
      publicationTotals.set(publicationId,total);
    }
    if (depth>0) scroll.measured++;
    if (depth>=25) scroll.reached25++;
    if (depth>=50) scroll.reached50++;
    if (depth>=75) scroll.reached75++;
    if (depth>=100) scroll.reached100++;
    if (events.some(e=>e.event_name==="section_impression" && e.path==="/" && e.metadata?.section_id==="weekly_collection")) weeklyReached++;
    if (events.some(e=>e.event_name==="section_impression" && e.path==="/" && e.metadata?.section_id==="originals")) originalsReached++;
    if (events.some(e=>e.event_name==="filter_change" && e.metadata?.filter==="audience")) audienceFilter++;
    if (events.some(e=>e.event_name==="chooser_select")) chooserSessions++;
    if (events.some(e=>e.event_name==="recommendation_view")) recommendationSessions++;
    if (events.some(e=>e.event_name==="recommendation_click")) recommendationClickSessions++;
    for (const e of events) {
      if (e.event_name !== "search") continue;
      searchEvents++;
      const count = scalar(e.metadata?.result_count);
      if (count === "0") zeroResultEvents++;
      else if (/^[1-9][0-9]*$/.test(count)) positiveResultEvents++;
      else unknownResultEvents++;
    }
    if (events.some(e=>e.event_name==="search")) searched++;
    if (events.some(e=>e.event_name==="search" && scalar(e.metadata?.result_count)==="0")) zeroSearch++;
    if (events.some(e=>e.event_name==="share_click")) shared++;
    if (events.some(e=>e.event_name==="error")) errors++;
    if (events.some(e=>e.event_name==="signup" && e.metadata?.already_subscribed===false)) signup++;
    const device = ["mobile","desktop","tablet"].includes(session.device.toLowerCase()) ? session.device.toLowerCase() : "other";
    const entry = devices.get(device) ?? { stats: { device, sessions:0, openClicks:0, viewers:0, redirects:0, eitherSignal:0, downloadRequests:0, downloadRedirects:0, printIntents:0, detailSamples:0, medianDetailSeconds:null }, samples:[] };
    const d=entry.stats;
    d.sessions++; d.openClicks+=Number(openClick); d.viewers+=Number(viewer); d.redirects+=Number(redirect);
    d.eitherSignal+=Number(viewer||redirect); d.downloadRequests+=Number(download); d.downloadRedirects+=Number(served); d.printIntents+=Number(print);
    if (seconds>0) { d.detailSamples++; entry.samples.push(seconds); }
    devices.set(device,entry);
    // One coarse community per session, from its earliest complete observation.
    const geo=events.find(e=>e.city?.trim() && e.region?.trim() && e.country?.trim());
    if (geo && session.visitorId) {
      const place=[geo.city,geo.region,geo.country].map(v=>v!.trim()).join(", ");
      const c=communities.get(place) ?? { sessions:0,browserIds:new Set<string>() };
      c.sessions++; c.browserIds.add(session.visitorId); communities.set(place,c);
    }
  }
  const a=[...actions.values()], d=[...downloadActions.values()];
  return {
    qualifiedSessions:qualified.size,funnel,scroll,
    publicationImpressions:impressions,matchedPublicationClicks:matchedClicks,clickPairsWithoutImpression:clicksWithoutImpression,
    publications:[...publicationTotals.values()].filter(p=>p.impressions>=10).map(p=>({...p,title:titles.get(p.publicationId) ?? p.title})).sort((x,y)=>y.matchedClicks-x.matchedClicks||y.impressions-x.impressions||x.publicationId.localeCompare(y.publicationId)).slice(0,20),
    weeklyReached,originalsReached,audienceFilter,searched,zeroSearch,shared,errors,signup,
    discovery: { chooserSessions, recommendationSessions, recommendationClickSessions, searchEvents, zeroResultEvents, positiveResultEvents, unknownResultEvents },
    devices:[...devices.values()].filter(e=>e.stats.sessions>=10).map(e=>({...e.stats,medianDetailSeconds:median(e.samples)})).sort((x,y)=>y.sessions-x.sessions||x.device.localeCompare(y.device)),
    communities:[...communities.entries()].filter(([,c])=>c.browserIds.size>=10).map(([place,c])=>({place,sessions:c.sessions,browserIds:c.browserIds.size})).sort((x,y)=>y.sessions-x.sessions||x.place.localeCompare(y.place)).slice(0,20),
    openActions:{ clicks:a.filter(x=>x.click).length,redirects:a.filter(x=>x.redirect).length,paired:a.filter(x=>x.click&&x.redirect).length,withError:a.filter(x=>x.click&&x.failed).length,noOutcome:a.filter(x=>x.click&&!x.redirect&&!x.failed).length,redirectWithoutClick:a.filter(x=>x.redirect&&!x.click).length },
    downloadActions:{ requested:d.filter(x=>x.requested).length,served:d.filter(x=>x.served).length,paired:d.filter(x=>x.requested&&x.served).length }
  };
}
export type AggregateEngagementReport = ReturnType<typeof summarizeAggregateEngagement>;
