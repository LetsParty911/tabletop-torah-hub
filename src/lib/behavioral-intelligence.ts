import { toParshaComparableKey } from "./parsha-normalize";
import { PARSHIYOS, YOM_TOV_KEYS } from "./parshiyos";
import { tfttOriginalSeriesById } from "./tftt-originals";
import type { PdfCatalogEntry } from "./publication-pdf-activity";

type Row = { event_id?: string | null; event_name: string | null; occurred_at: string; session_id: string | null; publication_id?: string | null; metadata?: Record<string, unknown> | null; is_internal?: boolean | null };
type Session = { id: string; source: string };
type Interest = { impressions: number; selected: number; afterImpression: number };
const blank = (): Interest => ({ impressions:0, selected:0, afterImpression:0 });
const weeklyKeys = new Set(PARSHIYOS.filter(p => !YOM_TOV_KEYS.includes(p)).map(toParshaComparableKey));
const key = (p: PdfCatalogEntry) => p.parsha_key && Number.isInteger(p.jewish_year) ? JSON.stringify([toParshaComparableKey(p.parsha_key),p.jewish_year]) : null;
function ownership(p: PdfCatalogEntry | undefined): string {
  if (!p?.publication_id) return "Unclassified ownership";
  if (tfttOriginalSeriesById(p.publication_id) || p.series_publisher?.trim().toLowerCase() === "torah for the table") return "TFTT-owned series";
  if (p.series_publisher?.trim()) return "Named external publisher";
  return "Unclassified ownership";
}
const count = (r: Row) => {
  const v = r.metadata?.result_count;
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return v;
  if (typeof v === "string" && /^\d+$/.test(v) && Number.isSafeInteger(Number(v))) return Number(v);
  return null;
};

