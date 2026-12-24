import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks=vi.hoisted(()=>({auth:vi.fn(),cloud:vi.fn(),ext:vi.fn(),columns:[] as string[]}));
vi.mock("@tanstack/react-start",()=>({createServerFn:()=>({inputValidator:()=>({handler:(fn:unknown)=>fn})})}));
vi.mock("./admin-auth.server",()=>({verifyAdminAccessToken:mocks.auth}));
function chain(result:()=>unknown){
 const q:any={};for(const k of ['gte','lt','order','eq','in','limit','range'])q[k]=()=>q;
 q.then=(ok:any,bad:any)=>Promise.resolve(result()).then(ok,bad);return q;
}
vi.mock("@/integrations/supabase/client.server",()=>({supabaseAdmin:{from:()=>({select:(cols:string)=>{mocks.columns.push(cols);return chain(()=>mocks.cloud(cols));}})}}));
vi.mock("@/integrations/supabase/ext.server",()=>({getSupabaseAdmin:()=>({from:()=>({select:()=>chain(()=>mocks.ext())})})}));
import {adminVideoEngagement} from './video-engagement.functions';
const run=()=> (adminVideoEngagement as unknown as (x:unknown)=>Promise<any>)({data:{accessToken:'verified-admin-token',start:'2026-12-23T00:00:00Z',end:'2026-12-24T00:00:00Z'}});
const row={event_id:'same-event',occurred_at:'2026-12-23T12:00:00Z',visitor_id:'v',session_id:'s',action:'start',placement:'homepage',device_type:'mobile',watched_seconds:null};
beforeEach(()=>{vi.clearAllMocks();mocks.columns.length=0;mocks.auth.mockResolvedValue(undefined);mocks.cloud.mockResolvedValue({data:[],error:null});mocks.ext.mockResolvedValue({data:[],error:null});});
describe('authenticated video report',()=>{
 it('refuses unauthorized requests before reading either database',async()=>{
  mocks.auth.mockRejectedValue(new Error('Unauthorized'));await expect(run()).rejects.toThrow('Unauthorized');expect(mocks.cloud).not.toHaveBeenCalled();expect(mocks.ext).not.toHaveBeenCalled();
 });
 it('reads current schema first and falls back when audit columns do not exist',async()=>{
  mocks.cloud.mockImplementation((c:string)=>c.includes('traffic_class')?{data:null,error:{message:'traffic_class column missing'}}:{data:[row],error:null});
  const r=await run();expect(r.classificationStored).toBe(false);expect(r.report.summaries.unknown.sessions.start).toBe(1);expect(r.report.summaries.public.sessions.start).toBe(0);expect(mocks.columns).toHaveLength(2);
 });
 it('keeps Cloud first and deduplicates a legacy copy across both databases',async()=>{
  mocks.cloud.mockResolvedValue({data:[{...row,traffic_class:'public',play_id:'attempt-0001'}],error:null});
  mocks.ext.mockResolvedValue({data:[{...row,metadata:{action:'start',placement:'homepage'},is_internal:false,as_organization:null}],error:null});
  const r=await run();expect(r.report.summaries.public.sessions.start).toBe(1);expect(r.report.summaries.unknown.sessions.start).toBe(0);expect(r.report.duplicateRecordsIgnored).toBe(1);
 });
 it('sets exact known QA legacy rows aside without changing history',async()=>{
  mocks.ext.mockResolvedValue({data:[{...row,metadata:{action:'start',placement:'homepage'},is_internal:false,as_organization:'Lovable Sandbox'}],error:null});
  const r=await run();expect(r.report.summaries.automated_qa.sessions.start).toBe(1);expect(r.report.summaries.public.sessions.start).toBe(0);
 });
 it('reports legacy read failures and never calls missing historical rows public',async()=>{
  mocks.cloud.mockResolvedValue({data:[row],error:null});mocks.ext.mockResolvedValue({data:null,error:{message:'unavailable'}});
  const r=await run();expect(r.earlierError).toBe('unavailable');expect(r.evidenceError).toBe('unavailable');expect(r.report.summaries.unknown.sessions.start).toBe(1);
 });
});
