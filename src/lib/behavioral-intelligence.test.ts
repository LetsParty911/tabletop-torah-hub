import { describe,it,expect } from "vitest";
import { summarizeBehavioralIntelligence } from "./behavioral-intelligence";
import type { PdfCatalogEntry } from "./publication-pdf-activity";
const at=(s:number)=>new Date(Date.UTC(2026,11,7,0,0,s)).toISOString();
const r=(name:string,s:number,id:string|null=null,metadata?:Record<string,unknown>,session_id="s")=>({event_name:name,occurred_at:at(s),publication_id:id,session_id,metadata});
const catalog:PdfCatalogEntry[]=[
{id:"a",title:"A",parsha_key:"Mikeitz",jewish_year:5787,published:true,created_at:at(1),publication_id:"0fa3db5f-c153-4311-a007-415c3c022143"},
{id:"b",title:"B",parsha_key:"Miketz",jewish_year:5786,published:true,created_at:at(0),publication_id:"other",series_publisher:"External"},
{id:"c",title:"C",parsha_key:"Chanukah",jewish_year:5787,published:true,created_at:at(2),publication_id:"unknown"},
{id:"d",title:"D",parsha_key:"Vayigash",jewish_year:5787,published:false,created_at:at(3),publication_id:"draft"}
];
const sessions=[{id:"s",source:"Google"}];
describe("behavioral intelligence",()=>{
 it("uses published weekly edition reference, exact year, verified ownership and ordered pair evidence",()=>{
  const x=summarizeBehavioralIntelligence([r("publication_click",1,"a"),r("publication_impression",2,"a"),r("publication_click",3,"a"),r("publication_click",4,"a"),r("publication_click",4,"b"),r("publication_impression",5,"b"),r("publication_click",6,"c"),r("publication_click",7,"missing"),r("publication_click",8,"d",undefined,"excluded")],sessions,catalog);
  expect(x.reference).toBe("Mikeitz 5787");
  expect(x.totals).toEqual({impressions:2,selected:4,afterImpression:1});
  expect(x.ownership).toContainEqual({label:"TFTT-owned series",impressions:1,selected:1,afterImpression:1});
  expect(x.ownership).toContainEqual({label:"Named external publisher",impressions:1,selected:1,afterImpression:0});
  expect(x.ownership).toContainEqual({label:"Unclassified ownership",impressions:0,selected:2,afterImpression:0});
  expect(x.editions).toContainEqual({label:"Reference weekly edition",impressions:1,selected:1,afterImpression:1});
  expect(x.editions).toContainEqual({label:"Other Parsha/year or holiday",impressions:1,selected:2,afterImpression:0});
 });
 it("tracks later search recovery and exact chooser selections only within the session",()=>{
  const x=summarizeBehavioralIntelligence([r("search",1,null,{result_count:0}),r("search",2,null,{result_count:3}),r("recommendation_view",3,null,{chooser:"kids",publication_ids:["a"]}),r("recommendation_click",4,"b",{chooser:"kids"}),r("recommendation_click",5,"a",{chooser:"kids"}),r("publication_click",6,"a"),r("publication_click",7,"a",undefined,"excluded")],sessions,catalog);
  expect(x.search).toEqual({zeroSessions:1,laterPositiveSessions:1,laterSelectionSessions:1});
  expect(x.chooser).toEqual({resultSessions:1,matchedSelectionSessions:1,unmatchedSelectionSessions:1});
  expect(x.sources).toEqual([{label:"Google",sessions:1,selectedSessions:1,searchSessions:1,zeroResultSessions:1}]);
 });
 it("does not assign ownership or an edition reference without catalogue evidence",()=>{
  const x=summarizeBehavioralIntelligence([r("publication_click",1,"a")],sessions,[]);
  expect(x.reference).toBeNull();
  expect(x.editions[0]?.label).toBe("Unclassified edition");
  expect(x.ownership[0]?.label).toBe("Unclassified ownership");
 });
});
