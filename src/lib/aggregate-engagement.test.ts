// @vitest-environment jsdom
import { createElement } from "react";
import { render, screen, within, cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import AggregateEngagementPanel from "../components/admin/AggregateEngagementPanel";
import { describe, expect, it } from "vitest";
import { summarizeAggregateEngagement, type EngagementEvent, type EngagementSession } from "./aggregate-engagement";

const pub = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const other = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const action = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const at = (seconds: number) => new Date(Date.UTC(2026, 11, 1, 0, 0, seconds)).toISOString();
const s = (id: string): EngagementSession => ({ id, device: "mobile", visitorId: "browser-"+id });
const e = (id: string, name: string, time: number, extra: Partial<EngagementEvent> = {}): EngagementEvent => ({ session_id:id,event_name:name,occurred_at:at(time),path:"/",publication_id:pub,...extra });

describe("aggregate engagement", () => {
  it("counts ordered same-publication stages, excludes other sessions, and handles equal timestamps", () => {
    const rows = [
      e("a","download",3), e("a","pdf_route_result",2,{metadata:{outcome:"redirect_issued"}}),
      e("a","publication_click",2), e("a","page_view",1),
      e("b","page_view",1), e("b","publication_click",2), e("b","pdf_open",3,{publication_id:other}),
      e("c","pdf_open",1), e("c","page_view",2), e("c","publication_click",3),
      e("d","publication_click",1), e("d","page_view",2),
      e("excluded","page_view",1), e("excluded","publication_click",2),
    ];
    expect(summarizeAggregateEngagement(rows,["a","b","c","d"].map(s)).funnel).toEqual({homepage:4,clicked:3,accessed:1,requestedDownload:1,viewerBeforeOrWithoutHome:1});
  });
  it("deduplicates impression pairs and action retries, matches UUIDs only within publication and session", () => {
    const click=e("a","publication_click",2,{event_id:"click",metadata:{action:"open_pdf",action_id:action}});
    const rows=[e("a","publication_impression",1),e("a","publication_impression",1),click,click,
      e("a","pdf_route_result",3,{metadata:{outcome:"redirect_issued",action_id:action}}),
      e("a","pdf_route_result",3,{metadata:{outcome:"redirect_issued",action_id:action}}),
      e("b","publication_click",2,{metadata:{action:"open_pdf",action_id:action}}),
      e("b","pdf_route_result",3,{publication_id:other,metadata:{outcome:"redirect_issued",action_id:action}}),
      e("a","download",4,{metadata:{action_id:action}}),
      e("a","download_served",5,{metadata:{action_id:action}}),
      e("a","download",6,{metadata:{action_id:"legacy"}}),
      e("a","scroll_depth",4,{metadata:{percent:25}}),e("a","scroll_depth",5,{metadata:{percent:75}}),
      e("a","scroll_depth",6,{path:"/archive",metadata:{percent:100}}),
      e("a","search",7,{metadata:{result_count:0}}),e("a","search",8,{metadata:{result_count:0}}),
      e("a","publication_impression",9,{is_internal:true,publication_id:other})];
    const report=summarizeAggregateEngagement(rows,[s("a"),s("b")]);
    expect(report).toMatchObject({publicationImpressions:1,matchedPublicationClicks:1,clickPairsWithoutImpression:1,searched:1,zeroSearch:1,
      openActions:{clicks:2,redirects:2,paired:1,noOutcome:1,redirectWithoutClick:1},
      downloadActions:{requested:1,served:1,paired:1},
      scroll:{measured:1,reached25:1,reached50:1,reached75:1,reached100:0}});
    expect(report.publications).toEqual([]);
  });
  it("suppresses small groups and calculates device union, capped detail median and publication ranking", () => {
    const sessions=Array.from({length:11},(_,i)=>s(String(i)));
    const rows=sessions.flatMap((session,i)=>[
      e(session.id,"publication_impression",1,{publication_title:"Publication",city:"Passaic",region:"NJ",country:"US"}),
      ...(i<5?[e(session.id,"publication_click",2)]:[]),
      ...(i<7?[e(session.id,"pdf_open",3)]:[]),
      ...(i>=5?[e(session.id,"pdf_route_result",4,{metadata:{outcome:"redirect_issued"}})]:[]),
      e(session.id,"heartbeat",5,{path:"/view/"+pub,metadata:{active_seconds:99}}),
    ]);
    const report=summarizeAggregateEngagement(rows,sessions);
    expect(report.publications).toEqual([{publicationId:pub,title:"Publication",impressions:11,matchedClicks:5,unmatchedClicks:0}]);
    expect(report.devices).toMatchObject([{device:"mobile",sessions:11,viewers:7,redirects:6,eitherSignal:11,detailSamples:11,medianDetailSeconds:20}]);
    expect(report.communities).toEqual([{place:"Passaic, NJ, US",sessions:11,browserIds:11}]);
    const small=summarizeAggregateEngagement(rows,sessions.slice(0,9));
    expect(small.devices).toEqual([]);expect(small.communities).toEqual([]);expect(small.publications).toEqual([]);
  });
  it("handles empty input and malformed samples", () => {
    expect(summarizeAggregateEngagement([],[])).toMatchObject({qualifiedSessions:0,devices:[],publications:[],communities:[],openActions:{clicks:0,paired:0}});
    const rows=[e("a","page_view",1),e("a","heartbeat",2,{path:"/view/"+pub,metadata:{active_seconds:"NaN"}}),e("a","pdf_open",3,{occurred_at:"invalid"})];
    expect(summarizeAggregateEngagement(rows,[s("a")]).funnel.accessed).toBe(0);
  });
});


afterEach(cleanup);
describe("aggregate engagement panel", () => {
  it("renders populated report sections and correctly labeled values", () => {
    const sessions=Array.from({length:12},(_,i)=>s(String(i)));
    const rows=sessions.flatMap((session,i)=>[
      e(session.id,"page_view",0),
      e(session.id,"publication_impression",1,{publication_title:"Sample publication",city:"Sample City",region:"NJ",country:"US"}),
      ...(i<6?[e(session.id,"publication_click",2,{metadata:{action:"open_pdf",action_id:action}}),
        e(session.id,"pdf_route_result",3,{metadata:{outcome:"redirect_issued",action_id:action}})]:[]),
      e(session.id,"heartbeat",4,{path:"/view/"+pub,metadata:{active_seconds:20}}),
    ]);
    const report=summarizeAggregateEngagement(rows,sessions);
    render(createElement(AggregateEngagementPanel,{report,rangeLabel:"Synthetic selected range"}));
    for(const heading of ["Ordered homepage funnel","Homepage activity","Publication interest","PDF access by device","PDF action evidence","Community readership"]){
      expect(screen.getByRole("heading",{name:heading})).toBeTruthy();
    }
    expect(screen.getByText(/Synthetic selected range/)).toBeTruthy();
    const publications=screen.getByRole("table",{name:"Publication interest ranking"});
    expect(within(publications).getByRole("rowheader",{name:"Sample publication"})).toBeTruthy();
    expect(within(publications).getByText("50.0%")).toBeTruthy();
    const devices=screen.getByRole("table",{name:"PDF access by device"});
    expect(within(devices).getByText("20 sec")).toBeTruthy();
    expect(within(devices).getByText("50.0%")).toBeTruthy();
    expect(within(screen.getByRole("table",{name:"Community readership"})).getByRole("rowheader",{name:"Sample City, NJ, US"})).toBeTruthy();
    expect(screen.getByText(/A server redirect does not verify PDF delivery/)).toBeTruthy();
    expect(screen.queryByText("browser-0")).toBeNull();
  });
  it("renders a small sample without misleading percentages or geographic details", () => {
    const report=summarizeAggregateEngagement([e("a","page_view",1),e("a","publication_impression",2,{city:"Small City",region:"NJ",country:"US"})],[s("a")]);
    render(createElement(AggregateEngagementPanel,{report,rangeLabel:"Small sample range"}));
    expect(screen.getByText("No publication meets the minimum impression sample.")).toBeTruthy();
    expect(screen.getByText("Insufficient device-level samples.")).toBeTruthy();
    expect(screen.getByText("No community meets the reporting threshold in this period.")).toBeTruthy();
    expect(screen.queryByText("Small City, NJ, US")).toBeNull();
    expect(screen.queryByText("NaN%")).toBeNull();
    expect(screen.queryByText("Infinity%")).toBeNull();
  });
  it("replaces old figures when the selected report becomes empty", () => {
    const first=summarizeAggregateEngagement([e("a","page_view",1)],[s("a")]);
    const view=render(createElement(AggregateEngagementPanel,{report:first,rangeLabel:"First period"}));
    expect(screen.getByRole("heading",{name:"Ordered homepage funnel"})).toBeTruthy();
    view.rerender(createElement(AggregateEngagementPanel,{report:summarizeAggregateEngagement([],[]),rangeLabel:"Empty period"}));
    expect(screen.getByText("No qualified sessions in this period.")).toBeTruthy();
    expect(screen.getByText(/Empty period/)).toBeTruthy();
    expect(screen.queryByText(/First period/)).toBeNull();
    expect(screen.queryByRole("heading",{name:"Ordered homepage funnel"})).toBeNull();
  });
});

describe("discovery evidence", () => {
  it("distinguishes zero, positive and unknown results and deduplicates chooser sessions", () => {
    const rows = [
      e("a","search",1,{metadata:{result_count:0}}),
      e("a","search",2,{metadata:{result_count:3}}),
      e("a","search",3,{metadata:{}}),
      e("a","chooser_select",4), e("a","chooser_select",5),
      e("a","recommendation_view",6), e("a","recommendation_click",7),
      e("excluded","search",8,{metadata:{result_count:0}}),
    ];
    expect(summarizeAggregateEngagement(rows,[s("a")]).discovery).toEqual({
      chooserSessions:1,recommendationSessions:1,recommendationClickSessions:1,
      searchEvents:3,zeroResultEvents:1,positiveResultEvents:1,unknownResultEvents:1,
    });
  });
});