/** Read-only, aggregate editorial evidence; never returns browser IDs or search text. */
export function summarizeBehavioralIntelligence(rows: readonly Row[], sessions: readonly Session[], catalog: readonly PdfCatalogEntry[]) {
  const byId = new Map(catalog.map(p => [p.id,p]));
  // Reference is explicitly upload-based, not a claim about the calendar/current homepage.
  const reference = catalog.filter(p => p.published === true && key(p) && weeklyKeys.has(toParshaComparableKey(p.parsha_key!)) && Number.isFinite(Date.parse(p.created_at ?? "")))
    .sort((a,b) => Date.parse(b.created_at!) - Date.parse(a.created_at!) || a.id.localeCompare(b.id))[0];
  const refKey = reference ? key(reference) : null;
  const grouped = new Map<string, Row[]>();
  const eligible = new Set(sessions.map(s=>s.id));
  const seen = new Set<string>();
  for (const r of rows) {
    const sid=r.session_id?.trim(), eid=r.event_id?.trim();
    if (!sid || !eligible.has(sid) || r.is_internal || !Number.isFinite(Date.parse(r.occurred_at)) || (eid && seen.has(eid))) continue;
    if (eid) seen.add(eid);
    const list=grouped.get(sid) ?? []; list.push(r); grouped.set(sid,list);
  }
  const editionGroups = new Map<string,Interest>();
  const ownerGroups = new Map<string,Interest>();
  const sourceGroups = new Map<string,{sessions:number; selectedSessions:number; searchSessions:number; zeroResultSessions:number}>();
  const editionTotals = new Map<string,Interest>();
  const placementTotals = new Map<string,Interest>();
  const sections = new Set(["weekly_originals","weekly_seasonal","weekly_additional","weekly_all","archive_group","pdf_content_search"]);
  const placementKey = (r: Row): string | null => {
    const section = r.metadata?.placement_section, position = r.metadata?.placement_position;
    if (typeof section !== "string" || !sections.has(section) || typeof position !== "number" || !Number.isSafeInteger(position) || position < 1 || position > 10000) return null;
    return section + " · " + (position <= 3 ? "1–3" : position <= 6 ? "4–6" : "7+");
  };
  const search = { zeroSessions:0, laterPositiveSessions:0, laterSelectionSessions:0 };
  const chooser = { resultSessions:0, matchedSelectionSessions:0, unmatchedSelectionSessions:0 };
  const totals=blank();
  const add=(map:Map<string,Interest>, label:string, values:Interest)=>{
    const x=map.get(label) ?? blank();
    x.impressions+=values.impressions; x.selected+=values.selected; x.afterImpression+=values.afterImpression; map.set(label,x);
  };
  for (const session of sessions) {
    const events=(grouped.get(session.id) ?? []).sort((a,b)=>Date.parse(a.occurred_at)-Date.parse(b.occurred_at));
    const pairs=new Map<string,{seenAt:number; clickedAt:number; matched:boolean}>();
    const placed = new Map<string,{label:string;seenAt:number;selected:boolean;matched:boolean}>();
    let zeroAt=Infinity, laterPositive=false, laterSelection=false;
    let recommendationSeen=false, recommendationMatched=false, recommendationUnmatched=false;
    const recommendations=new Set<string>();
    let searched=false, selected=false;
    for (const r of events) {
      const at=Date.parse(r.occurred_at), id=r.publication_id?.trim();
      if (r.event_name==="search") {
        searched=true;
        if (count(r)===0) zeroAt=Math.min(zeroAt,at);
        if ((count(r) ?? 0)>0 && at>zeroAt) laterPositive=true;
      }
      if (r.event_name==="publication_click" && id) {
        selected=true;
        if (at>zeroAt) laterSelection=true;
      }
      if (r.event_name==="recommendation_view") {
        recommendationSeen=true;
        const c=r.metadata?.chooser, ids=r.metadata?.publication_ids;
        if (typeof c==="string" && Array.isArray(ids)) for (const pid of ids) if (typeof pid==="string") recommendations.add(JSON.stringify([c,pid]));
      }
      if (r.event_name==="recommendation_click") {
        const c=r.metadata?.chooser;
        if (id && typeof c==="string" && recommendations.has(JSON.stringify([c,id]))) recommendationMatched=true;
        else recommendationUnmatched=true;
      }
      if (!id || (r.event_name!=="publication_impression" && r.event_name!=="publication_click")) continue;
      const placement = placementKey(r);
      if (placement) {
        const pk = JSON.stringify([id,placement,r.metadata?.placement_position]);
        const x = placed.get(pk) ?? {label:placement,seenAt:Infinity,selected:false,matched:false};
        if (r.event_name === "publication_impression") x.seenAt = Math.min(x.seenAt,at);
        else { x.selected = true; if (x.seenAt <= at) x.matched = true; }
        placed.set(pk,x);
      }
      const pair=pairs.get(id) ?? {seenAt:Infinity,clickedAt:Infinity,matched:false};
      if (r.event_name==="publication_impression") pair.seenAt=Math.min(pair.seenAt,at);
      else {
        pair.clickedAt=Math.min(pair.clickedAt,at);
        if (pair.seenAt<=at) pair.matched=true;
      }
      pairs.set(id,pair);
    }
    if (zeroAt<Infinity) { search.zeroSessions++; if(laterPositive) search.laterPositiveSessions++; if(laterSelection) search.laterSelectionSessions++; }
    if(recommendationSeen) chooser.resultSessions++;
    if(recommendationMatched) chooser.matchedSelectionSessions++;
    if(recommendationUnmatched) chooser.unmatchedSelectionSessions++;
    const source=session.source || "Unknown";
    const src=sourceGroups.get(source) ?? {sessions:0,selectedSessions:0,searchSessions:0,zeroResultSessions:0};
    src.sessions++; src.selectedSessions+=Number(selected); src.searchSessions+=Number(searched); src.zeroResultSessions+=Number(zeroAt<Infinity); sourceGroups.set(source,src);
    for (const x of placed.values()) add(placementTotals,x.label,{impressions:Number(x.seenAt<Infinity),selected:Number(x.selected),afterImpression:Number(x.matched)});
    for(const [id,pair] of pairs) {
      const p=byId.get(id), edition=p ? key(p) : null;
      const values={impressions:Number(pair.seenAt<Infinity),selected:Number(pair.clickedAt<Infinity),afterImpression:Number(pair.matched)};
      totals.impressions+=values.impressions; totals.selected+=values.selected; totals.afterImpression+=values.afterImpression;
      add(ownerGroups,ownership(p),values);
      const group=!edition || !refKey ? "Unclassified edition" : edition===refKey ? "Reference weekly edition" : "Other Parsha/year or holiday";
      add(editionGroups,group,values);
      add(editionTotals,edition ? (p!.parsha_key+" "+p!.jewish_year) : "Unknown edition",values);
    }
  }
  const order=(m:Map<string,Interest>)=>[...m].map(([label,v])=>({label,...v})).sort((a,b)=>b.selected-a.selected||b.impressions-a.impressions||a.label.localeCompare(b.label));
  return { reference:reference ? reference.parsha_key+" "+reference.jewish_year : null, totals, editions:order(editionGroups), ownership:order(ownerGroups), editionInterest:order(editionTotals).slice(0,20), placementInterest:order(placementTotals),
    sources:[...sourceGroups].map(([label,v])=>({label,...v})).sort((a,b)=>b.sessions-a.sessions||a.label.localeCompare(b.label)),
    search,chooser };
}
export type BehavioralIntelligence = ReturnType<typeof summarizeBehavioralIntelligence>;
